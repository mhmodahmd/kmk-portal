/**
 * النسخ الاحتياطي المشفّر. يعمل في عملية مستقلة فلا يوقف البوابة:
 *   node local/backup.mjs run                                    نسخة إلى كل الأماكن في config.json، ثم تجربة استرجاعها
 *   node local/backup.mjs restore <مجلد النسخ> <مجلد فارغ> [اسم]  استرجاع (المفتاح من KMK_BACKUP_KEY أو من هذا الجهاز)
 *
 * في كل مكان:
 *   db/kmk-<تاريخ-وقت>.kmkdb    القاعدة كاملة مضغوطة (آخر 30 يوماً، وواحدة لكل شهر سنة كاملة)
 *   files/<حرفان>/<معرّف>.kmkfile كل ملف مرفوع مرة واحدة (محتواه لا يتغير)، ويُحذف إن لم تعد أي نسخة باقية تحتاجه
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { dataDir, loadConfig, paths } from './config.mjs';
import { loadKey, parseKey, seal, unseal } from './crypto.mjs';

const DAYS = 30, MONTHS = 12, SAMPLE = 20;
const DB_RE = /^kmk-(\d{4}-\d{2}-\d{2})_\d{6}\.kmkdb$/;
const filePath = (root, id) => join(root, id.slice(0, 2), id);
const boxName = (id) => id + '.kmkfile';

function put(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path + '.tmp', 'w');
  try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(path + '.tmp', path);
}
const list = (dir, re) => (existsSync(dir) ? readdirSync(dir).filter((n) => re.test(n)).sort() : []);

/** يفتح نسخة القاعدة ويفحصها. fn(sql) */
function withDb(buf, tmp, fn) {
  const file = join(tmp, randomUUID() + '.sqlite');
  mkdirSync(tmp, { recursive: true });
  try {
    writeFileSync(file, buf);
    const sql = new DatabaseSync(file, { readOnly: true });
    try { return fn(sql); } finally { sql.close(); }
  } finally { rmSync(file, { force: true }); }
}
function inspect(sql) {
  const ok = sql.prepare('PRAGMA integrity_check').get().integrity_check;
  if (ok !== 'ok') throw new Error('database check failed: ' + ok);
  const tables = {};
  sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
    .forEach((t) => { tables[t.name] = sql.prepare(`SELECT COUNT(*) AS n FROM "${t.name.replace(/"/g, '""')}"`).get().n; });
  return tables;
}
/** معرّفات الملفات التي تحتاجها نسخة قاعدة (والمحذوف إلى السلة مطلوب أيضاً حتى يُفرَّغ) */
const fileIds = (sql) => sql.prepare("SELECT id, size, trashed FROM _files WHERE kind = 'file'").all();

/** يبقى: آخر 30 يوماً، وآخر نسخة من كل شهر لسنة */
export function expired(names, today) {
  const age = (d) => (Date.parse(today) - Date.parse(d)) / 86400000, monthly = new Map();
  names.forEach((n) => monthly.set(DB_RE.exec(n)[1].slice(0, 7), n));
  const keepMonths = new Set([...monthly.keys()].sort().slice(-MONTHS).map((m) => monthly.get(m)));
  return names.filter((n) => age(DB_RE.exec(n)[1]) >= DAYS && !keepMonths.has(n));
}

/** نسخة واحدة إلى كل الأماكن. تعيد { name, results: [{ dir, ok, error, newFiles, files, bytes }] } */
export function backup({ db, files, tmp, key, dirs, now = new Date() }) {
  if (!dirs.length) throw new Error('no backup folder is set');
  const snap = join(tmp, randomUUID() + '.sqlite');
  mkdirSync(tmp, { recursive: true });
  let raw, want, counts;
  try {
    const sql = new DatabaseSync(db);
    try { sql.exec('PRAGMA busy_timeout = 20000'); sql.prepare('VACUUM INTO ?').run(snap); } finally { sql.close(); }
    const s = new DatabaseSync(snap, { readOnly: true });
    try { counts = inspect(s); want = fileIds(s); } finally { s.close(); }
    raw = readFileSync(snap);
  } finally { rmSync(snap, { force: true }); }

  const stamp = new Date(now.getTime() + 3 * 3600_000).toISOString(), today = stamp.slice(0, 10);
  const name = `kmk-${today}_${stamp.slice(11, 19).replace(/:/g, '')}.kmkdb`;
  const packed = gzipSync(raw);

  const results = dirs.map((dir) => {
    const r = { dir, ok: false, error: '', newFiles: 0, files: want.length, bytes: 0 };
    try {
      // لا ننشئ المجلد الأب: غيابه يعني أن القرص أو برنامج Box غير موجود، لا أنه مكان جديد
      if (!existsSync(dirname(dir))) throw new Error('the place is not available: ' + dirname(dir));
      const root = join(dir, 'files'), missing = [];
      for (const f of want) {
        const at = filePath(root, boxName(f.id));
        if (existsSync(at)) continue;
        let data;
        try { data = readFileSync(filePath(files, f.id)); } catch { if (!f.trashed) missing.push(f.id); continue; }
        const box = seal(key, boxName(f.id), data);
        put(at, box);
        r.newFiles++;
        r.bytes += box.length;
      }
      const box = seal(key, name, packed), at = join(dir, 'db', name);
      put(at, box);
      r.bytes += box.length;
      // تجربة استرجاع فعلية مما كُتب: فك التشفير، فحص القاعدة، مطابقة الأعداد، وعيّنة من الملفات
      withDb(gunzipSync(unseal(key, name, readFileSync(at))), tmp, (sql) => {
        if (JSON.stringify(inspect(sql)) !== JSON.stringify(counts)) throw new Error('restored copy does not match');
      });
      const gone = new Set(missing), live = want.filter((f) => !f.trashed && !gone.has(f.id));
      for (let i = 0; i < Math.min(SAMPLE, live.length); i++) {
        const f = live[Math.floor(Math.random() * live.length)];
        if (unseal(key, boxName(f.id), readFileSync(filePath(root, boxName(f.id)))).length !== f.size) throw new Error('a restored file does not match: ' + f.id);
      }
      r.ok = true;
      // النسخة سليمة، لكن ملفات فُقدت من الجهاز نفسه: تنبيه لا فشل
      if (missing.length) r.error = missing.length + ' uploaded files are missing from this PC: ' + missing.slice(0, 3).join(', ');
    } catch (e) { r.error = e.message; return r; }
    // التنظيف بعد نسخة ناجحة فقط، وتعثره لا يُفسد النسخة
    try { prune(dir, key, tmp, today); } catch (e) { r.warning = 'cleanup: ' + e.message; }
    return r;
  });
  return { name, results };
}

