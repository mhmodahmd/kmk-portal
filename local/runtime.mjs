/**
 * يشغّل كود server/ نفسه على الجهاز: SQLite بدل Sheets، و node:crypto بدل Utilities.
 * والملفات على القرص (drive-disk.mjs)، والبريد (mail.mjs)، والمهام الزمنية (jobs.mjs). من المحاكي: الذاكرة المؤقتة والأدوات الصغيرة فقط.
 */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGas } from '../server/test/gas-emulator.js';
import { BACKUP_MIME, blobOf, bufferOf, createDiskDrive, signedView } from './drive-disk.mjs';
import { dbFileId, installSqliteDb, openStore, sqliteProperties } from './db-sqlite.mjs';

const SERVER = fileURLToPath(new URL('../server/', import.meta.url));

function serverSources() {
  return ['core', 'modules'].flatMap((d) => readdirSync(join(SERVER, d), { recursive: true }).map((n) => join(d, n)))
    .filter((p) => p.endsWith('.js'))
    .map((p) => ({ path: p.replace(/\\/g, '/'), code: readFileSync(join(SERVER, p), 'utf8') }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}

const EXPORTS = ['Router', 'setup', 'doGet', 'processMailQueue', 'dailyMaintenance', 'subscriberReminders', 'installTriggers',
  'Notify', 'Backup', 'Db', 'Hr', 'Tasks', 'Auth', 'Files', 'FILES_OFFICE', 'schemaOf_', 'withLock', 'newId', 'appError', 'localDate_', 'Export', 'openExport', 'closeExport', 'freezePortal', 'unfreezePortal'];

function load(globals) {
  const code = serverSources().map((s) => '// ── ' + s.path + '\n' + s.code).join('\n;\n');
  const names = Object.keys(globals);
  const factory = new Function(...names, `${code}\n;return { ${EXPORTS.join(', ')}, memo: DB_MEMO_ };`);
  return factory(...names.map((n) => globals[n]));
}

/** بايتات موقّعة (-128..127) كما يعيدها Apps Script */
const signed = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const toBuffer = (v) => (typeof v === 'string' ? Buffer.from(v, 'utf8') : bufferOf(v));

/**
 * file: مسار القاعدة أو ':memory:' · filesDir: مجلد الملفات المرفوعة · derive: نتائج التحويل الجاهزة
 * mail(store): خدمة MailApp (بدونها يُسجَّل البريد ولا يُرسل) · testDrive/clock/log للاختبارات
 */
export function createRuntime({ file, filesDir, derive = () => null, mail, testDrive, clock, log } = {}) {
  const store = openStore(file || ':memory:');
  const gas = createGas({ clock, log });
  const g = gas.globals;
  g.PropertiesService = sqliteProperties(store);
  Object.assign(g.Utilities, {
    getUuid: () => randomUUID(),
    computeDigest(alg, value) {
      if (alg !== 'SHA_256') throw new Error('Only SHA_256 is supported');
      return signed(createHash('sha256').update(toBuffer(value)).digest());
    },
    base64Decode: (str) => signedView(Buffer.from(String(str), 'base64')),
    base64Encode: (v) => toBuffer(v).toString('base64'),
    newBlob: blobOf,
    computeHmacSha256Signature: (value, key) => signed(createHmac('sha256', toBuffer(key)).update(toBuffer(value)).digest())
  });

  const now = () => g.Date.now();
  const drive = createDiskDrive({ store, dir: filesDir, now, derive, hooks: testDrive ? gas.state : {} });
  g.DriveApp = drive.DriveApp;
  g.Drive = drive.Drive;
  const mailer = mail ? mail(store, now) : null;
  if (mailer) g.MailApp = mailer.MailApp;

  const srv = load(g);
  const db = installSqliteDb(srv, store, g.PropertiesService.getScriptProperties());

  // قاعدة الوحدة كـ «ملف» في Drive: نسخها (Backup.run_) يحفظ محتواها JSON
  const driveFile = g.DriveApp.getFileById;
  g.DriveApp.getFileById = (id) => {
    const key = /^sqlite:(\w+)$/.exec(String(id));
    if (!key) return driveFile(id);
    return {
      getId: () => dbFileId(key[1]),
      makeCopy: (name, folder) => folder.createFile(blobOf(Buffer.from(JSON.stringify(db.dump(key[1])), 'utf8'), BACKUP_MIME, name))
    };
  };

  /** كل طلب يبدأ بقراءة جديدة كما في Apps Script، فلا يبقى في الذاكرة سجل عدّله طلب سابق */
  const fresh = () => { srv.memo.rows = {}; srv.memo.idx = {}; };
  /** معاملة واحدة للبيانات والملفات: تُحفظ كلها أو تُلغى كلها */
  function atomic(fn, failed) {
    fresh();
    let undone = false;
    try {
      return store.transaction(fn, (out) => { undone = failed(out); return undone; });
    } catch (e) { undone = true; throw e; } finally {
      if (undone) { drive.undo(); db.forget(); fresh(); } else drive.commit();
    }
  }
  const route = srv.Router.handle;
  srv.Router.handle = (req) => atomic(() => route(req), (r) => !r.ok && r.error.code === 'INTERNAL');
  /** عمل في الخلفية بالقواعد نفسها */
  const job = (fn) => atomic(fn, () => false);

  return { srv, gas, store, drive, mail: mailer, job, handle: srv.Router.handle, close() { store.close(); } };
}
