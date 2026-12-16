import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyWordTiming } from '../src/lib/timeline';
import { makeTimeline } from './fixtures';
// @ts-expect-error -- the API is plain ESM so that Vite can load it directly.
import { createApiHandler } from '../server/api.mjs';

let root: string;
let outputDir: string;
let audioDir: string;
let backupDir: string;
let server: Server;
let base: string;
let filePath: string;

async function getJson(path: string, init?: RequestInit) {
  const response = await fetch(`${base}${path}`, init);
  const body = await response.json().catch(() => null);
  return { response, body };
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'quran-editor-test-'));
  outputDir = join(root, 'output');
  audioDir = join(root, 'input', 'audio');
  backupDir = join(outputDir, '.backups');
  await mkdir(outputDir, { recursive: true });
  await mkdir(audioDir, { recursive: true });
  filePath = join(outputDir, 'surah_78.json');
  await writeFile(filePath, `${JSON.stringify(makeTimeline(), null, 2)}\n`, 'utf8');
  const api = createApiHandler({ outputDir, audioDir, backupDir });
  server = createServer((req, res) => {
    api(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

describe('timeline API', () => {
  it('lists timeline files with their audio metadata', async () => {
    const { response, body } = await getJson('/api/timelines');
    expect(response.status).toBe(200);
    expect(body.files).toHaveLength(1);
    expect(body.files[0]).toMatchObject({
      file: 'surah_78.json',
      id: 78,
      verseCount: 2,
      audio: { available: true, source: 'remote' },
    });
    expect(body.files[0].hash).toBeUndefined();
  });

  it('loads a timeline and its hash', async () => {
    const { response, body } = await getJson('/api/timelines/surah_78.json');
    expect(response.status).toBe(200);
    expect(body.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(body.timeline.id).toBe(78);
    expect(body.timeline.verses[0].words[1].startMs).toBe(2000);
  });

  it('saves a valid correction atomically and creates a backup', async () => {
    const { body: loaded } = await getJson('/api/timelines/surah_78.json');
    const modified = applyWordTiming(
      loaded.timeline,
      { verseKey: '78:1', occurrence: 1 },
      2100,
      3000,
    );
    const { response, body } = await getJson('/api/timelines/surah_78.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseHash: loaded.hash, timeline: modified }),
    });
    expect(response.status).toBe(200);
    expect(body.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(body.backup).toMatch(/surah_78-.*\.json$/);
    const saved = JSON.parse(await readFile(filePath, 'utf8'));
    expect(saved.verses[0].words[0].endMs).toBe(2100);
    expect(saved.verses[0].words[1].startMs).toBe(2100);
    const backups = await readdir(backupDir);
    expect(backups).toHaveLength(1);
  });

  it('rejects a stale base hash', async () => {
    const { body: loaded } = await getJson('/api/timelines/surah_78.json');
    const modified = applyWordTiming(
      loaded.timeline,
      { verseKey: '78:1', occurrence: 2 },
      3000,
      3900,
    );
    const { response, body } = await getJson('/api/timelines/surah_78.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseHash: '0'.repeat(64), timeline: modified }),
    });
    expect(response.status).toBe(409);
    expect(body.code).toBe('CONFLICT');
  });

  it('rejects a timeline whose word escapes its verse', async () => {
    const { body: loaded } = await getJson('/api/timelines/surah_78.json');
    const before = await readFile(filePath, 'utf8');
    const broken = structuredClone(loaded.timeline);
    broken.verses[0].words[1].startMs = 500;
    const { response, body } = await getJson('/api/timelines/surah_78.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseHash: loaded.hash, timeline: broken }),
    });
    expect(response.status).toBe(400);
    expect(body.code).toBe('INVALID_TIMELINE');
    expect(await readFile(filePath, 'utf8')).toBe(before);
  });

  it('rejects path traversal and unknown routes', async () => {
    const traversal = await fetch(
      `${base}/api/timelines/${encodeURIComponent('../surah_78.json')}`,
    );
    expect([400, 404]).toContain(traversal.status);
    const unknown = await fetch(`${base}/api/nope`);
    expect(unknown.status).toBe(404);
  });

  it('redirects the audio endpoint to the recording URL when no local file exists', async () => {
    const response = await fetch(`${base}/api/audio/surah_78.json`, { redirect: 'manual' });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://example.org/audio/78.mp3');
  });

  it('reports missing local audio for the waveform', async () => {
    const { response, body } = await getJson('/api/peaks/surah_78.json');
    expect(response.status).toBe(404);
    expect(body.code).toBe('NO_LOCAL_AUDIO');
  });

  it('serves local audio with byte ranges', async () => {
    await writeFile(join(audioDir, '78.mp3'), Buffer.alloc(256, 7));
    const response = await fetch(`${base}/api/audio/surah_78.json`, {
      headers: { Range: 'bytes=10-19' },
    });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 10-19/256');
    expect(response.headers.get('content-type')).toBe('audio/mpeg');
    const data = Buffer.from(await response.arrayBuffer());
    expect(data).toHaveLength(10);
  });
});
