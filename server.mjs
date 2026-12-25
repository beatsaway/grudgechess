#!/usr/bin/env node
/**
 * GRUDGE — tiny zero-dependency local static server.
 * Serves only public/, binds loopback, and launches the default browser with
 * `--open` (used by run.bat). Three.js r188 itself is fetched by the page from
 * the pinned jsDelivr import map.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]+$/, '');
const PUBLIC_DIR = join(ROOT, 'public');
const PORT = Number.parseInt(process.env.PORT || '8796', 10);
const HOST = '127.0.0.1';
const OPEN = process.argv.includes('--open');

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error('PORT must be a valid TCP port number.');
  process.exit(1);
}
if (!existsSync(join(PUBLIC_DIR, 'index.html'))) {
  console.error('public/index.html is missing. Run this from the grudge-chess folder.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.onnx': 'application/octet-stream',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "connect-src 'self' https://cdn.jsdelivr.net https://fonts.googleapis.com https://fonts.gstatic.com",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};

function allowedHost(hostHeader) {
  if (!hostHeader) return true;
  const host = hostHeader.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function sendText(response, status, text, extraHeaders = {}) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  response.end(text);
}

const server = createServer(async (request, response) => {
  try {
    if (!allowedHost(request.headers.host)) {
      sendText(response, 403, 'Forbidden host');
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendText(response, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, `http://${HOST}:${PORT}`).pathname);
    } catch {
      sendText(response, 400, 'Bad request');
      return;
    }
    if (pathname === '/') pathname = '/index.html';
    const requested = resolve(PUBLIC_DIR, `.${normalize(pathname)}`);
    const rel = relative(PUBLIC_DIR, requested);
    if (rel.startsWith('..') || rel.includes(`..${'/'}`) || rel.includes(`..${'\\'}`)) {
      sendText(response, 403, 'Forbidden');
      return;
    }
    let filePath = requested;
    let stats;
    try {
      stats = statSync(filePath);
      if (stats.isDirectory()) {
        filePath = join(filePath, 'index.html');
        stats = statSync(filePath);
      }
    } catch {
      sendText(response, 404, 'Not found');
      return;
    }
    if (!stats.isFile()) {
      sendText(response, 404, 'Not found');
      return;
    }
    const headers = {
      'Content-Type': MIME[extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stats.size,
      'Cache-Control': 'no-store, max-age=0',
      ...SECURITY_HEADERS,
    };
    response.writeHead(200, headers);
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    createReadStream(filePath).on('error', () => response.destroy()).pipe(response);
  } catch (error) {
    console.error('[server] request failed:', error);
    if (!response.headersSent) sendText(response, 500, 'Internal server error');
    else response.destroy();
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Set a different PORT, for example: set PORT=8797 && node server.mjs`);
  } else {
    console.error('GRUDGE server failed to start:', error.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}/`;
  console.log('');
  console.log('  GRUDGE — chess with a chip on its shoulder');
  console.log(`  Ready at ${url}`);
  console.log('  Keep this window open while you play. Press Ctrl+C to stop.');
  console.log('');
  if (OPEN) openBrowser(url);
});

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/d', '/s', '/c', 'start', '""', url], {
        detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true,
      }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (error) {
    console.warn(`Could not open a browser automatically. Open ${url} yourself. (${error.message})`);
  }
}

function shutdown() {
  console.log('\nClosing the club. Rook will remember this.');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1200).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