function prune(dir, key, tmp, today) {
  const dbDir = join(dir, 'db'), old = expired(list(dbDir, DB_RE), today);
  if (!old.length) return;
  old.forEach((n) => rmSync(join(dbDir, n)));
  const needed = new Set();
  list(dbDir, DB_RE).forEach((n) => withDb(gunzipSync(unseal(key, n, readFileSync(join(dbDir, n)))), tmp, (sql) => fileIds(sql).forEach((f) => needed.add(f.id))));
  const root = join(dir, 'files');
  list(root, /^[\w-]{2}$/).forEach((d) => readdirSync(join(root, d)).forEach((n) => {
    if (/^[\w-]+\.kmkfile$/.test(n) && !needed.has(n.slice(0, -'.kmkfile'.length))) rmSync(join(root, d, n));
  }));
}

/** يسترجع نسخة إلى مجلد فارغ: kmk.sqlite و files/ */
export function restore({ from, to, key, name }) {
  if (existsSync(to) && readdirSync(to).length) throw new Error('The target folder must be empty: ' + to);
  const all = list(join(from, 'db'), DB_RE), pick = name || all.at(-1);
  if (!pick || !all.includes(pick)) throw new Error('No such backup in ' + from);
  mkdirSync(to, { recursive: true });
  const db = join(to, 'kmk.sqlite');
  writeFileSync(db, gunzipSync(unseal(key, pick, readFileSync(join(from, 'db', pick)))));
  const sql = new DatabaseSync(db, { readOnly: true });
  let tables, want;
  try { tables = inspect(sql); want = fileIds(sql); } finally { sql.close(); }
  let files = 0;
  const missing = [];
  want.forEach((f) => {
    const at = filePath(join(from, 'files'), boxName(f.id));
    if (!existsSync(at)) { if (!f.trashed) missing.push(f.id); return; }
    put(filePath(join(to, 'files'), f.id), unseal(key, boxName(f.id), readFileSync(at)));
    files++;
  });
  return { name: pick, tables, files, missing };
}

/** يشغّل «run» في عملية مستقلة ويعيد نتيجتها */
export function backupInBackground(dir) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), 'run'], { env: { ...process.env, KMK_DATA_DIR: dir }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err = (err + d).slice(-1000); });
    p.on('error', reject);
    p.on('close', () => { try { resolve(JSON.parse(out)); } catch { reject(new Error(err.trim() || 'backup stopped')); } });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, from, to, name] = process.argv.slice(2);
  try {
    if (cmd === 'run') {
      const dir = dataDir(), p = paths(dir);
      console.log(JSON.stringify(backup({ ...p, key: loadKey(p.backupKey), dirs: loadConfig(dir).backupDirs })));
    } else if (cmd === 'restore' && from && to) {
      const key = process.env.KMK_BACKUP_KEY ? parseKey(process.env.KMK_BACKUP_KEY) : loadKey(paths(dataDir()).backupKey);
      const r = restore({ from, to, key, name });
      console.log(`Restored ${r.name}: ${Object.values(r.tables).reduce((a, b) => a + b, 0)} records, ${r.files} files, ${r.missing.length} missing.`);
      if (r.missing.length) process.exitCode = 1;
    } else { console.error('usage: backup.mjs run | restore <backup folder> <empty folder> [name]'); process.exitCode = 1; }
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
