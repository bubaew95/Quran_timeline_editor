import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, promises as fs } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AUDIO_TYPES = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
};

const AUDIO_EXTENSIONS = Object.keys(AUDIO_TYPES);
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const MAX_BACKUPS = 30;
const TIMELINE_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/;

class HttpError extends Error {
  constructor(status, message, code, extra = undefined) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function resolveOptions(options = {}) {
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const outputDir = resolve(
    options.outputDir ?? process.env.QURAN_TIMELINE_OUTPUT_DIR ?? join(projectRoot, 'output'),
  );
  const audioDir = resolve(
    options.audioDir ?? process.env.QURAN_TIMELINE_AUDIO_DIR ?? join(projectRoot, 'input', 'audio'),
  );
  const backupDir = resolve(
    options.backupDir ?? process.env.QURAN_TIMELINE_BACKUP_DIR ?? join(outputDir, '.backups'),
  );
  const ffmpegPath = options.ffmpegPath ?? process.env.FFMPEG_PATH ?? 'ffmpeg';
  return { projectRoot, outputDir, audioDir, backupDir, ffmpegPath };
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isInt(value) {
  return Number.isInteger(value);
}

function isTimelineFile(file) {
  return (
    typeof file === 'string' &&
    TIMELINE_FILE_RE.test(file) &&
    !file.endsWith('_review.json') &&
    !file.startsWith('.')
  );
}

function timelinePath(config, file) {
  if (!isTimelineFile(file)) {
    throw new HttpError(400, 'Недопустимое имя файла таймлайна', 'BAD_FILE_NAME');
  }
  const path = join(config.outputDir, file);
  if (dirname(path) !== config.outputDir) {
    throw new HttpError(400, 'Недопустимое имя файла таймлайна', 'BAD_FILE_NAME');
  }
  return path;
}

function audioCandidates(timeline, file) {
  const names = new Set();
  const id = String(timeline.id ?? '');
  if (id) {
    names.add(id);
    names.add(id.padStart(3, '0'));
  }
  const match = /^surah[_-](\d+)\.json$/i.exec(file);
  if (match) {
    names.add(match[1]);
    names.add(match[1].padStart(3, '0'));
  }
  const recordingUrl = timeline.recording?.url;
  if (typeof recordingUrl === 'string') {
    try {
      const pathname = new URL(recordingUrl).pathname;
      const audioName = basename(pathname);
      names.add(audioName);
      const withoutExtension = audioName.replace(/\.[^.]+$/, '');
      if (withoutExtension) names.add(withoutExtension);
    } catch {
      // A malformed URL is reported by the timeline validator when saving.
    }
  }
  return [...names].filter(Boolean);
}

async function findLocalAudio(config, timeline, file) {
  const candidates = [];
  for (const name of audioCandidates(timeline, file)) {
    for (const extension of AUDIO_EXTENSIONS) {
      candidates.push(join(config.audioDir, name.endsWith(extension) ? name : `${name}${extension}`));
    }
  }
  const seen = new Set();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) {
        return { path: candidate, fileName: basename(candidate), size: stat.size };
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function remoteAudio(timeline) {
  const url = timeline.recording?.url;
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) return url;
  return null;
}

function audioSummary(local, remote) {
  if (local) return { available: true, source: 'local', fileName: local.fileName };
  if (remote) return { available: true, source: 'remote' };
  return { available: false, source: 'none' };
}

function validPaint(paint, glyphCount) {
  return (
    Array.isArray(paint) &&
    paint.length === 2 &&
    isInt(paint[0]) &&
    isInt(paint[1]) &&
    paint[0] >= 0 &&
    paint[0] < paint[1] &&
    paint[1] <= glyphCount
  );
}

function invalid(message, code = 'INVALID_TIMELINE') {
  throw new HttpError(400, message, code);
}

function validateTimeline(timeline) {
  if (!isPlainObject(timeline)) invalid('timeline должен быть объектом');
  if (!isInt(timeline.id) || timeline.id < 1 || timeline.id > 114) {
    invalid('timeline.id должен быть целым числом от 1 до 114');
  }
  if (!isPlainObject(timeline.recording) || !isInt(timeline.recording.offsetMs)) {
    invalid('timeline.recording.offsetMs должен быть целым числом');
  }
  if (timeline.recording.kind !== 'audio' || typeof timeline.recording.url !== 'string') {
    invalid('timeline.recording должен описывать аудиозапись');
  }
  if (!Array.isArray(timeline.verses) || timeline.verses.length === 0) {
    invalid('timeline.verses должен быть непустым массивом');
  }
  if (timeline.verseCount != null && timeline.verseCount !== timeline.verses.length) {
    invalid('timeline.verseCount не совпадает с количеством аятов');
  }

  const offset = timeline.recording.offsetMs;
  const keys = new Set();
  let previousVerseEnd = Number.NEGATIVE_INFINITY;

  timeline.verses.forEach((verse, verseIndex) => {
    const where = `verses[${verseIndex}]`;
    if (!isPlainObject(verse)) invalid(`${where} должен быть объектом`);
    if (typeof verse.key !== 'string' || verse.key.length === 0) {
      invalid(`${where}.key должен быть непустой строкой`);
    }
    if (keys.has(verse.key)) invalid(`Повторяющийся ключ аята ${verse.key}`);
    keys.add(verse.key);
    if (!isInt(verse.number)) invalid(`${where}.number должен быть целым числом`);
    if (!isInt(verse.startMs) || !isInt(verse.endMs) || verse.startMs >= verse.endMs) {
      invalid(`${verse.key}: недопустимые границы аята`);
    }
    if (verse.startMs < previousVerseEnd) {
      invalid(`${verse.key}: аят пересекается с предыдущим`);
    }
    if (verse.startMs + offset < 0) {
      invalid(`${verse.key}: аят начинается раньше записи`);
    }
    if (typeof verse.text !== 'string') invalid(`${verse.key}: text должен быть строкой`);
    const glyphCount = Array.from(verse.text).length;

    if (!Array.isArray(verse.words) || verse.words.length === 0) {
      invalid(`${verse.key}: words должен быть непустым массивом`);
    }
    if (!Array.isArray(verse.letters)) invalid(`${verse.key}: letters должен быть массивом`);

    const wordIndexes = new Set();
    let previousWordEnd = verse.startMs;
    let previousPaintEnd = 0;

    verse.words.forEach((word, wordIndex) => {
      const at = `${verse.key}.words[${wordIndex}]`;
      if (!isPlainObject(word)) invalid(`${at} должен быть объектом`);
      if (!isInt(word.index) || word.index < 1) invalid(`${at}.index должен быть положительным целым числом`);
      if (wordIndexes.has(word.index)) invalid(`${verse.key}: повторяющийся индекс слова ${word.index}`);
      wordIndexes.add(word.index);
      if (!isInt(word.startMs) || !isInt(word.endMs) || word.startMs >= word.endMs) {
        invalid(`${at}: недопустимые границы слова`);
      }
      if (word.startMs < verse.startMs || word.endMs > verse.endMs) {
        invalid(`${verse.key}, слово ${word.index}: тайминг выходит за границы аята`);
      }
      if (word.startMs < previousWordEnd) {
        invalid(`${verse.key}, слово ${word.index}: слово пересекается с предыдущим`);
      }
      if (!validPaint(word.paint, glyphCount)) {
        invalid(`${verse.key}, слово ${word.index}: недопустимый paint-диапазон`);
      }
      if (word.paint[0] < previousPaintEnd) {
        invalid(`${verse.key}, слово ${word.index}: paint-диапазоны идут не по порядку`);
      }
      previousWordEnd = word.endMs;
      previousPaintEnd = word.paint[1];
    });

    const firstWord = verse.words[0];
    const lastWord = verse.words[verse.words.length - 1];
    if (firstWord.startMs !== verse.startMs || lastWord.endMs !== verse.endMs) {
      invalid(`${verse.key}: границы аята должны совпадать с первым и последним словом`);
    }

    verse.letters.forEach((letter, letterIndex) => {
      const at = `${verse.key}.letters[${letterIndex}]`;
      if (!isPlainObject(letter)) invalid(`${at} должен быть объектом`);
      if (!isInt(letter.wordOccurrence) || letter.wordOccurrence < 0 || letter.wordOccurrence >= verse.words.length) {
        invalid(`${at}.wordOccurrence вне диапазона`);
      }
      const word = verse.words[letter.wordOccurrence];
      if (!isInt(letter.startMs) || !isInt(letter.endMs) || letter.startMs > letter.endMs) {
        invalid(`${at}: недопустимые границы буквы`);
      }
      if (letter.startMs < word.startMs || letter.endMs > word.endMs) {
        invalid(`${verse.key}, слово ${word.index}: тайминг буквы выходит за границы слова`);
      }
      if (typeof letter.ownsSound !== 'boolean') invalid(`${at}.ownsSound должен быть логическим значением`);
      if (!Array.isArray(letter.paint) || letter.paint.length === 0) {
        invalid(`${at}.paint должен быть непустым массивом`);
      }
      letter.paint.forEach((paint) => {
        if (!validPaint(paint, glyphCount)) invalid(`${at}: недопустимый paint-диапазон`);
        if (
          paint[0] < word.paint[0] ||
          paint[1] > word.paint[1]
        ) {
          invalid(`${verse.key}, слово ${word.index}: paint буквы выходит за paint слова`);
        }
      });
    });

    previousVerseEnd = verse.endMs;
  });
}

async function readTimeline(config, file) {
  const path = timelinePath(config, file);
  let raw;
  try {
    raw = await fs.readFile(path, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') throw new HttpError(404, `Таймлайн ${file} не найден`, 'NOT_FOUND');
    throw error;
  }
  let timeline;
  try {
    timeline = JSON.parse(raw);
  } catch {
    throw new HttpError(500, `В файле ${file} некорректный JSON`, 'BROKEN_JSON');
  }
  return { path, raw, timeline, hash: sha256(raw) };
}

async function listTimelines(config) {
  let entries;
  try {
    entries = await fs.readdir(config.outputDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isTimelineFile(entry.name)) continue;
    try {
      const { timeline } = await readTimeline(config, entry.name);
      const path = timelinePath(config, entry.name);
      const stat = await fs.stat(path);
      const local = await findLocalAudio(config, timeline, entry.name);
      const remote = remoteAudio(timeline);
      files.push({
        file: entry.name,
        id: timeline.id,
        name: typeof timeline.name === 'string' ? timeline.name : '',
        nameArabic: typeof timeline.nameArabic === 'string' ? timeline.nameArabic : '',
        reciter: typeof timeline.reciter === 'string' ? timeline.reciter : '',
        verseCount: Array.isArray(timeline.verses) ? timeline.verses.length : 0,
        durationMs: Array.isArray(timeline.verses) ? timeline.verses.at(-1)?.endMs ?? 0 : 0,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        audio: audioSummary(local, remote),
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) continue;
      console.warn(`[timeline-editor] Skipping ${entry.name}: ${error.message}`);
    }
  }
  files.sort((a, b) => a.id - b.id || a.file.localeCompare(b.file));
  return files;
}

function readRange(rangeHeader, size) {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return 'invalid';
  const [, rawStart, rawEnd] = match;
  if (rawStart === '' && rawEnd === '') return 'invalid';
  if (rawStart === '') {
    const suffix = Number(rawEnd);
    if (!Number.isInteger(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd === '' ? size - 1 : Number(rawEnd);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= size || end < start) {
    return 'invalid';
  }
  return { start, end: Math.min(end, size - 1) };
}

async function serveAudio(req, res, config, file) {
  const { timeline } = await readTimeline(config, file);
  const local = await findLocalAudio(config, timeline, file);
  const remote = remoteAudio(timeline);
  if (!local) {
    if (remote) {
      res.writeHead(302, { Location: remote, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    throw new HttpError(404, 'Для этого таймлайна нет аудиофайла', 'NO_AUDIO');
  }

  const stat = await fs.stat(local.path);
  const range = readRange(req.headers.range, stat.size);
  if (range === 'invalid') {
    res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
    res.end();
    return;
  }
  const contentType = AUDIO_TYPES[extname(local.path).toLowerCase()] ?? 'application/octet-stream';
  const headers = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  };
  if (range) {
    headers['Content-Length'] = range.end - range.start + 1;
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${stat.size}`;
    res.writeHead(206, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = createReadStream(local.path, { start: range.start, end: range.end });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return;
  }
  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(local.path);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

function decodePcm(ffmpegPath, path) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      ffmpegPath,
      ['-v', 'error', '-nostdin', '-i', path, '-map', 'a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const chunks = [];
    let total = 0;
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      chunks.push(chunk);
      total += chunk.length;
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 8000) stderr += chunk.toString();
    });
    child.on('error', (error) => reject(error));
    child.on('close', (code) => {
      if (code === 0 && total > 0) {
        resolvePromise(Buffer.concat(chunks, total));
      } else {
        reject(new Error(stderr.trim() || `ffmpeg exited with code ${code}`));
      }
    });
  });
}

function buildPeaks(pcm, points) {
  const sampleCount = Math.floor(pcm.length / 2);
  const count = Math.max(1, Math.min(points, sampleCount));
  const peaks = new Array(count * 2).fill(0);
  for (let bucket = 0; bucket < count; bucket += 1) {
    const start = Math.floor((bucket * sampleCount) / count);
    const end = Math.max(start + 1, Math.floor(((bucket + 1) * sampleCount) / count));
    let min = 1;
    let max = -1;
    for (let sample = start; sample < end; sample += 1) {
      const value = pcm.readInt16LE(sample * 2) / 32768;
      if (value < min) min = value;
      if (value > max) max = value;
    }
    if (min > max) {
      min = 0;
      max = 0;
    }
    peaks[bucket * 2] = Math.round(min * 1000) / 1000;
    peaks[bucket * 2 + 1] = Math.round(max * 1000) / 1000;
  }
  return { points: count, peaks, durationMs: Math.round((sampleCount * 1000) / 8000) };
}

async function servePeaks(url, res, config, cache, file) {
  const { timeline } = await readTimeline(config, file);
  const local = await findLocalAudio(config, timeline, file);
  if (!local) {
    throw new HttpError(
      404,
      'Для волны нужен локальный аудиофайл в input/audio',
      'NO_LOCAL_AUDIO',
      { remoteUrl: remoteAudio(timeline) },
    );
  }
  const requested = Number(url.searchParams.get('points') ?? 32768);
  const points = Number.isFinite(requested)
    ? Math.min(65536, Math.max(512, Math.round(requested)))
    : 32768;
  const stat = await fs.stat(local.path);
  const key = `${local.path}:${stat.mtimeMs}:${stat.size}:${points}`;
  let promise = cache.get(key);
  if (!promise) {
    promise = (async () => {
      const pcm = await decodePcm(config.ffmpegPath, local.path);
      const result = buildPeaks(pcm, points);
      return { ...result, sampleRate: 8000, audioFile: local.fileName };
    })();
    cache.set(key, promise);
    if (cache.size > 8) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
  }
  let result;
  try {
    result = await promise;
  } catch (error) {
    cache.delete(key);
    throw new HttpError(503, `Не удалось построить волну: ${error.message}`, 'PEAKS_FAILED');
  }
  sendJson(res, 200, result, { 'Cache-Control': 'private, max-age=3600' });
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Слишком большой запрос', 'BODY_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  if (total === 0) throw new HttpError(400, 'Пустой запрос', 'EMPTY_BODY');
  const text = Buffer.concat(chunks, total).toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Тело запроса должно быть корректным JSON', 'BROKEN_JSON');
  }
}

function timestampForFile() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

async function makeBackup(config, path, file) {
  await fs.mkdir(config.backupDir, { recursive: true });
  const stem = basename(file, '.json');
  const backupName = `${stem}-${timestampForFile()}.json`;
  const backupPath = join(config.backupDir, backupName);
  await fs.copyFile(path, backupPath);
  try {
    const entries = (await fs.readdir(config.backupDir))
      .filter((entry) => entry.startsWith(`${stem}-`) && entry.endsWith('.json'))
      .sort();
    while (entries.length > MAX_BACKUPS) {
      const old = entries.shift();
      if (old) await fs.unlink(join(config.backupDir, old));
    }
  } catch {
    // Backup pruning is best effort.
  }
  return backupName;
}

async function saveTimeline(req, res, config, file) {
  const body = await readBody(req);
  if (!isPlainObject(body) || typeof body.baseHash !== 'string' || !isPlainObject(body.timeline)) {
    throw new HttpError(400, 'Ожидались поля baseHash и timeline', 'BAD_REQUEST');
  }
  const { path, hash } = await readTimeline(config, file);
  if (body.baseHash !== hash) {
    throw new HttpError(
      409,
      'JSON-файл изменился на диске после загрузки страницы. Перечитайте файл перед сохранением.',
      'CONFLICT',
    );
  }
  validateTimeline(body.timeline);
  const serialized = `${JSON.stringify(body.timeline, null, 2)}\n`;
  const backup = await makeBackup(config, path, file);
  const stat = await fs.stat(path);
  const temporary = join(config.outputDir, `.${file}.${process.pid}.${Date.now()}.tmp`);
  try {
    await fs.writeFile(temporary, serialized, 'utf8');
    await fs.chmod(temporary, stat.mode & 0o777);
    await fs.rename(temporary, path);
  } catch (error) {
    await fs.unlink(temporary).catch(() => {});
    throw new HttpError(500, `Не удалось записать ${file}: ${error.message}`, 'WRITE_FAILED');
  }
  const savedHash = sha256(serialized);
  sendJson(res, 200, {
    file,
    hash: savedHash,
    savedAt: new Date().toISOString(),
    bytes: Buffer.byteLength(serialized),
    backup,
  });
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, error) {
  const status = error instanceof HttpError ? error.status : 500;
  if (status >= 500) console.error('[timeline-editor]', error);
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const payload = {
    error: error instanceof Error ? error.message : 'Внутренняя ошибка сервера',
    ...(error instanceof HttpError && error.code ? { code: error.code } : {}),
    ...(error instanceof HttpError && error.extra ? error.extra : {}),
  };
  sendJson(res, status, payload);
}

function decodeFilePart(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new HttpError(400, 'Некорректная кодировка URL', 'BAD_URL');
  }
}

/**
 * Connect-style middleware. It only handles /api/* requests, so the same
 * handler works behind Vite and in the standalone production server.
 */
export function createApiHandler(options = {}) {
  const config = resolveOptions(options);
  const peakCache = new Map();

  return function apiHandler(req, res, next) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) {
      if (typeof next === 'function') return next();
      return false;
    }

    const parts = url.pathname.split('/').filter(Boolean);
    const run = async () => {
      if (parts[1] === 'health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true });
        return;
      }
      if (parts[1] === 'timelines' && parts.length === 2) {
        if (req.method !== 'GET') throw new HttpError(405, 'Метод не поддерживается', 'METHOD_NOT_ALLOWED');
        sendJson(res, 200, { files: await listTimelines(config) });
        return;
      }
      if (parts[1] === 'timelines' && parts.length === 3) {
        const file = decodeFilePart(parts[2]);
        if (req.method === 'GET') {
          const { timeline, hash } = await readTimeline(config, file);
          sendJson(res, 200, { file, hash, timeline });
          return;
        }
        if (req.method === 'PUT') {
          await saveTimeline(req, res, config, file);
          return;
        }
        throw new HttpError(405, 'Метод не поддерживается', 'METHOD_NOT_ALLOWED');
      }
      if (parts[1] === 'audio' && parts.length === 3) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          throw new HttpError(405, 'Метод не поддерживается', 'METHOD_NOT_ALLOWED');
        }
        const file = decodeFilePart(parts[2]);
        await serveAudio(req, res, config, file);
        return;
      }
      if (parts[1] === 'peaks' && parts.length === 3) {
        if (req.method !== 'GET') throw new HttpError(405, 'Метод не поддерживается', 'METHOD_NOT_ALLOWED');
        const file = decodeFilePart(parts[2]);
        await servePeaks(url, res, config, peakCache, file);
        return;
      }
      throw new HttpError(404, 'Маршрут API не найден', 'NOT_FOUND');
    };

    run().catch((error) => sendError(res, error));
    return undefined;
  };
}

export { validateTimeline, resolveOptions };
