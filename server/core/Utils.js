/**
 * أدوات عامة: الأخطاء، المعرّفات، التجزئة، التواريخ، التحقق من المدخلات.
 */

/** خطأ موجّه للمستخدم: رسالته بالعربي تُعرض كما هي في الواجهة. */
function appError(message, code) {
  var e = new Error(message);
  e.isAppError = true;
  e.code = code || 'BAD_REQUEST';
  return e;
}

function nowIso() { return new Date().toISOString(); }

function newId() { return Utilities.getUuid().replace(/-/g, '').slice(0, 20); }

function randomToken_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }

function bytesToHex_(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

function sha256Hex_(text) {
  return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8));
}

function hmacHex_(text, secret) {
  return bytesToHex_(Utilities.computeHmacSha256Signature(String(text), String(secret), Utilities.Charset.UTF_8));
}

/** مقارنة ثابتة الزمن لتقليل تسريب المعلومات عبر التوقيت. */
function safeEquals_(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** يحوّل الأرقام العربية-الهندية إلى إنجليزية. */
function normalizeDigits(value) {
  return String(value == null ? '' : value)
    .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
    .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
}

function requireText(value, label, max) {
  var v = String(value == null ? '' : value).trim();
  if (!v) throw appError('أدخل ' + label + '.');
  if (max && v.length > max) throw appError(label + ' أطول من المسموح (' + max + ' حرفاً).');
  return v;
}

function optionalText(value, max) {
  var v = String(value == null ? '' : value).trim();
  if (max && v.length > max) v = v.slice(0, max);
  return v;
}

function normalizeUsername(value) {
  var v = normalizeDigits(value).trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(v)) {
    throw appError('اسم المستخدم من 3 إلى 32 حرفاً إنجليزياً أو أرقام أو . _ - بلا مسافات.');
  }
  return v;
}

function optionalEmail(value) {
  var v = optionalText(value, 100);
  if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw appError('البريد الإلكتروني غير صحيح.');
  return v;
}

function bool_(v) { return v === true || v === 'true' || v === 1 || v === '1'; }

// ───────── تشفير متماثل لنصوص قصيرة (بيانات التواصل) ─────────
// Apps Script لا يوفّر AES: تدفق مفتاح من HMAC-SHA256 بوضع العدّاد وقيمة عشوائية لكل نص، ثم رمز تحقق HMAC
// على الناتج (encrypt-then-MAC). الصيغة: v1:nonce:cipherHex:tag. المفتاح من Script Properties ولا يغادر الخادم.
function keystream_(key, nonce, n) {
  var out = [];
  for (var i = 0; out.length < n; i++) {
    var h = hmacHex_('ks:' + nonce + ':' + i, key);
    for (var j = 0; j < h.length && out.length < n; j += 2) out.push(parseInt(h.substr(j, 2), 16));
  }
  return out;
}

function sealText_(text, key) {
  if (text == null || text === '') return '';
  var bin = unescape(encodeURIComponent(String(text)));
  var nonce = Utilities.getUuid().replace(/-/g, '');
  var ks = keystream_(key, nonce, bin.length), hex = '';
  for (var i = 0; i < bin.length; i++) { var b = bin.charCodeAt(i) ^ ks[i]; hex += (b < 16 ? '0' : '') + b.toString(16); }
  return 'v1:' + nonce + ':' + hex + ':' + hmacHex_('tag:' + nonce + ':' + hex, key).slice(0, 32);
}

function openText_(sealed, key) {
  if (!sealed) return '';
  var p = String(sealed).split(':');
  if (p.length !== 4 || p[0] !== 'v1' || !safeEquals_(hmacHex_('tag:' + p[1] + ':' + p[2], key).slice(0, 32), p[3])) throw new Error('sealed text tampered');
  var ks = keystream_(key, p[1], p[2].length / 2), bin = '';
  for (var i = 0; i < p[2].length; i += 2) bin += String.fromCharCode(parseInt(p[2].substr(i, 2), 16) ^ ks[i / 2]);
  return decodeURIComponent(escape(bin));
}

