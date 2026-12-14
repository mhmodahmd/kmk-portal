/**
 * طبقة بيانات SQLite: تستبدل دوال core/Db.js العامة بنفس السلوك، دون تغيير كود الوحدات.
 *
 * - جدول لكل ورقة باسم «<قاعدة>.<جدول>»، والقيم نصوص بصيغة Db.toCell_ نفسها (فتُنقل بيانات Sheets كما هي).
 * - rowid يحفظ ترتيب الإدراج، كترتيب صفوف الورقة.
 * - الأعمدة الجديدة في المخطط تُضاف تلقائياً، ولا يُحذف شيء.
 */
import { DatabaseSync } from 'node:sqlite';

const q = (name) => '"' + String(name).replace(/"/g, '""') + '"';

export function openStore(file) {
  const sql = new DatabaseSync(file);
  sql.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;');
  sql.exec('CREATE TABLE IF NOT EXISTS _props (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID');
  const cache = new Map();
  /** أمر مُجهَّز يُعاد استخدامه */
  const stmt = (text) => {
    let s = cache.get(text);
    if (!s) { s = sql.prepare(text); cache.set(text, s); }
    return s;
  };
  let open = false;
  return {
    sql,
    stmt,
    /** معاملة واحدة. failed(result) تعيد true لإلغاء ما كُتب */
    transaction(fn, failed = () => false) {
      if (open) return fn();
      sql.exec('BEGIN IMMEDIATE');
      open = true;
      try {
        const out = fn();
        const undo = failed(out);
        sql.exec(undo ? 'ROLLBACK' : 'COMMIT');
        return out;
      } catch (e) {
        if (sql.isTransaction) sql.exec('ROLLBACK');
        throw e;
      } finally { open = false; }
    },
    close() { cache.clear(); sql.close(); }
  };
}

/** PropertiesService فوق جدول _props */
export function sqliteProperties(store) {
  const props = {
    getProperty(k) { const r = store.stmt('SELECT value FROM _props WHERE key = ?').get(String(k)); return r ? r.value : null; },
    setProperty(k, v) { store.stmt('INSERT INTO _props (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(String(k), String(v)); return props; },
    deleteProperty(k) { store.stmt('DELETE FROM _props WHERE key = ?').run(String(k)); return props; },
    getProperties() { const o = {}; store.stmt('SELECT key, value FROM _props').all().forEach((r) => { o[r.key] = r.value; }); return o; },
    setProperties(o) { Object.keys(o).forEach((k) => props.setProperty(k, o[k])); return props; }
  };
  return { getScriptProperties: () => props };
}

/** معرّف «ملف» قاعدة الوحدة في Script Properties (بدل معرّف ملف Sheets) */
export const dbFileId = (dbKey) => 'sqlite:' + dbKey;

/** يستبدل دوال Db. srv: كائن الخادم المحمَّل من runtime.mjs */
export function installSqliteDb(srv, store, props) {
  const { Db, schemaOf_, withLock, newId, appError, memo } = srv;
  const ready = new Map();

  /** يضمن وجود الجدول وأعمدته مرة واحدة في عمر الخادم، ويعيد وصفه */
  function table(dbKey, name) {
    const key = dbKey + '.' + name;
    const known = ready.get(key);
    if (known) return known;
    const schema = schemaOf_(dbKey);
    if (!schema) throw new Error('Unknown db: ' + dbKey);
    if (!schema[name]) throw new Error('Missing table ' + key);
    const cols = schema[name].map((c) => c[0]);
    const types = schema[name].map((c) => c[1]);
    const t = q(key);
    store.sql.exec(`CREATE TABLE IF NOT EXISTS ${t} (rowid INTEGER PRIMARY KEY, ${cols.map((c) => q(c) + " TEXT NOT NULL DEFAULT ''").join(', ')})`);
    const have = new Set(store.sql.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
    cols.filter((c) => !have.has(c)).forEach((c) => store.sql.exec(`ALTER TABLE ${t} ADD COLUMN ${q(c)} TEXT NOT NULL DEFAULT ''`));
    if (cols.includes('id')) store.sql.exec(`CREATE INDEX IF NOT EXISTS ${q('ix.' + key)} ON ${t} (id)`);
    const propKey = 'DB_' + dbKey.toUpperCase();
    if (!props.getProperty(propKey)) props.setProperty(propKey, dbFileId(dbKey));
    const list = cols.map(q).join(', ');
    const meta = {
      key, cols, types, hasId: cols.includes('id'),
      select: `SELECT rowid AS _row, ${list} FROM ${t} ORDER BY rowid`,
      byId: `SELECT rowid AS _row, ${list} FROM ${t} WHERE id = ? ORDER BY rowid LIMIT 1`,
      insert: `INSERT INTO ${t} (${list}) VALUES (${cols.map(() => '?').join(', ')})`,
      update: `UPDATE ${t} SET ${cols.map((c) => q(c) + ' = ?').join(', ')} WHERE rowid = ?`,
      remove: `DELETE FROM ${t} WHERE rowid = ?`
    };
    // إنشاء الجدول داخل طلب أُلغي يُلغى معه، فلا نتذكره إلا خارج المعاملة (انظر forget)
    ready.set(key, meta);
    return meta;
  }

  const parse = (m, raw) => {
    const o = {};
    for (let i = 0; i < m.cols.length; i++) o[m.cols[i]] = Db.fromCell_(raw[m.cols[i]], m.types[i]);
    return o;
  };
  const cells = (m, obj) => m.cols.map((c, i) => Db.toCell_(obj[c], m.types[i]));
  const filled = (raw, m) => m.cols.some((c) => raw[c] !== '');

  Object.assign(Db, {
    spreadsheet_(dbKey) {
      const schema = schemaOf_(dbKey);
      if (!schema) throw new Error('Unknown db: ' + dbKey);
      Object.keys(schema).forEach((name) => table(dbKey, name));
      return { getId: () => dbFileId(dbKey), getName: () => dbKey, getUrl: () => dbFileId(dbKey) };
    },
    sheet_() { throw new Error('Db.sheet_ is not available on SQLite'); },

    bump_(dbKey, name) {
      delete memo.rows[dbKey + '.' + name];
      delete memo.idx[dbKey + '.' + name];
    },

    view(dbKey, name) {
      const key = dbKey + '.' + name;
      if (memo.rows[key]) return memo.rows[key];
      const m = table(dbKey, name);
      const rows = store.stmt(m.select).all().filter((r) => filled(r, m)).map((r) => parse(m, r));
      memo.rows[key] = rows;
      return rows;
    },

    get(dbKey, name, id) {
      if (!id) return null;
      const m = table(dbKey, name);
      if (!m.hasId) return null;
      const raw = store.stmt(m.byId).get(String(id));
      return raw ? parse(m, raw) : null;
    },

    insert(dbKey, name, obj) { return Db.insertMany(dbKey, name, [obj])[0]; },

    insertMany(dbKey, name, list) {
      if (!list.length) return [];
      return withLock(() => store.transaction(() => {
        const m = table(dbKey, name);
        const rows = list.map((o) => { const r = Object.assign({}, o); if (!r.id && m.hasId) r.id = newId(); return r; });
        rows.forEach((r) => store.stmt(m.insert).run(...cells(m, r)));
        Db.bump_(dbKey, name);
        return rows;
      }));
    },

    update(dbKey, name, id, changes) {
      return withLock(() => {
        const m = table(dbKey, name);
        const raw = m.hasId ? store.stmt(m.byId).get(String(id)) : null;
        if (!raw) throw appError('السجل غير موجود.', 'NOT_FOUND');
        const next = Object.assign(parse(m, raw), changes, { id });
        store.stmt(m.update).run(...cells(m, next), raw._row);
        Db.bump_(dbKey, name);
        return next;
      });
    },

    remove(dbKey, name, id) {
      return withLock(() => {
        const m = table(dbKey, name);
        const raw = m.hasId ? store.stmt(m.byId).get(String(id)) : null;
        if (!raw) return false;
        store.stmt(m.remove).run(raw._row);
        Db.bump_(dbKey, name);
        return true;
      });
    },

    updateWhere(dbKey, name, fn) {
      return withLock(() => store.transaction(() => {
        const m = table(dbKey, name);
        let n = 0;
        store.stmt(m.select).all().forEach((raw) => {
          if (!filled(raw, m)) return;
          const row = parse(m, raw);
          const ch = fn(row);
          if (!ch) return;
          n++;
          store.stmt(m.update).run(...cells(m, Object.assign(row, ch)), raw._row);
        });
        if (n) Db.bump_(dbKey, name);
        return n;
      }));
    },

    removeWhere(dbKey, name, pred) {
      return withLock(() => store.transaction(() => {
        const m = table(dbKey, name);
        let n = 0;
        store.stmt(m.select).all().forEach((raw) => {
          if (!filled(raw, m) || !pred(parse(m, raw))) return;
          n++;
          store.stmt(m.remove).run(raw._row);
        });
        if (n) Db.bump_(dbKey, name);
        return n;
      }));
    },

    raiseSerial(key, n) {
      return withLock(() => {
        const rows = Db.find('core', 'Serials', (r) => r.key === key);
        if (!rows.length) Db.insert('core', 'Serials', { key, last: n });
        else if (rows[0].last < n) Db.updateWhere('core', 'Serials', (r) => (r.key === key ? { last: n } : null));
      });
    },

    nextSerial(key, pad) {
      return withLock(() => {
        const rows = Db.find('core', 'Serials', (r) => r.key === key);
        const n = rows.length ? rows[0].last + 1 : 1;
        if (!rows.length) Db.insert('core', 'Serials', { key, last: n });
        else Db.updateWhere('core', 'Serials', (r) => (r.key === key ? { last: n } : null));
        return key + '-' + String(n).padStart(pad || 4, '0');
      });
    }
  });

  return {
    /** بعد إلغاء معاملة: قد تكون جداول أُنشئت فيها قد زالت */
    forget() { ready.clear(); },
    /** محتوى قاعدة وحدة كاملاً (للنسخة الاحتياطية لكل وحدة) */
    dump(dbKey) {
      const out = {};
      Object.keys(schemaOf_(dbKey)).forEach((name) => { const m = table(dbKey, name); out[name] = store.stmt(m.select).all().map((r) => cells(m, parse(m, r))); });
      return out;
    }
  };
}
