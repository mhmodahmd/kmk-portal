/**
 * يشغّل كود server/ نفسه على الجهاز: SQLite بدل Sheets، و node:crypto بدل Utilities.
 * الملفات والبريد والمشغّلات الزمنية من المحاكي مؤقتاً (المرحلة 2 في docs/12).
 */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGas } from '../server/test/gas-emulator.js';
import { dbFileId, installSqliteDb, openStore, sqliteProperties } from './db-sqlite.mjs';

const SERVER = fileURLToPath(new URL('../server/', import.meta.url));

function serverSources() {
  return ['core', 'modules'].flatMap((d) => readdirSync(join(SERVER, d), { recursive: true }).map((n) => join(d, n)))
    .filter((p) => p.endsWith('.js'))
    .map((p) => ({ path: p.replace(/\\/g, '/'), code: readFileSync(join(SERVER, p), 'utf8') }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}

const EXPORTS = ['Router', 'setup', 'doGet', 'processMailQueue', 'dailyMaintenance', 'subscriberReminders', 'installTriggers',
  'Notify', 'Backup', 'Db', 'Hr', 'Tasks', 'Auth', 'schemaOf_', 'withLock', 'newId', 'appError'];

function load(globals) {
  const code = serverSources().map((s) => '// ── ' + s.path + '\n' + s.code).join('\n;\n');
  const names = Object.keys(globals);
  const factory = new Function(...names, `${code}\n;return { ${EXPORTS.join(', ')}, memo: DB_MEMO_ };`);
  return factory(...names.map((n) => globals[n]));
}

/** بايتات موقّعة (-128..127) كما يعيدها Apps Script */
const signed = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const toBuffer = (v) => (Array.isArray(v) ? Buffer.from(v.map((b) => b & 255)) : Buffer.from(String(v), 'utf8'));

/**
 * file: مسار القاعدة أو ':memory:' · storage: حفظ الملفات التجريبية · clock/log للاختبارات
 */
export function createRuntime({ file, storage, clock, log } = {}) {
  const store = openStore(file || ':memory:');
  const gas = createGas({ storage, clock, log });
  const g = gas.globals;
  g.PropertiesService = sqliteProperties(store);
  Object.assign(g.Utilities, {
    getUuid: () => randomUUID(),
    computeDigest(alg, value) {
      if (alg !== 'SHA_256') throw new Error('Only SHA_256 is supported');
      return signed(createHash('sha256').update(toBuffer(value)).digest());
    },
    computeHmacSha256Signature: (value, key) => signed(createHmac('sha256', toBuffer(key)).update(toBuffer(value)).digest())
  });

  const srv = load(g);
  const db = installSqliteDb(srv, store, g.PropertiesService.getScriptProperties());

  // قاعدة الوحدة كـ «ملف» في Drive: نسخها (Backup.run_) يحفظ محتواها JSON
  const driveFile = g.DriveApp.getFileById;
  g.DriveApp.getFileById = (id) => {
    const key = /^sqlite:(\w+)$/.exec(String(id));
    if (!key) return driveFile(id);
    return {
      getId: () => dbFileId(key[1]),
      makeCopy(name, folder) {
        // المحتوى في json لا في bytes: نسخ القواعد لا تُحسب من مساحة الملفات، كنسخ Sheets على Google
        const copy = folder.createFile(g.Utilities.newBlob([], 'application/json', name));
        gas.state.drive.items[copy.getId()].json = JSON.stringify(db.dump(key[1]));
        return copy;
      }
    };
  };

  /** طلب واحد = معاملة واحدة. الخطأ غير المتوقع يلغي كل ما كتبه الطلب */
  const route = srv.Router.handle;
  srv.Router.handle = (req) => {
    memoReset();
    const out = store.transaction(() => route(req), (r) => !r.ok && r.error.code === 'INTERNAL');
    if (!out.ok && out.error.code === 'INTERNAL') { db.forget(); memoReset(); }
    return out;
  };
  /** كل طلب يبدأ بقراءة جديدة كما في Apps Script، فلا يبقى في الذاكرة سجل عدّله طلب سابق */
  function memoReset() { srv.memo.rows = {}; srv.memo.idx = {}; }

  return { srv, gas, store, handle: srv.Router.handle, close() { gas.flush(); store.close(); } };
}