function intIn_(v, min, max, label) {
  var n = Math.round(Number(normalizeDigits(v)));
  if (isNaN(n) || n < min || n > max) throw appError(label + ' يجب أن يكون بين ' + min + ' و ' + max + '.');
  return n;
}

// ───────── التاريخ والوقت بتوقيت الكويت (UTC+3 ثابت بلا توقيت صيفي) ─────────
var KW_OFFSET_MS = 3 * 3600000;

/** yyyy-mm-dd بتوقيت الكويت للحظة (ms أو ISO) أو للآن */
function localDate_(at) {
  var ms = at == null ? Date.now() : (typeof at === 'number' ? at : new Date(at).getTime());
  return new Date(ms + KW_OFFSET_MS).toISOString().slice(0, 10);
}

function localMonth_() { return localDate_().slice(0, 7); }

/** دقائق منذ منتصف ليل يوم ds المحلي حتى اللحظة at (قد تتجاوز 1440 بعد منتصف الليل) */
function minutesFrom_(ds, at) {
  var ms = typeof at === 'number' ? at : new Date(at).getTime();
  return Math.round((ms - tsAt_(ds, '00:00')) / 60000);
}

/** لحظة (ms) لتاريخ ووقت محليين */
function tsAt_(ds, hm) {
  var p = ds.split('-').map(Number);
  var m = hm2min_(hm);
  return Date.UTC(p[0], p[1] - 1, p[2], 0, m) - KW_OFFSET_MS;
}

/** HH:mm محلي للحظة */
function localHm_(at) {
  if (!at) return '';
  var ms = typeof at === 'number' ? at : new Date(at).getTime();
  return new Date(ms + KW_OFFSET_MS).toISOString().slice(11, 16);
}

function isDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  var p = s.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

function requireDate_(s, label) {
  var v = normalizeDigits(s).trim();
  if (!isDate_(v)) throw appError('أدخل ' + label + ' صحيحاً.');
  return v;
}

function optionalDate_(s, label) {
  var v = normalizeDigits(s).trim();
  if (!v) return '';
  if (!isDate_(v)) throw appError('تاريخ غير صحيح في: ' + label + '.');
  return v;
}

function addDays_(ds, n) { var p = ds.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); }
function dowOf_(ds) { var p = ds.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); }
function daysBetween_(a, b) {
  var pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
}
function daysInMonth_(month) { var p = month.split('-').map(Number); return new Date(Date.UTC(p[0], p[1], 0)).getUTCDate(); }
function hm2min_(s) { var m = /^(\d{1,2}):(\d{2})$/.exec(normalizeDigits(s).trim()); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : NaN; }

function requireTime_(s, label) {
  var v = normalizeDigits(s).trim();
  if (isNaN(hm2min_(v))) throw appError('أدخل ' + label + ' بصيغة ساعة:دقيقة.');
  var m = hm2min_(v);
  return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2);
}

function requireMonth_(s) {
  var v = normalizeDigits(s || localMonth_()).trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw appError('الشهر غير صحيح.');
  return v;
}

/** dd/mm/yyyy للعرض */
function dmy_(ds) { return ds ? ds.split('-').reverse().join('/') : ''; }

var DAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** «الأحد 22/11/2026» */
function dayDmy_(ds) { return ds ? DAYS_AR[dowOf_(ds)] + ' ' + dmy_(ds) : ''; }

/** مدة بالأيام كما تُقرأ: «يوم واحد»، «يومين» في وسط الجملة و«يومان» وحدها (alone)، «3 أيام»، «12 يوماً»، «100 يوم» */
function daysText_(n, alone) {
  n = Number(n) || 0;
  if (n === 1) return 'يوم واحد';
  if (n === 2) return alone ? 'يومان' : 'يومين';
  var r = Math.abs(n) % 100;
  return n + (r >= 3 && r <= 10 ? ' أيام' : r > 10 ? ' يوماً' : ' يوم');
}

