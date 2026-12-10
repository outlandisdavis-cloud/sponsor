/**
 * Static file serving for the mobile app shell. Deliberately tiny: no
 * framework, no directory listing, no traversal, correct MIME types, and
 * no-store for HTML and the service worker so updates land immediately.
 *
 * The API and the app share one origin in dev, so there is no CORS surface
 * and the service worker can scope the whole app.
 */

import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export type StaticHandler = (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;

export function createStaticHandler(rootDir: string): StaticHandler {
  const root = resolve(rootDir);

  return async function serveStatic(req, res) {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') return false;

    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.statusCode = 400;
      res.end('bad path');
      return true;
    }

    if (pathname.endsWith('/')) pathname += 'index.html';
    const filePath = resolve(join(root, normalize(pathname)));
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      res.statusCode = 403;
      res.end('forbidden');
      return true;
    }

    let target = filePath;
    let body: Buffer;
    try {
      body = await readFile(target);
    } catch {
      // Extensionless routes fall back to the app shell (hash router).
      if (extname(pathname) === '') {
        target = join(root, 'index.html');
        try {
          body = await readFile(target);
        } catch {
          return false;
        }
      } else {
        return false;
      }
    }

    const extension = extname(target).toLowerCase();
    res.statusCode = 200;
    res.setHeader('content-type', MIME[extension] ?? 'application/octet-stream');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader(
      'cache-control',
      extension === '.html' || target.endsWith(`${sep}sw.js`) ? 'no-store' : 'no-cache',
    );
    if (method === 'HEAD') {
      res.end();
      return true;
    }
    res.end(body);
    return true;
  };
}
