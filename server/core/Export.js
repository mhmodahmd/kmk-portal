/**
 * تصدير نسخة كاملة للقراءة فقط إلى الخادم المحلي (docs/12): لا يعدّل شيئاً غير سطر في سجل العمليات.
 *
 * حمايتان معاً: مدير النظام، ونافذة زمنية لا يفتحها إلا مالك مشروع Apps Script بتشغيل openExport() من المحرر.
 * خارج النافذة كل إجراءات التصدير مرفوضة، فاختراق حساب المدير وحده لا يكفي لأخذ البيانات.
 */
var EXPORT_HOURS = 3;
/** أسرار وإعدادات تحتاجها البيانات لتُقرأ على الخادم الجديد (مثل مفتاح تشفير بيانات المشتركين) */
var EXPORT_PROPS = ['DEVICE_SECRET', 'PLT_BUYER_SECRET', 'SUB_DATA_KEY', 'WEB_ORIGINS'];
var EXPORT_PAGE_CHARS = 3000000;

/** يشغّلها مالك المشروع من المحرر: يفتح نافذة التصدير 3 ساعات */
function openExport() {
  var until = Date.now() + EXPORT_HOURS * 3600000;
  PropertiesService.getScriptProperties().setProperty('EXPORT_UNTIL', String(until));
  Logger.log('Export is open until ' + new Date(until).toISOString() + '. Run closeExport to close it now.');
}
/** يغلق نافذة التصدير فوراً */
function closeExport() {
  PropertiesService.getScriptProperties().deleteProperty('EXPORT_UNTIL');
  Logger.log('Export is closed.');
}

var Export = {
  require_: function () {
    var until = Number(PropertiesService.getScriptProperties().getProperty('EXPORT_UNTIL')) || 0;
    if (Date.now() > until) throw appError('التصدير مغلق. يفتحه مالك البوابة من محرر Apps Script (openExport).', 'EXPORT_CLOSED');
  },

  /** الأعمدة التي تحمل معرّف ملف. mainFileId معرّف سجل لا ملف */
  fileColumns_: function (dbKey, table) {
    return Object.keys(Db.types_(dbKey, table)).filter(function (c) { return /(File|Doc)Id$/.test(c) && c !== 'mainFileId'; });
  },

  /** محتوى جدول: صفوفه كما تُحفظ في الخلايا، وبصمتها، ومجموع كل عمود رقمي. يُستخدم في الطرفين للمطابقة */
  table_: function (dbKey, table) {
    var schema = schemaOf_(dbKey)[table], rows = Db.view(dbKey, table), sums = {};
    schema.forEach(function (c) {
      if (c[1] === 'num') sums[c[0]] = rows.reduce(function (a, r) { return a + (Number(r[c[0]]) || 0); }, 0);
    });
    var cells = rows.map(function (r) { return schema.map(function (c) { return Db.toCell_(r[c[0]], c[1]); }); });
    return { cols: schema.map(function (c) { return c[0]; }), cells: cells, rows: cells.length, sums: sums, hash: sha256Hex_(JSON.stringify(cells)) };
  },

  /** قاعدة موجودة فعلاً؟ (حتى لا يُنشئ التصدير ملفاً جديداً) */
  exists_: function (dbKey) { return !!PropertiesService.getScriptProperties().getProperty('DB_' + dbKey.toUpperCase()); },

  db_: function (dbKey) {
    if (BACKUP_DBS.indexOf(dbKey) < 0 || !Export.exists_(dbKey)) throw appError('قاعدة غير معروفة.', 'NOT_FOUND');
    return schemaOf_(dbKey);
  },
  tableOf_: function (p) {
    var dbKey = String(p.db || ''), table = String(p.table || ''), schema = Export.db_(dbKey);
    if (!Object.prototype.hasOwnProperty.call(schema, table)) throw appError('جدول غير معروف.', 'NOT_FOUND');
    return { db: dbKey, table: table };
  },

  /** system.export.start — القواعد الموجودة والإعدادات والمجلد الرئيسي */
  start: function (ctx) {
    Export.require_();
    Audit.log(ctx.user, 'system', 'data.export', 'Export', localDate_(), null);
    var props = PropertiesService.getScriptProperties(), out = { version: APP.VERSION, dbs: BACKUP_DBS.filter(Export.exists_), props: {}, root: null };
    EXPORT_PROPS.forEach(function (k) { var v = props.getProperty(k); if (v) out.props[k] = v; });
    var cfg = Settings.get_('files', {}) || {};
    if (cfg.rootId && Files.available_()) {
      try { out.root = { id: cfg.rootId, name: DriveApp.getFolderById(cfg.rootId).getName() }; } catch (e) { /* حُذف المجلد: يُنشأ غيره عند الحاجة */ }
    }
    return out;
  },

  /** system.export.summary — { db }: عدد صفوف كل جدول وبصمته ومجاميعه */
  summary: function (ctx, p) {
    Export.require_();
    var out = {};
    Object.keys(Export.db_(String(p.db || ''))).forEach(function (t) {
      var x = Export.table_(p.db, t);
      out[t] = { rows: x.rows, hash: x.hash, sums: x.sums };
    });
    return out;
  },

  /** system.export.rows — { db, table, from }: صفحة من الصفوف. next = 0 عند النهاية */
  rows: function (ctx, p) {
    Export.require_();
    var k = Export.tableOf_(p), x = Export.table_(k.db, k.table), from = Math.max(0, Number(p.from) || 0), i = from, size = 0;
    for (; i < x.rows && (i === from || size < EXPORT_PAGE_CHARS); i++) size += x.cells[i].join('').length + 3 * x.cols.length;
    return { cols: x.cols, rows: x.cells.slice(from, i), total: x.rows, hash: x.hash, next: i < x.rows ? i : 0 };
  },

  /** system.export.file — { db, table, id, col }: الملف الذي يشير إليه سجل. لا يقبل معرّف ملف مباشرة */
  file: function (ctx, p) {
    Export.require_();
    Files.require_();
    var k = Export.tableOf_(p), r = Db.getOrThrow(k.db, k.table, String(p.id || '')), col = String(p.col || '');
    if (Export.fileColumns_(k.db, k.table).indexOf(col) < 0 || !r[col]) throw appError('لا يوجد ملف.', 'NOT_FOUND');
    var f, blob, mime;
    try {
      f = DriveApp.getFileById(r[col]);
      mime = f.getMimeType();
      blob = mime === 'application/vnd.google-apps.document' ? f.getAs('text/plain') : f.getBlob();
    } catch (e) { throw appError('تعذّر فتح الملف.', 'FILE_UNAVAILABLE'); }
    var bytes = blob.getBytes();
    return {
      id: r[col], name: f.getName(), mimeType: mime, created: f.getDateCreated().getTime(), trashed: f.isTrashed(), size: bytes.length,
      sha256: bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)), data: Utilities.base64Encode(bytes)
    };
  }
};
