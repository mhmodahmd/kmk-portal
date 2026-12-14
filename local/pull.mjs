/**
 * يأخذ نسخة كاملة من البوابة الرسمية إلى مجلد بيانات محلي، ثم يطابقها معها. لا يكتب شيئاً في البوابة الرسمية.
 * يشغّله ops/pull.ps1 (اسم المستخدم وكلمة المرور من المدخل القياسي، ولا تُحفظ).
 *
 * - كل جدول يُطابَق ببصمة محتواه في الطرفين (Export.table_ نفسها)، ومعها عدد الصفوف ومجاميع الأعمدة الرقمية.
 * - كل ملف يُطابَق ببصمة SHA-256 بعد قراءته من القرص. ويحتفظ بمعرّفه في Google.
 * - إن توقف أو تغيّرت البيانات أثناءه يُعاد تشغيله: الملفات المأخوذة لا تُنزَّل مرة ثانية.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { dataDir, loadConfig, paths } from './config.mjs';
import { createRuntime } from './runtime.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const MARK = 'PULLED_AT';
/** مرات إعادة أخذ الجداول التي يغيّرها المستخدمون أثناء النقل */
const PASSES = 6;

/** اتصال بخادم البوابة. يعيد المحاولة عند أعطال الشبكة أو رد غير JSON، لا عند أخطاء البوابة */
export function remote(url, { tries = 5, wait = 2000 } = {}) {
  return async (action, payload, token = '') => {
    for (let n = 1; ; n++) {
      let body;
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, payload, token, v: '9.9.9' }), signal: AbortSignal.timeout(360_000) });
        body = JSON.parse(await r.text());
      } catch (e) {
        if (n >= tries) throw new Error(action + ': no answer from the portal (' + e.message.slice(0, 80) + ')');
      }
      if (body) {
        if (body.ok) return body.data;
        if (!['INTERNAL', 'BUSY'].includes(body.error.code) || n >= tries) throw Object.assign(new Error(action + ': ' + body.error.message), { code: body.error.code });
      }
      await new Promise((done) => setTimeout(done, wait * n));
    }
  };
}

