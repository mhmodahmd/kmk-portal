/**
 * بديل Google Drive على القرص، بالدوال التي يستخدمها server/ فقط.
 * البيانات الوصفية في جدول _files (داخل معاملة الطلب)، والمحتوى في <مجلد الملفات>/<أول حرفين>/<المعرّف>.
 * - ملف كُتب في طلب أُلغي يُحذف من القرص (undo)، والمحذوف من البوابة يبقى في السلة 30 يوماً (purge).
 */
import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statfsSync, writeSync } from 'node:fs';
import { join } from 'node:path';

const TRASH_DAYS = 30;
const GOOGLE = 'application/vnd.google-apps.';
export const BACKUP_MIME = 'application/x-kmk-backup';

const iterate = (list, api) => { let i = 0; return { hasNext: () => i < list.length, next: () => api(list[i++]) }; };
/** بايتات موقّعة (-128..127) كما يعيدها Apps Script، بلا نسخ */
export const signedView = (buf) => new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
export const bufferOf = (v) => {
  if (Buffer.isBuffer(v)) return v;
  if (ArrayBuffer.isView(v)) return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  return Buffer.from(Array.from(v || [], (b) => b & 255));
};

export function blobOf(bytes, mime, name) {
  const b = { getBytes: () => signedView(bufferOf(bytes)), getContentType: () => mime, getName: () => name, setName(n) { name = n; return b; }, getDataAsString: () => bufferOf(bytes).toString('utf8') };
  return b;
}

/**
 * dir: مجلد الملفات · derive(what, bytes): نتيجة تحويل جاهزة أو null · now(): الوقت
 * hooks (للاختبارات): driveLimit, driveExtraUsed, driveConvertFails، و driveTextOf لفهرسة النص فوراً
 */
