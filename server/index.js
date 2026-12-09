import './load-env.js';
import { createReadStream } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.js';
import { applySecurityHeaders } from './security.js';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const types = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.jpg', 'image/jpeg'], ['.png', 'image/png'],
  ['.webp', 'image/webp'], ['.mp3', 'audio/mpeg'], ['.svg', 'image/svg+xml'],
]);

async function serveFile(request, response) {
  applySecurityHeaders(response);
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  const file = resolve(dist, '.' + (['/', '/admin', '/admin/'].includes(pathname) ? '/index.html' : pathname));
  if (/[\\:\0]/.test(pathname) || !file.startsWith(dist + sep) || !types.has(extname(file))) {
    response.writeHead(404).end();
    return;
  }

  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) {
    response.writeHead(404).end();
    return;
  }
  const image = extname(file) === '.webp';
  if (image) {
    const tag = 'W/"' + info.size + '-' + Math.trunc(info.mtimeMs) + '"';
    response.setHeader('ETag', tag);
    response.setHeader('Cache-Control', 'public, max-age=3600');
    if (request.headers['if-none-match'] === tag) { response.writeHead(304).end(); return; }
  }
  let range;
  if (extname(file) === '.mp3') {
    response.setHeader('Accept-Ranges', 'bytes');
    const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
    if (request.method === 'GET' && match && (match[1] || match[2])) {
      const start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(info.size - 1, Number(match[2])) : info.size - 1;
      if (start > end) {
        response.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end();
        return;
      }
      range = { start, end };
      response.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`);
    }
  }
  response.writeHead(range ? 206 : 200, {
    'Content-Type': types.get(extname(file)),
    'Content-Length': range ? range.end - range.start + 1 : info.size,
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : image ? 'public, max-age=3600' : 'no-cache',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  const stream = createReadStream(file, range);
  stream.on('error', () => response.destroy());
  response.on('close', () => stream.destroy());
  stream.pipe(response);
}

await access(join(dist, 'index.html')).catch(() => {
  console.error('Build Gramasetu with npm run build before starting the server.');
  process.exit(1);
});

const host = process.env.HOST || (process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1');
const port = Number(process.env.PORT || 5173);
createServer((request, response) => {
  handleApi(request, response, () => void serveFile(request, response));
}).listen(port, host, () => console.log(`Gramasetu listening on http://${host}:${port}`));
