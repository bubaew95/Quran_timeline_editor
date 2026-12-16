import { createServer } from 'node:http';
import { createReadStream, existsSync, promises as fs } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiHandler } from './api.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(root, 'dist');
const api = createApiHandler();

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

async function serveStatic(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end('Некорректный запрос');
    return;
  }
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const candidate = resolve(distDir, relative);
  if (candidate !== distDir && !candidate.startsWith(`${distDir}${sep}`)) {
    res.writeHead(403).end('Доступ запрещён');
    return;
  }
  let filePath = candidate;
  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) filePath = join(filePath, 'index.html');
  } catch {
    if (req.headers.accept?.includes('text/html')) {
      filePath = join(distDir, 'index.html');
    } else {
      res.writeHead(404).end('Не найдено');
      return;
    }
  }
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    res.writeHead(404).end('Не найдено');
    return;
  }
  const extension = extname(filePath).toLowerCase();
  const isHashed = /\/assets\//.test(filePath);
  res.writeHead(200, {
    'Content-Type': CONTENT_TYPES[extension] ?? 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': isHashed ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

if (!existsSync(join(distDir, 'index.html'))) {
  console.error('Редактор ещё не собран. Сначала выполните `npm run build`.');
  process.exit(1);
}

const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const server = createServer((req, res) => {
  if (req.url === '/api' || req.url?.startsWith('/api/')) {
    api(req, res);
    return;
  }
  serveStatic(req, res).catch((error) => {
    console.error('[timeline-editor]', error);
    if (!res.headersSent) res.writeHead(500).end('Внутренняя ошибка сервера');
    else res.destroy();
  });
});

server.listen(port, host, () => {
  console.log(`Редактор чтения: http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