export function createDiskDrive({ store, dir, derive, now = Date.now, hooks = {} }) {
  mkdirSync(dir, { recursive: true });
  store.sql.exec(`CREATE TABLE IF NOT EXISTS _files (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0,
    parent TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, trashed INTEGER, text TEXT) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS _files_parent ON _files (parent, kind, name)`);
  const one = (sql, ...a) => store.stmt(sql).get(...a);
  const all = (sql, ...a) => store.stmt(sql).all(...a);
  const run = (sql, ...a) => store.stmt(sql).run(...a);
  if (!one("SELECT 1 AS x FROM _files WHERE id = 'root'")) run("INSERT INTO _files (id, kind, name, created) VALUES ('root', 'folder', 'KMK One', ?)", now());

  const pathOf = (id) => join(dir, id.slice(0, 2), id);
  const readOnly = new Set();
  let written = [];

  function write(id, buf) {
    const p = pathOf(id);
    mkdirSync(join(dir, id.slice(0, 2)), { recursive: true });
    written.push(id);
    const fd = openSync(p + '.tmp', 'w');
    try { for (let at = 0; at < buf.length;) at += writeSync(fd, buf, at); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(p + '.tmp', p);
  }
  const erase = (id) => { rmSync(pathOf(id), { force: true }); rmSync(pathOf(id) + '.tmp', { force: true }); };

  function row(id, kind) {
    const r = one('SELECT * FROM _files WHERE id = ?', String(id));
    if (!r || r.kind !== kind) throw new Error('No item with the given ID could be found');
    return r;
  }
  function add(parent, blob, text = null) {
    const id = randomUUID().replace(/-/g, ''), buf = bufferOf(blob.getBytes());
    write(id, buf);
    run("INSERT INTO _files (id, kind, name, mime, size, parent, created, text) VALUES (?, 'file', ?, ?, ?, ?, ?, ?)", id, String(blob.getName() || ''), String(blob.getContentType() || ''), buf.length, parent, now(), text ?? (hooks.driveTextOf ? hooks.driveTextOf(buf) : null));
    return id;
  }

  const common = (r) => ({
    getId: () => r.id, getName: () => r.name, getUrl: () => '',
    isTrashed: () => !!one('SELECT trashed FROM _files WHERE id = ?', r.id)?.trashed,
    setTrashed(v) {
      // صيغ التحويل المؤقتة لا تحتاج سلة
      if (v && r.mime.startsWith(GOOGLE)) { run('DELETE FROM _files WHERE id = ?', r.id); erase(r.id); } else run('UPDATE _files SET trashed = ? WHERE id = ?', v ? now() : null, r.id);
    }
  });
  const fileApi = (r) => ({
    ...common(r),
    getBlob: () => blobOf(readFileSync(pathOf(r.id)), r.mime, r.name),
    getAs(mime) {
      if (!r.mime.startsWith(GOOGLE)) throw new Error('Conversion from ' + r.mime + ' to ' + mime + ' failed.');
      return blobOf(readFileSync(pathOf(r.id)), mime, r.name);
    },
    getMimeType: () => r.mime,
    getDateCreated: () => new Date(r.created), getSize: () => r.size
  });
  const folderApi = (r) => ({
    ...common(r),
    getParents: () => iterate(r.parent ? [r.parent] : [], (id) => folderApi(row(id, 'folder'))),
    createFolder(name) {
      const id = randomUUID().replace(/-/g, '');
      run("INSERT INTO _files (id, kind, name, parent, created) VALUES (?, 'folder', ?, ?, ?)", id, String(name), r.id, now());
      return folderApi(row(id, 'folder'));
    },
    getFoldersByName: (name) => iterate(all("SELECT * FROM _files WHERE parent = ? AND kind = 'folder' AND name = ? AND trashed IS NULL", r.id, String(name)), folderApi),
    getFilesByName: (name) => iterate(all("SELECT * FROM _files WHERE parent = ? AND kind = 'file' AND name = ? AND trashed IS NULL", r.id, String(name)), fileApi),
    getFiles: () => iterate(all("SELECT * FROM _files WHERE parent = ? AND kind = 'file' AND trashed IS NULL", r.id), fileApi),
    createFile(blob) {
      if (readOnly.has(r.id)) throw new Error('Access denied: DriveApp.');
      return fileApi(row(add(r.id, blob), 'file'));
    },
    /** للاختبارات فقط */
    _setReadOnly(v) { v ? readOnly.add(r.id) : readOnly.delete(r.id); }
  });

  const used = () => one("SELECT COALESCE(SUM(size), 0) AS n FROM _files WHERE kind = 'file' AND trashed IS NULL AND mime <> ?", BACKUP_MIME).n;
  const DriveApp = {
    getRootFolder: () => folderApi(row('root', 'folder')),
    createFolder: (name) => DriveApp.getRootFolder().createFolder(name),
    getFolderById: (id) => folderApi(row(id, 'folder')),
    getFileById: (id) => fileApi(row(id, 'file')),
    searchFiles(q) {
      const m = /fullText contains "((?:[^"\\]|\\.)*)"/.exec(String(q || ''));
      const needle = m ? m[1].replace(/\\(.)/g, '$1') : '';
      if (!needle) return iterate([], fileApi);
      return iterate(all("SELECT * FROM _files WHERE kind = 'file' AND trashed IS NULL AND text IS NOT NULL AND instr(lower(text), lower(?)) > 0", needle), fileApi);
    },
    // المساحة: ملفات البوابة مقابل ما يتسع له القرص لها (المستخدم منها + الفارغ)
    getStorageUsed: () => used() + (hooks.driveExtraUsed || 0),
    getStorageLimit() {
      if (hooks.driveLimit) return hooks.driveLimit;
      const s = statfsSync(dir);
      return used() + s.bavail * s.bsize;
    }
  };

  // «التحويل إلى صيغة جوجل»: النتيجة محضّرة مسبقاً (convert.mjs)، وإلا يفشل فتبقى المعاينة لاحقاً
  const Drive = {
    Files: {
      create(resource, blob, opts) {
        const parent = row((resource.parents || ['root'])[0], 'folder'), ocr = !!(opts && opts.ocrLanguage);
        const out = hooks.driveConvertFails ? null : derive(ocr ? 'ocr' : 'pdf', bufferOf(blob.getBytes()));
        if (!out) throw new Error('no converted copy is ready');
        const id = add(parent.id, blobOf(out, ocr ? 'text/plain' : resource.mimeType, resource.name), ocr ? out.toString('utf8') : null);
        if (ocr) run('UPDATE _files SET mime = ? WHERE id = ?', resource.mimeType, id);
        return { id, name: resource.name, mimeType: resource.mimeType };
      }
    }
  };

  return {
    DriveApp, Drive,
    add,
    /** ملف منقول من Google بمعرّفه نفسه، فلا يتغير أي سجل يشير إليه */
    importFile({ id, name, mime, created, trashed, parent, bytes }) {
      if (!/^[\w-]{3,}$/.test(id)) throw new Error('bad file id');
      write(id, bytes);
      run(`INSERT INTO _files (id, kind, name, mime, size, parent, created, trashed, text) VALUES (?, 'file', ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, mime = excluded.mime, size = excluded.size, trashed = excluded.trashed, text = COALESCE(excluded.text, text)`,
      id, name, mime, bytes.length, parent, created, trashed ? now() : null, mime.startsWith(GOOGLE) ? bytes.toString('utf8') : null);
    },
    importFolder: (id, name) => run("INSERT OR IGNORE INTO _files (id, kind, name, parent, created) VALUES (?, 'folder', ?, 'root', ?)", id, name, now()),
    read: (id) => readFileSync(pathOf(String(id))),
    info: (id) => one('SELECT * FROM _files WHERE id = ?', String(id)) || null,
    setText: (id, text) => run('UPDATE _files SET text = ? WHERE id = ?', text, String(id)),
    commit() { written = []; },
    /** بعد إلغاء الطلب: السجلات زالت مع المعاملة، ويُحذف ما كُتب على القرص */
    undo() { written.forEach(erase); written = []; },
    /** حذف نهائي لما بقي في السلة أكثر من 30 يوماً */
    purge() {
      const old = all("SELECT id FROM _files WHERE kind = 'file' AND trashed IS NOT NULL AND trashed < ?", now() - TRASH_DAYS * 86400000);
      old.forEach((r) => { run('DELETE FROM _files WHERE id = ?', r.id); erase(r.id); });
      return old.length;
    }
  };
}