/** مدة بالدقائق كما تُقرأ: «45 دقيقة»، «ساعة»، «ساعتين و15 دقيقة» («ساعتان» وحدها) */
function minutesText_(min, alone) {
  min = Math.max(0, Math.round(Number(min) || 0));
  var h = Math.floor(min / 60), m = min % 60;
  if (!h) return m + ' دقيقة';
  var hours = h === 1 ? 'ساعة' : h === 2 ? (alone ? 'ساعتان' : 'ساعتين') : h <= 10 ? h + ' ساعات' : h + ' ساعة';
  return m ? hours + ' و' + m + ' دقيقة' : hours;
}

/** قرار متاح في صفحة القرار (extra: blocked سبب منعه، then الصفحة بعده، noNote إن كانت وحدته لا تحفظ ملاحظة معه): ما يُكتب على الزر، وما يحدث بعده بجملة واحدة. id: approve | return | reject | ask | forward */
function reviewAction_(id, label, effect, extra) { return Object.assign({ id: id, label: label, effect: effect || '', blocked: '' }, extra || {}); }

/** «17:05» ← «05:05 م» (docs/02 §10: الوقت 12 ساعة) */
function hm12_(hm) {
  var min = hm2min_(hm);
  if (isNaN(min)) return hm || '';
  var h = Math.floor(min / 60), t = ('0' + (h % 12 || 12)).slice(-2) + ':' + ('0' + (min % 60)).slice(-2);
  return h < 12 ? t + ' ص' : t + ' م';
}

function indexBy_(rows, key) {
  var o = {};
  rows.forEach(function (r) { o[r[key || 'id']] = r; });
  return o;
}

/** يقارن إصدارين بصيغة x.y.z */
function compareVersions_(a, b) {
  var pa = String(a || '0').split('.'), pb = String(b || '0').split('.');
  for (var i = 0; i < 3; i++) {
    var d = (Number(pa[i]) || 0) - (Number(pb[i]) || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

// ───────── المبالغ (بالفلس: أعداد صحيحة، الدينار = 1000 فلس) ─────────
/** فلوس من قيمة مخزّنة أو رقم بالدينار */
function fils_(kwd) {
  var n = Number(normalizeDigits(kwd));
  if (!isFinite(n)) throw appError('المبلغ غير صحيح.');
  return Math.round(n * 1000);
}

/** يحلّل مبلغاً أدخله المستخدم بالدينار ويعيده بالفلس. opts: { allowZero, allowNegative, max (بالدينار) } */
function parseMoney_(input, label, opts) {
  opts = opts || {};
  var s = normalizeDigits(input).replace(/٫/g, '.').replace(/[,،\s]/g, '');
  if (s === '') throw appError('أدخل ' + label + '.');
  if (!/^-?(\d+(\.\d{1,3})?|\.\d{1,3})$/.test(s)) throw appError(label + ' غير صحيح (ثلاث خانات عشرية كحد أقصى).');
  var f = Math.round(Number(s) * 1000);
  if (f < 0 && !opts.allowNegative) throw appError(label + ' لا يمكن أن يكون سالباً.');
  if (f === 0 && !opts.allowZero) throw appError(label + ' يجب أن يكون أكبر من صفر.');
  if (opts.max != null && Math.abs(f) > opts.max * 1000) throw appError(label + ' يتجاوز الحد المسموح.');
  return f;
}

/** عرض مبلغ بالفلس: 1,234.500 د.ك */
function kwd_(f, noCurrency) {
  f = Math.round(Number(f) || 0);
  var sign = f < 0 ? '-' : '';
  f = Math.abs(f);
  var d = String(Math.floor(f / 1000)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  var r = String(f % 1000);
  while (r.length < 3) r = '0' + r;
  return sign + d + '.' + r + (noCurrency ? '' : ' د.ك');
}
