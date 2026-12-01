// ============================================================================
// ProtoLab — AOT Production Server powered by Bun.serve
// Supports BOTH:
//   1. `bun run start`       -> serves prebuilt ./dist from disk with gzip cache
//   2. `bun run compile:aot` -> standalone AOT native executable compiled with
//      `bun build --compile --bytecode --minify --asset=dist ./server.ts`
//      serving directly from Bun.embeddedFiles in RAM!
// ============================================================================

import { version } from './package.json';
import { join, extname, resolve, relative, isAbsolute, sep } from 'node:path';

const DIST_DIR = join(import.meta.dir, 'dist');
const PORT = process.argv.includes('--ephemeral') ? 0 : Number(process.env.PORT ?? 3000);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json']);

// Index any AOT-embedded assets from `bun build --compile --bytecode --asset=dist`
const embeddedMap = new Map<string, Blob>();
if (Array.isArray(Bun.embeddedFiles) && Bun.embeddedFiles.length > 0) {
  for (const blob of Bun.embeddedFiles) {
    const rawName = ((blob as Blob & { name?: string }).name || '').replace(/\\/g, '/');
    const stripped = rawName.replace(/^\.?\//, '').replace(/^dist\//, '');
    if (stripped) {
      embeddedMap.set('/' + stripped, blob);
    }
  }
}

// In-memory gzip cache for near-zero-latency responses
const compressedCache = new Map<string, Uint8Array<ArrayBuffer>>();

async function serveBytes(
  key: string,
  ext: string,
  source: Blob,
  req: Request,
  isHashedAsset: boolean,
): Promise<Response> {
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache';
  const acceptEncoding = req.headers.get('accept-encoding') || '';

  const qualities = new Map<string, number>();
  for (const item of acceptEncoding.toLowerCase().split(',')) {
    const [coding, parameter] = item.trim().split(/\s*;\s*/);
    const quality = parameter === undefined ? 1 : Number(parameter.match(/^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/)?.[1] ?? 0);
    qualities.set(coding, quality);
  }
  const gzip = qualities.get('gzip') ?? qualities.get('*') ?? 0;
  if (COMPRESSIBLE_EXTS.has(ext) && gzip > 0 && gzip >= (qualities.get('identity') ?? 0)) {
    let gz = compressedCache.get(key);
    if (!gz) {
      const raw = new Uint8Array(await source.arrayBuffer());
      gz = Bun.gzipSync(raw, { level: 6 });
      compressedCache.set(key, gz);
    }
    return new Response(gz, {
      headers: {
        'Content-Type': contentType,
        'Content-Encoding': 'gzip',
        'Cache-Control': cacheControl,
        Vary: 'Accept-Encoding',
      },
    });
  }

  return new Response(source, {
    headers: {
      ...(COMPRESSIBLE_EXTS.has(ext) ? {Vary: 'Accept-Encoding'} : {}),
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    },
  });
}

const mode = embeddedMap.size ? 'aot' : 'dist';
export function containedFile(pathname: string) {
  if (/[\\:\x00]/.test(pathname) || pathname.split('/').includes('..')) return null;
  const file = resolve(DIST_DIR, '.' + pathname);
  const rel = relative(DIST_DIR, file);
  return rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) ? null : file;
}
export async function handleRequest(req: Request): Promise<Response> {
  let path: string;
  try { path = decodeURIComponent(new URL(req.url).pathname); }
  catch { return new Response(null, {status: 400}); }
  if (path === '/__protolab_health') return Response.json({app: 'protolab', mode, version});
  if (!containedFile(path)) return new Response(null, {status: 400});
  const documentRoute = path === '/' || (!path.startsWith('/assets/') && !extname(path) &&
    req.headers.get('accept')?.includes('text/html'));
  if (path === '/') path = '/index.html';
  async function source(key: string) {
    if (embeddedMap.size) return embeddedMap.get(key);
    const file = Bun.file(containedFile(key)!);
    return await file.exists() ? file : undefined;
  }
  let data = await source(path);
  if (!data && documentRoute) {
    path = '/index.html';
    data = await source(path);
  }
  if (!data) return new Response(null, {status: 404});
  return serveBytes(path, extname(path), data, req, path.startsWith('/assets/'));
}

async function start() {
  let port = PORT;
  try {
    const server = Bun.serve({port, hostname: '127.0.0.1', fetch: handleRequest});
    port = server.port!;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    const health = await fetch(`http://127.0.0.1:${port}/__protolab_health`, {
      signal: AbortSignal.timeout(1500), redirect: 'error',
    }).then(r => r.ok ? r.json() : null).catch(() => null);
    if (health?.app !== 'protolab') {
      console.error(`Port ${port} is occupied. Close the other application or use --ephemeral.`);
      process.exit(1);
    }
  }
  const url = `http://localhost:${port}`;
  console.log(`ProtoLab [${mode}] ${url}`);
  if (mode === 'aot' && process.platform === 'win32' && !process.argv.includes('--no-open') &&
      process.env.PROTOLAB_NO_OPEN !== '1') {
    Bun.spawn(['rundll32.exe', 'url.dll,FileProtocolHandler', url]).unref();
  }
}

if (import.meta.main) void start().catch(error => { console.error(error); process.exitCode = 1; });
