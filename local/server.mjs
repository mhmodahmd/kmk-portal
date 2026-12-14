/**
 * خادم البوابة المحلي: node local/server.mjs  (KMK_DATA_DIR إلزامي، والإعدادات في config.json داخله)
 * POST /api طلبات البوابة · GET /api فحص الإصدار · /kmk-portal/ الواجهة
 * يستمع على هذا الجهاز فقط (127.0.0.1).
 */
import { createReadStream, statSync } from 'node:fs';
import { gzip } from 'node:zlib';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { WEB_DIST } from './config.mjs';
import { log, openPortal } from './open.mjs';

const BASE = '/kmk-portal/';
const MAX_BODY = 40 * 1024 * 1024; // ملف 25 ميجابايت بعد ترميز base64
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.wasm': 'application/wasm' };

const portal = openPortal(), { rt, config } = portal, PORT = config.port;
const HOSTS = new Set(['localhost:' + PORT, '127.0.0.1:' + PORT, config.publicHost].filter(Boolean));
const MAX_PENDING = 160 * 1024 * 1024; // مجموع ما يُستقبل في وقت واحد، فلا تُملأ ذاكرة الجهاز
let pending = 0;

const SAFE = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SAFE, ...headers });
  res.end(body);
}
const fault = (code, message) => JSON.stringify({ ok: false, error: { code, message } });

function api(req, res) {
  if (req.method === 'GET') return send(res, 200, rt.srv.doGet().getContent());
  if (req.method !== 'POST') return send(res, 405, fault('BAD_REQUEST', 'طلب غير صالح.'));
  const chunks = [];
  let size = 0;
  req.on('error', () => res.destroy());
  req.on('close', () => { pending -= size; size = 0; });
  req.on('data', (c) => {
    size += c.length;
    pending += c.length;
    if (size <= MAX_BODY && pending <= MAX_PENDING) return chunks.push(c);
    chunks.length = 0;
    if (!res.headersSent) send(res, 413, fault('BAD_REQUEST', 'الملف أكبر من المسموح.'), { Connection: 'close' });
  });
  req.on('end', async () => {
    if (res.headersSent) return;
    let body = null;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { /* يرد الموجّه: طلب غير صالح */ }
    let out;
    try {
      await portal.prepare(body).catch((e) => log('prepare: ' + e));
      out = JSON.stringify(rt.handle(body));
    } catch (e) {
      console.error(new Date().toISOString(), 'request failed:', e);
      return send(res, 500, fault('INTERNAL', 'حدث خطأ غير متوقع. حاول مرة أخرى.'));
    }
    // الرد مضغوط: خط الرفع في المكتب أبطأ من خطوط Google
    if (out.length < 2000 || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return send(res, 200, out);
    gzip(out, { level: 5 }, (e, z) => (e ? send(res, 200, out) : send(res, 200, z, { 'Content-Encoding': 'gzip' })));
  });
}

function web(url, res) {
  let rel;
  try { rel = decodeURIComponent(url.pathname.slice(BASE.length)) || 'index.html'; } catch { return send(res, 400, ''); }
  const file = normalize(join(WEB_DIST, rel));
  let found = false;
  try { found = file.startsWith(WEB_DIST + sep) && statSync(file).isFile(); } catch { /* غير موجود */ }
  if (!found) return send(res, 404, fault('NOT_FOUND', 'غير موجود.'));
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
    'Cache-Control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...SAFE
  });
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const server = createServer((req, res) => {
  // طلب باسم موقع آخر (خداع أسماء النطاقات) لا يُجاب
  if (!HOSTS.has(String(req.headers.host || '').toLowerCase())) return send(res, 421, '');
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, ''); }
  // الواجهة على GitHub Pages وحدها يُسمح لها بالاتصال من موقع آخر
  if (config.webOrigin && req.headers.origin === config.webOrigin) { res.setHeader('Access-Control-Allow-Origin', config.webOrigin); res.setHeader('Vary', 'Origin'); }
  if (url.pathname === '/api') return api(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '');
  if (url.pathname === '/' || url.pathname === '/kmk-portal') return send(res, 302, '', { Location: BASE });
  if (url.pathname.startsWith(BASE)) return web(url, res);
  return send(res, 404, fault('NOT_FOUND', 'غير موجود.'));
});

server.requestTimeout = 300_000;
server.headersTimeout = 20_000;
server.maxConnections = 500;
server.on('error', (e) => { console.error('server:', e.message); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => {
  console.log(`KMK One: http://localhost:${PORT}${BASE}`);
  portal.jobs.start();
});

for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
  process.on(sig, () => { server.closeAllConnections(); server.close(async () => { await portal.close(); process.exit(0); }); });
}