/** call(action, payload): طلب بجلسة مدير النظام · rt: الخادم المحلي الذي تُكتب فيه النسخة */
export async function pull({ call, rt, say = () => {}, parallel = 4 }) {
  const { srv, store, drive } = rt, { Db, Export, schemaOf_ } = srv;
  const props = rt.gas.globals.PropertiesService.getScriptProperties();
  if (!props.getProperty(MARK) && store.sql.prepare("SELECT name FROM sqlite_master WHERE name = 'core.Users'").get() && rt.job(() => Db.view('core', 'Users').length)) {
    throw new Error('This folder already has another portal\'s data. Choose an empty folder.');
  }
  const start = await call('system.export.start', {}), version = JSON.parse(srv.doGet().getContent()).version;
  if (start.version !== version) throw new Error(`The portal is version ${start.version} and this PC has ${version}. They must match.`);
  rt.job(() => {
    props.setProperty(MARK, new Date().toISOString());
    Object.entries(start.props).forEach(([k, v]) => props.setProperty(k, v));
    if (start.root) drive.importFolder(start.root.id, start.root.name);
  });

  // ───── الجداول: تُؤخذ، ثم يُعاد ما تغيّر أثناء الأخذ حتى يستقر الطرفان ─────
  const here = (db, t) => rt.job(() => { const x = Export.table_(db, t); return { rows: x.rows, hash: x.hash, sums: x.sums }; });
  const tables = new Map();
  let left = [];
  async function copy(db, t) {
    let from = 0, hash = '', rows = [], cols;
    do {
      const page = await call('system.export.rows', { db, table: t, from });
      if (from && page.hash !== hash) { from = 0; rows = []; hash = ''; continue; } // تغيّر الجدول بين صفحتين
      ({ cols, hash } = page);
      rows = rows.concat(page.rows);
      from = page.next;
      if (!from) break;
    } while (true);
    rt.job(() => {
      const types = Object.fromEntries(schemaOf_(db)[t]);
      Db.removeWhere(db, t, () => true);
      Db.insertMany(db, t, rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, Db.fromCell_(r[i], types[c])]))));
    });
  }
  async function syncTables() {
    for (let pass = 1; pass <= PASSES; pass++) {
      left = [];
      for (const db of start.dbs) {
        const there = await call('system.export.summary', { db });
        for (const [t, s] of Object.entries(there)) {
          tables.set(db + '.' + t, { db, t, there: s });
          if (here(db, t).hash === s.hash) continue;
          left.push(db + '.' + t);
          await copy(db, t);
        }
        if (pass === 1) say(`  ${db}: ${Object.values(there).reduce((a, s) => a + s.rows, 0)} records`);
      }
      if (!left.length) return;
    }
  }
  say('Records:');
  await syncTables();

  // ───── الملفات ─────
  function wanted() {
    return rt.job(() => start.dbs.flatMap((db) => Object.keys(schemaOf_(db)).flatMap((t) => Export.fileColumns_(db, t).flatMap((col) =>
      Db.view(db, t).filter((r) => r[col] && r.id).map((r) => ({ db, table: t, id: r.id, col, file: r[col] }))))));
  }
  const files = { total: 0, copied: 0, bytes: 0, unavailable: [], failed: [] }, seen = new Map();
  async function syncFiles() {
    const todo = [];
    for (const w of wanted()) {
      if (seen.has(w.file)) continue;
      seen.set(w.file, w);
      const known = props.getProperty('SHA_' + w.file);
      if (known && drive.info(w.file)) { try { if (sha(drive.read(w.file)) === known) continue; } catch { /* يُنزَّل من جديد */ } }
      todo.push(w);
    }
    if (!todo.length) return 0;
    say(`Files: ${seen.size} in total, ${todo.length} to copy`);
    let at = 0, done = 0;
    await Promise.all(Array.from({ length: parallel }, async () => {
      while (at < todo.length) {
        const w = todo[at++];
        try {
          const f = await call('system.export.file', { db: w.db, table: w.table, id: w.id, col: w.col });
          const bytes = Buffer.from(f.data, 'base64');
          if (f.id !== w.file || bytes.length !== f.size || sha(bytes) !== f.sha256) throw new Error('damaged on the way');
          rt.job(() => {
            drive.importFile({ id: f.id, name: f.name, mime: f.mimeType, created: f.created, trashed: f.trashed, parent: start.root ? start.root.id : 'root', bytes });
            props.setProperty('SHA_' + f.id, f.sha256);
          });
          files.copied++;
        } catch (e) {
          if (['EXPORT_CLOSED', 'SESSION_EXPIRED'].includes(e.code)) throw e;
          (e.code === 'FILE_UNAVAILABLE' || e.code === 'NOT_FOUND' ? files.unavailable : files.failed).push({ ...w, error: e.message });
        }
        if (++done % 25 === 0 || done === todo.length) say(`  ${done} / ${todo.length}`);
      }
    }));
    return todo.length;
  }
  // سجلات أُضيفت أثناء نسخ الملفات قد تحمل ملفات جديدة
  for (let i = 0; i < 3 && await syncFiles(); i++) await syncTables();

  // ───── المطابقة النهائية: من القاعدة والقرص، لا مما نزل ─────
  const report = { at: new Date().toISOString(), version: start.version, tables: {}, files, differ: [] };
  let records = 0;
  for (const [key, { db, t, there }] of tables) {
    const h = here(db, t), same = h.hash === there.hash && h.rows === there.rows && JSON.stringify(h.sums) === JSON.stringify(there.sums);
    report.tables[key] = { there, here: h, same };
    records += h.rows;
    if (!same) report.differ.push(key);
  }
  const lost = new Set([...files.unavailable, ...files.failed].map((f) => f.file));
  for (const [id, w] of seen) {
    files.total++;
    if (lost.has(id)) continue;
    let bytes = null;
    try { bytes = drive.read(id); } catch { /* غير موجود على القرص */ }
    if (bytes && sha(bytes) === props.getProperty('SHA_' + id)) files.bytes += bytes.length; else files.failed.push({ ...w, error: 'not the same on this PC' });
  }
  report.records = records;
  report.ok = !report.differ.length && !files.failed.length;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let rt;
  try {
    const url = new URL(process.argv[2] || '');
    if (url.protocol !== 'https:' || url.hostname !== 'script.google.com') throw new Error('The portal address must be on https://script.google.com');
    if (loadConfig(dataDir()).live) throw new Error('This folder is the live portal. It is never overwritten.');
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    const { username, password } = JSON.parse(Buffer.from(Buffer.concat(chunks).toString('ascii').trim(), 'base64').toString('utf8'));
    const dir = dataDir(), p = paths(dir), ask = remote(url.href), say = (m) => console.log(m);
    const { token } = await ask('auth.login', { username, password });
    rt = createRuntime({ file: p.db, filesDir: p.files });
    try {
      const r = await pull({ call: (a, x) => ask(a, x, token), rt, say });
      writeFileSync(join(dir, 'pull-report.json'), JSON.stringify(r, null, 1));
      const n = Object.keys(r.tables).length;
      say('');
      say(`Tables:  ${n - r.differ.length} of ${n} match (records, amounts and content)${r.differ.length ? ' - DIFFERENT: ' + r.differ.join(', ') : ''}`);
      say(`Records: ${r.records}`);
      say(`Files:   ${r.files.total - r.files.unavailable.length - r.files.failed.length} of ${r.files.total} match, ${Math.round(r.files.bytes / 1048576)} MB`);
      if (r.files.unavailable.length) say(`         ${r.files.unavailable.length} cannot be opened in Google either`);
      if (r.files.failed.length) say(`         ${r.files.failed.length} FAILED - run this again`);
      say(r.ok ? 'RESULT: the copy matches the portal.' : 'RESULT: not complete yet.');
      if (!r.ok) process.exitCode = 1;
    } finally { await ask('auth.logout', {}, token).catch(() => {}); }
  } catch (e) { console.error('STOPPED: ' + e.message); process.exitCode = 1; } finally { if (rt) rt.close(); }
}
