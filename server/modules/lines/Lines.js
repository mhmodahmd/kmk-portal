/**
 * وحدة خطوط الهاتف (0.18.0): خطوط الشركة لدى زين — مع من كل خط، ونقله، وفواتيره الشهرية ومن يدفعها. docs/10
 *
 * - صاحب الخط: موظف، أو مستلم من خارج الموظفين (سجله في People هنا وحدها)، أو قسم، أو استخدام آخر باسم حر، أو بلا مستلم.
 *   كل تسليم ونقل سطر في Moves لا يغيّره ما بعده. وأول تسجيل لمستلم خط لم يُسلَّم من قبل يحل محل سطره الأول.
 * - متحمل الفاتورة طرف واحد: الشركة، أو صاحب الخط (موظف أو مستلم)، أو جهة من قائمة الجهات؛ وغير الشركة إما
 *   يدفع لزين مباشرة (direct) أو تدفع الشركة ثم تسترد منه (recover).
 * - الفاتورة تحفظ صاحب الخط ومتحملها وقت تسجيلها: صاحب الشهر من كان معه الخط آخر يوم فيه.
 * - فاتورة عُلّمت مسددة أو محصّلة لا يغيّرها استيراد ولا تعديل ولا حذف حتى يُلغى تعليمها.
 * - متأخرات زين (0.19.0): مع فاتورة الشهر يُحفظ رصيد الخط عند زين (Statements). الدفعات تطفئ الأقدم أولاً، فما لا تشمله
 *   المتأخرات من فواتير سابقة يُعلَّم مسدداً «حسب رصيد زين»، ويعاد حسابه بعد كل تغيير في الفواتير أو الأرصدة (settle_).
 * - ملف زين (PDF أو Excel) وملف الخطوط يُقرآن في المتصفح ويُرسلان جداول من النصوص، ولا يُحفظان. المبالغ بالفلس.
 */
var LIN_SCHEMA = {
  Lines: [
    ['id', 'text'], ['number', 'text'], ['kind', 'text'], ['plan', 'text'], ['monthlyFee', 'num'], ['simNo', 'text'], ['status', 'text'],
    ['holderType', 'text'], ['holderId', 'text'], ['holderName', 'text'], ['holderSince', 'date'],
    ['payer', 'text'], ['partyId', 'text'], ['payMethod', 'text'],
    ['startDate', 'date'], ['commitmentEnd', 'date'], ['notes', 'text'],
    ['createdBy', 'text'], ['createdAt', 'ts'], ['updatedAt', 'ts']
  ],
  // فترة كل صاحب. الفترة المفتوحة (toDate فارغ) ترتيب دفعها هو ترتيب الخط الحالي
  Moves: [
    ['id', 'text'], ['lineId', 'text'], ['holderType', 'text'], ['holderId', 'text'], ['holderName', 'text'], ['fromDate', 'date'], ['toDate', 'date'],
    ['payer', 'text'], ['partyId', 'text'], ['payMethod', 'text'], ['note', 'text'], ['byId', 'text'], ['createdAt', 'ts']
  ],
  Parties: [['id', 'text'], ['name', 'text'], ['phone', 'text'], ['notes', 'text'], ['active', 'bool'], ['createdAt', 'ts'], ['updatedAt', 'ts']],
  People: [['id', 'text'], ['name', 'text'], ['phone', 'text'], ['notes', 'text'], ['createdAt', 'ts'], ['updatedAt', 'ts']],
  Bills: [
    ['id', 'text'], ['lineId', 'text'], ['month', 'text'], ['amount', 'num'],
    ['holderType', 'text'], ['holderId', 'text'], ['holderName', 'text'], ['payer', 'text'], ['partyId', 'text'], ['payMethod', 'text'],
    ['paidAt', 'date'], ['paidMethod', 'text'], ['paidRef', 'text'], ['paidBy', 'text'],
    ['recoveredAt', 'date'], ['recoveredMethod', 'text'], ['recoveredRef', 'text'], ['recoveredBy', 'text'],
    ['note', 'text'], ['importId', 'text'], ['createdBy', 'text'], ['createdAt', 'ts'], ['updatedAt', 'ts']
  ],
  Imports: [
    ['id', 'text'], ['month', 'text'], ['fileName', 'text'], ['rows', 'num'], ['added', 'num'], ['updated', 'num'], ['kept', 'num'],
    ['total', 'num'], ['unmatched', 'json'], ['byId', 'text'], ['at', 'ts']
  ],
  // رصيد زين للخط في شهر: arrears متأخراته قبل الشهر (السالب رصيد للشركة)، received ما دُفع خلاله.
  // carried ما لا تفسره فواتير مسجلة، وpartBill فاتورة تغطي المتأخرات جزءاً منها وpartPaid ما سُدد منها: يحسبها settlePlan_
  Statements: [
    ['id', 'text'], ['lineId', 'text'], ['month', 'text'], ['arrears', 'num'], ['received', 'num'], ['carried', 'num'], ['partBill', 'text'], ['partPaid', 'num'],
    ['source', 'text'], ['importId', 'text'], ['byId', 'text'], ['at', 'ts']
  ],
  Config: [['id', 'text'], ['key', 'text'], ['value', 'json'], ['updatedBy', 'text'], ['updatedAt', 'ts']]
};

var LIN = {
  KIND: { mobile: 'خط هاتف', data: 'خط إنترنت', other: 'خط آخر' },
  STATUS: { active: 'فعال', suspended: 'موقوف', cancelled: 'ملغى' },
  HOLDER: { employee: 'موظف', person: 'من خارج الموظفين', department: 'قسم', other: 'استخدام آخر', none: 'بلا مستلم' },
  PAYER: { company: 'الشركة', holder: 'صاحب الخط', party: 'جهة' },
  // allowance: خط شريك، تدفع الشركة وتخصم من مخصصه الشهري (لصاحب الخط وحده)
  PAY_METHOD: { direct: 'يدفع لزين مباشرة', recover: 'الشركة تدفع ثم تسترد', allowance: 'الشركة تدفع وتخصم من المخصص' },
  MARK_METHOD: { transfer: 'تحويل بنكي', knet: 'كي نت', cash: 'نقداً', salary: 'خصم من الراتب', allowance: 'خصم من المخصص الشهري', other: 'وسيلة أخرى', statement: 'حسب رصيد زين' },
  // طريقة يضعها النظام وحده حين يدل رصيد زين على السداد
  MARK_AUTO: 'statement',
  STATE: { unpaid: 'لم تُسدد لزين', to_recover: 'بانتظار التحصيل', done: 'مكتملة' },
  // ترتيب البحث عن عمود المبلغ في عناوين الملف
  AMOUNT_HEADERS: ['الفاتورة الجديدة', 'amount due','total due', 'total amount', 'net amount', 'total charges', 'total', 'amount', 'المبلغ المستحق', 'الإجمالي', 'الاجمالي', 'المجموع', 'المبلغ', 'القيمة'], // i18n:line
  COMMIT_ALERT_DAYS: 60,
  HIGH_RATIO: 1.25,
  MAX_ROWS: 5000,
  MAX_COLS: 60,
  MAX_AMOUNT: 100000,
  // ملاحظة سطر التسليم الذي كتبه ملف الخطوط، وبها يعرفه التراجع
  REGISTER_NOTE: 'من ملف الخطوط',
  // أطول ما يستغرقه استيراد واحد (حد تشغيل Apps Script)
  IMPORT_SPAN_MS: 6 * 60 * 1000
};

var Lines = {
  // ───────── أساسيات ─────────
  rows_: function (t) {
    var rows = Db.view('lines', t);
    // الشهر نص «YYYY-MM»، وقد يحوّله Sheets إلى تاريخ فيعود «YYYY-MM-DD»: يُوحَّد هنا
    if (t === 'Bills' || t === 'Imports' || t === 'Statements') rows.forEach(function (r) { if (r.month && r.month.length > 7) r.month = r.month.slice(0, 7); });
    return rows;
  },
  isMgr_: function (ctx) { return Permissions.has(ctx, 'lines', ['manager']); },
  canView_: function (ctx) { return Permissions.has(ctx, 'lines', ['viewer', 'manager']); },
  line_: function (id) { return Db.getOrThrow('lines', 'Lines', id, 'الخط'); },

  enum_: function (value, dict, label, fallback) {
    var v = String(value == null || value === '' ? (fallback == null ? '' : fallback) : value);
    if (!Object.prototype.hasOwnProperty.call(dict, v)) throw appError(label + ' غير صحيح.');
    return v;
  },
  list_: function (dict) { return Object.keys(dict).map(function (k) { return { id: k, label: dict[k] }; }); },

  /** رقم الخط: 8 أرقام بلا مفتاح الكويت */
  number_: function (v) {
    var d = normalizeDigits(v).replace(/\D/g, '');
    if (d.indexOf('00965') === 0) d = d.slice(5);
    else if (d.length === 11 && d.indexOf('965') === 0) d = d.slice(3);
    return d;
  },

  maps_: function () {
    return {
      emps: indexBy_(Staff.all_()), depts: indexBy_(Staff.depts_()), people: indexBy_(Lines.rows_('People')),
      parties: indexBy_(Lines.rows_('Parties')), lines: indexBy_(Lines.rows_('Lines'))
    };
  },

  holderName_: function (h, maps) {
    if (h.holderType === 'employee') { var e = maps.emps[h.holderId]; return e ? e.fullName : h.holderName; }
    if (h.holderType === 'person') { var x = maps.people[h.holderId]; return x ? x.name : h.holderName; }
    if (h.holderType === 'department') { var d = maps.depts[h.holderId]; return d ? d.name : h.holderName; }
    if (h.holderType === 'other') return h.holderName;
    return '';
  },

  payerName_: function (r, maps) {
    if (r.payer === 'holder') return Lines.holderName_(r, maps);
    if (r.payer === 'party') { var p = maps.parties[r.partyId]; return p ? p.name : ''; }
    return LIN.PAYER.company;
  },

  lineView_: function (l, maps) {
    var e = l.holderType === 'employee' ? maps.emps[l.holderId] : null;
    var dept = e && maps.depts[e.departmentId];
    return {
      id: l.id, number: l.number, kind: l.kind, kindLabel: LIN.KIND[l.kind] || l.kind, plan: l.plan, monthlyFee: l.monthlyFee, simNo: l.simNo,
      status: l.status, statusLabel: LIN.STATUS[l.status] || l.status,
      holderType: l.holderType, holderTypeLabel: LIN.HOLDER[l.holderType] || '', holderId: l.holderId, holderName: Lines.holderName_(l, maps),
      holderSince: l.holderSince, department: dept ? dept.name : '', terminated: !!e && e.status === 'terminated',
      payer: l.payer, partyId: l.partyId, payMethod: l.payMethod, payerName: Lines.payerName_(l, maps), payMethodLabel: LIN.PAY_METHOD[l.payMethod] || '',
      startDate: l.startDate, commitmentEnd: l.commitmentEnd, notes: l.notes
    };
  },

  /** تدفع الشركة لزين ثم تستوفيه: تحصيلاً أو خصماً من المخصص */
  recovers_: function (r) { return r.payMethod === 'recover' || r.payMethod === 'allowance'; },

  stateOf_: function (b) {
    if (!b.paidAt) return 'unpaid';
    return Lines.recovers_(b) && !b.recoveredAt ? 'to_recover' : 'done';
  },
  locked_: function (b) { return !!(b.paidAt || b.recoveredAt); },

  billView_: function (b, maps) {
    var line = maps.lines[b.lineId], state = Lines.stateOf_(b);
    return {
      id: b.id, lineId: b.lineId, number: line ? line.number : '', month: b.month, amount: b.amount, monthlyFee: line ? line.monthlyFee : 0,
      holderType: b.holderType, holderId: b.holderId, holderName: Lines.holderName_(b, maps),
      payer: b.payer, partyId: b.partyId, payMethod: b.payMethod, payerName: Lines.payerName_(b, maps), payMethodLabel: LIN.PAY_METHOD[b.payMethod] || '',
      needsRecovery: Lines.recovers_(b), state: state, stateLabel: LIN.STATE[state], locked: Lines.locked_(b),
      paidAt: b.paidAt, paidMethodLabel: LIN.MARK_METHOD[b.paidMethod] || '', paidRef: b.paidRef,
      recoveredAt: b.recoveredAt, recoveredMethodLabel: LIN.MARK_METHOD[b.recoveredMethod] || '', recoveredRef: b.recoveredRef, note: b.note
    };
  },

  sortBills_: function (a, b) { return String(b.month).localeCompare(String(a.month)) || String(a.number).localeCompare(String(b.number)); },

  // ───────── الصاحب ومتحمل الفاتورة ─────────
  /** { holderType, holderId, holderName } بعد التحقق */
  holderInput_: function (p) {
    var type = Lines.enum_(p.holderType, LIN.HOLDER, 'نوع صاحب الخط', 'none');
    if (type === 'employee') {
      var e = Staff.getOrThrow_(String(p.holderId || ''));
      if (e.status === 'terminated') throw appError('الموظف ' + e.fullName + ' انتهت خدمته.');
      return { holderType: type, holderId: e.id, holderName: e.fullName };
    }
    if (type === 'person') {
      if (p.holderId) {
        var who = Db.getOrThrow('lines', 'People', String(p.holderId), 'مستلم الخط');
        return { holderType: type, holderId: who.id, holderName: who.name };
      }
      // اسم مكتوب: إن كان مسجلاً استُعمل سجله، وإلا يُضاف بعد نجاح كل التحقق (ensurePerson_)
      var name = requireText(p.holderName, 'اسم مستلم الخط', 60);
      var found = Lines.personNamed_(name);
      return { holderType: type, holderId: found ? found.id : '', holderName: found ? found.name : name };
    }
    if (type === 'department') {
      var d = Db.getOrThrow('core', 'Departments', String(p.holderId || ''), 'القسم');
      return { holderType: type, holderId: d.id, holderName: d.name };
    }
    if (type === 'other') return { holderType: type, holderId: '', holderName: requireText(p.holderName, 'اسم الاستخدام', 60) };
    return { holderType: 'none', holderId: '', holderName: '' };
  },

  personNamed_: function (name) {
    var key = Lines.personKey_(name);
    return Lines.rows_('People').filter(function (x) { return Lines.personKey_(x.name) === key; })[0] || null;
  },

  /** يسجّل المستلم الجديد من خارج الموظفين ويضع معرّفه في holder. added: تُجمع فيه أسماء من أضيفوا */
  ensurePerson_: function (ctx, holder, added) {
    if (holder.holderType !== 'person' || holder.holderId) return holder;
    var found = Lines.personNamed_(holder.holderName);
    if (!found) {
      found = Db.insert('lines', 'People', { name: holder.holderName, phone: '', notes: '', createdAt: nowIso(), updatedAt: nowIso() });
      if (added) added.push(found.name);
      Audit.log(ctx.user, 'lines', 'person.save', 'Person', found.id, { name: found.name });
    }
    holder.holderId = found.id;
    holder.holderName = found.name;
    return holder;
  },

  /** { payer, partyId, payMethod } بعد التحقق من توافقه مع صاحب الخط. keepParty: جهة موقوفة مختارة من قبل */
  payInput_: function (p, holderType, keepParty) {
    var payer = Lines.enum_(p.payer, LIN.PAYER, 'من يدفع', 'company');
    if (payer === 'company') return { payer: payer, partyId: '', payMethod: '' };
    if (payer === 'holder' && holderType !== 'employee' && holderType !== 'person') {
      throw appError('«صاحب الخط يدفع» يكون لخط مع موظف أو مستلم. اختر الشركة أو جهة.');
    }
    var partyId = '';
    if (payer === 'party') {
      var party = Db.getOrThrow('lines', 'Parties', String(p.partyId || ''), 'الجهة');
      if (!party.active && party.id !== keepParty) throw appError('الجهة «' + party.name + '» موقوفة.');
      partyId = party.id;
    }
    var method = Lines.enum_(p.payMethod, LIN.PAY_METHOD, 'طريقة الدفع');
    if (method === 'allowance' && payer !== 'holder') throw appError('الخصم من المخصص لفاتورة يتحملها صاحب الخط.');
    return { payer: payer, partyId: partyId, payMethod: method };
  },

  movesOf_: function (lineId) {
    return Lines.rows_('Moves').filter(function (m) { return m.lineId === lineId; })
      .map(function (m, i) { return { m: m, i: i }; })
      .sort(function (a, b) { return a.m.fromDate.localeCompare(b.m.fromDate) || String(a.m.createdAt).localeCompare(String(b.m.createdAt)) || a.i - b.i; })
      .map(function (x) { return x.m; });
  },

  /** يغلق فترة الصاحب الحالي (بترتيب دفعها الأخير) ويفتح فترة للصاحب الجديد */
  move_: function (ctx, line, holder, pay, date, note) {
    Lines.movesOf_(line.id).filter(function (m) { return !m.toDate; }).forEach(function (m) {
      Db.update('lines', 'Moves', m.id, { toDate: date, payer: line.payer, partyId: line.partyId, payMethod: line.payMethod });
    });
    Db.insert('lines', 'Moves', Object.assign({ lineId: line.id, fromDate: date, toDate: '', note: note, byId: ctx.user.id, createdAt: nowIso() }, holder, pay));
    return Db.update('lines', 'Lines', line.id, Object.assign({ holderSince: date, updatedAt: nowIso() }, holder, pay));
  },

  /** خط لم يُسجَّل له مستلم قط: تسجيل مستلمه يحل محل سطره الأول */
  unrecorded_: function (line, moves) {
    return line.holderType === 'none' && moves.length === 1 && moves[0].holderType === 'none';
  },

  /** فواتير غير مسددة سُجلت بلا مستلم من شهر month تُنسب لمن سُجّل: assigned[lineId] = صاحبه وترتيب دفعه */
  claimBills_: function (assigned, month) {
    return Db.updateWhere('lines', 'Bills', function (b) {
      var to = assigned[b.lineId], m = String(b.month).slice(0, 7);
      // ما عُلّم مسدداً من رصيد زين وحده ما زال يُنسب إلى مستلمه
      var settled = !!b.recoveredAt || (!!b.paidAt && b.paidMethod !== LIN.MARK_AUTO);
      if (!to || b.holderType !== 'none' || settled || m < month) return null;
      // متحمل غُيّر على الفاتورة نفسها يبقى
      var change = b.payer === 'company' ? to : { holderType: to.holderType, holderId: to.holderId, holderName: to.holderName };
      return Object.assign({ month: m, updatedAt: nowIso() }, change);
    });
  },

  /** صاحب فاتورة الشهر ومتحملها: من كان معه الخط آخر يوم في الشهر، وإلا أول من سُجّل */
  snapshot_: function (line, month, moves) {
    var days = daysInMonth_(month), last = month + '-' + (days < 10 ? '0' : '') + days;
    var hit = null;
    moves.forEach(function (m) { if (m.fromDate <= last) hit = m; });
    return Lines.snapshotOfMove_(line, hit || moves[0] || null);
  },
  snapshotOfMove_: function (line, move) {
    var holder = move || line, pay = !move || !move.toDate ? line : move;
    return { holderType: holder.holderType, holderId: holder.holderId, holderName: holder.holderName, payer: pay.payer, partyId: pay.partyId, payMethod: pay.payMethod };
  },

  // ───────── القراءة ─────────
  lookups: function (ctx) {
    var view = Lines.canView_(ctx);
    var out = {
      isManager: Lines.isMgr_(ctx), canView: view, today: localDate_(), month: localMonth_(),
      kinds: Lines.list_(LIN.KIND), statuses: Lines.list_(LIN.STATUS), holderTypes: Lines.list_(LIN.HOLDER),
      payers: Lines.list_(LIN.PAYER), payMethods: Lines.list_(LIN.PAY_METHOD), markMethods: Lines.list_(Lines.manualMethods_()),
      employees: [], people: [], departments: [], parties: [], settings: null
    };
    if (!view) return out;
    var depts = indexBy_(Staff.depts_());
    out.employees = Staff.current_().map(function (e) {
      return { id: e.id, name: e.fullName, department: depts[e.departmentId] ? depts[e.departmentId].name : '' };
    }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
    out.departments = Staff.depts_().filter(function (d) { return d.active !== false; }).map(function (d) { return { id: d.id, name: d.name }; });
    out.people = Lines.personViews_();
    out.parties = Lines.partyViews_();
    out.settings = Lines.settings_();
    return out;
  },

  partyViews_: function () {
    var lines = Lines.rows_('Lines'), bills = Lines.rows_('Bills');
    return Lines.rows_('Parties').map(function (p) {
      return {
        id: p.id, name: p.name, phone: p.phone, notes: p.notes, active: p.active,
        lines: lines.filter(function (l) { return l.payer === 'party' && l.partyId === p.id; }).length,
        due: bills.filter(function (b) { return b.payer === 'party' && b.partyId === p.id && !(Lines.recovers_(b) ? b.recoveredAt : b.paidAt); })
          .reduce(function (n, b) { return n + b.amount; }, 0)
      };
    }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
  },

  personViews_: function () {
    var lines = Lines.rows_('Lines'), bills = Lines.rows_('Bills');
    return Lines.rows_('People').map(function (p) {
      var his = function (r) { return r.holderType === 'person' && r.holderId === p.id; };
      return {
        id: p.id, name: p.name, phone: p.phone, notes: p.notes,
        lines: lines.filter(his).length,
        due: bills.filter(function (b) { return his(b) && b.payer === 'holder' && !(Lines.recovers_(b) ? b.recoveredAt : b.paidAt); })
          .reduce(function (n, b) { return n + b.amount; }, 0)
      };
    }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
  },

  settings_: function () {
    var r = Lines.rows_('Config').filter(function (x) { return x.key === 'contract'; })[0];
    var v = (r && r.value) || {};
    return { contractNo: v.contractNo || '', accountNo: v.accountNo || '' };
  },

  /** خطوط المستخدم الحالي وفواتيره: لا يرى غيرها */
  mine: function (ctx) {
    var e = Staff.ofCtx_(ctx);
    if (!e) return { employee: false, lines: [], bills: [] };
    var maps = Lines.maps_();
    var isMine = function (r) { return r.holderType === 'employee' && r.holderId === e.id; };
    return {
      employee: true,
      lines: Lines.rows_('Lines').filter(isMine).map(function (l) { return Lines.lineView_(l, maps); }),
      bills: Lines.rows_('Bills').filter(isMine).map(function (b) { return Lines.billView_(b, maps); }).sort(Lines.sortBills_).slice(0, 60)
    };
  },

  lines: function () {
    var maps = Lines.maps_();
    return Lines.rows_('Lines').map(function (l) { return Lines.lineView_(l, maps); })
      .sort(function (a, b) { return a.number.localeCompare(b.number); });
  },

  line: function (ctx, p) {
    var l = Lines.line_(p && p.id), maps = Lines.maps_();
    var users = indexBy_(Db.view('core', 'Users'));
    var moves = Lines.movesOf_(l.id);
    var bal = Lines.balances_().lines[l.id];
    return {
      line: Object.assign(Lines.lineView_(l, maps), { unrecorded: Lines.unrecorded_(l, moves) }),
      zain: bal ? { arrears: bal.arrears, current: bal.current, due: bal.due, stated: bal.stated } : null,
      statements: Lines.rows_('Statements').filter(function (x) { return x.lineId === l.id; })
        .map(function (x) { return { month: x.month, arrears: x.arrears, received: x.received, manual: x.source === 'manual' }; })
        .sort(function (a, b) { return b.month.localeCompare(a.month); }),
      moves: moves.slice().reverse().map(function (m) {
        var snap = Lines.snapshotOfMove_(l, m);
        return {
          id: m.id, holderType: m.holderType, holderName: Lines.holderName_(m, maps), fromDate: m.fromDate, toDate: m.toDate,
          payerName: Lines.payerName_(snap, maps), payer: snap.payer, partyId: snap.partyId, payMethod: snap.payMethod, note: m.note,
          byName: users[m.byId] ? users[m.byId].fullName : ''
        };
      }),
      bills: Lines.rows_('Bills').filter(function (b) { return b.lineId === l.id; }).map(function (b) { return Lines.billView_(b, maps); }).sort(Lines.sortBills_)
    };
  },

  monthsWithBills_: function () {
    var out = {};
    Lines.rows_('Bills').forEach(function (b) { out[b.month] = true; });
    return Object.keys(out).sort().reverse();
  },

  totals_: function (bills) {
    var t = { count: bills.length, all: 0, company: 0, holder: 0, party: 0, unpaid: 0, unpaidCount: 0, toRecover: 0, toRecoverCount: 0 };
    bills.forEach(function (b) {
      t.all += b.amount;
      t[b.payer] = (t[b.payer] || 0) + b.amount;
      if (!b.paidAt) { t.unpaid += b.amount; t.unpaidCount++; }
      if (Lines.recovers_(b) && !b.recoveredAt) { t.toRecover += b.amount; t.toRecoverCount++; }
    });
    return t;
  },

  // ───────── متأخرات زين ─────────
  monthEnd_: function (month) { var d = daysInMonth_(month); return month + '-' + (d < 10 ? '0' : '') + d; },

  /** طرق التعليم التي يختارها المستخدم */
  manualMethods_: function () {
    var out = {};
    Object.keys(LIN.MARK_METHOD).forEach(function (k) { if (k !== LIN.MARK_AUTO) out[k] = LIN.MARK_METHOD[k]; });
    return out;
  },

  /** { arrears, received } من الإدخال اليدوي. غير المطلوب يعود null إن تُرك الحقلان فارغين */
  statementInput_: function (p, required) {
    var text = function (v) { return String(v == null ? '' : v).trim(); };
    if (!required && text(p.arrears) === '' && text(p.received) === '') return null;
    return {
      arrears: !required && text(p.arrears) === '' ? 0 : parseMoney_(p.arrears, 'المتأخرات', { allowZero: true, allowNegative: true, max: LIN.MAX_AMOUNT }),
      received: text(p.received) === '' ? 0 : parseMoney_(p.received, 'المدفوع', { allowZero: true, max: LIN.MAX_AMOUNT })
    };
  },

  /** يحفظ أرصدة [{ lineId, month, arrears, received }]، وكل رصيد يحل محل رصيد خطه في شهره */
  saveStatements_: function (ctx, list, source, importId) {
    var have = {};
    Lines.rows_('Statements').forEach(function (x) { have[x.lineId + ':' + x.month] = x.id; });
    var fresh = [], changes = {};
    list.forEach(function (x) {
      var rec = { month: x.month, arrears: x.arrears, received: x.received, source: source, importId: importId || '', byId: ctx.user.id, at: nowIso() };
      var id = have[x.lineId + ':' + x.month];
      if (id) changes[id] = rec;
      else fresh.push(Object.assign({ lineId: x.lineId, carried: x.arrears, partBill: '', partPaid: 0 }, rec));
    });
    Db.insertMany('lines', 'Statements', fresh);
    if (Object.keys(changes).length) Db.updateWhere('lines', 'Statements', function (x) { return changes[x.id] || null; });
  },

  /**
   * ما تدل عليه أرصدة هذه الخطوط، دون حفظ. extra[lineId] رصيد يُضاف أو يحل محل رصيد شهره (للمعاينة).
   * لكل رصيد بترتيب الأشهر: متأخراته تغطي أحدث فواتير الخط السابقة لشهره، وما قبلها مسدد.
   * فاتورة عُلّمت يدوياً بتاريخ بعد نهاية شهر الرصيد كانت غير مسددة عنده، وما عُلّم قبل ذلك ليس من متأخراته.
   * يعيد marks[billId] = تعليم أو إلغاؤه، وstate[statementId] = { carried, partBill, partPaid } لما تغيّر، وعدد ما سيُعلَّم وما سيُلغى.
   */
  settlePlan_: function (lineIds, extra) {
    extra = extra || {};
    var want = {}, stmts = {}, bills = {}, today = localDate_();
    lineIds.forEach(function (id) { want[id] = true; });
    Lines.rows_('Statements').forEach(function (x) { if (want[x.lineId]) (stmts[x.lineId] = stmts[x.lineId] || []).push(x); });
    Lines.rows_('Bills').forEach(function (b) { if (want[b.lineId]) (bills[b.lineId] = bills[b.lineId] || []).push(b); });
    var out = { marks: {}, state: {}, paid: 0, paidAmount: 0, unpaid: 0 };
    Object.keys(want).forEach(function (lineId) {
      var list = stmts[lineId] || [], add = extra[lineId];
      if (add) list = list.filter(function (x) { return x.month !== add.month; }).concat([add]);
      list = list.slice().sort(function (a, b) { return a.month.localeCompare(b.month); });
      var own = (bills[lineId] || []).slice().sort(function (a, b) { return b.month.localeCompare(a.month); });
      var by = {};
      list.forEach(function (x) {
        var end = Lines.monthEnd_(x.month), left = Math.max(0, x.arrears), open = 0, partBill = '', partPaid = 0;
        own.forEach(function (b) {
          if (b.month >= x.month || by[b.id]) return;
          var manual = !!b.paidAt && b.paidMethod !== LIN.MARK_AUTO;
          if (manual && b.paidAt <= end) return;
          if (left > 0) {
            if (left < b.amount) { partBill = b.id; partPaid = b.amount - left; }
            open += Math.min(left, b.amount);
            left = Math.max(0, left - b.amount);
          } else if (!manual) by[b.id] = x;
        });
        var next = { carried: x.arrears - open, partBill: partBill, partPaid: partPaid };
        if (x === add) Object.assign(x, next);
        else if (x.carried !== next.carried || (x.partBill || '') !== partBill || (x.partPaid || 0) !== partPaid) out.state[x.id] = next;
      });
      own.forEach(function (b) {
        var x = by[b.id], auto = !!b.paidAt && b.paidMethod === LIN.MARK_AUTO;
        if (x) {
          if (auto && b.paidRef === x.month) return;
          var end = Lines.monthEnd_(x.month);
          out.marks[b.id] = { paidAt: end < today ? end : today, paidMethod: LIN.MARK_AUTO, paidRef: x.month, paidBy: x.byId || '' };
          if (!auto) { out.paid++; out.paidAmount += b.amount; }
        } else if (auto) {
          out.marks[b.id] = { paidAt: '', paidMethod: '', paidRef: '', paidBy: '' };
          out.unpaid++;
        }
      });
    });
    return out;
  },

  /** يطبّق settlePlan_ على هذه الخطوط. يُستدعى بعد كل تغيير في فواتيرها أو أرصدتها */
  settle_: function (ctx, lineIds, quiet) {
    var plan = Lines.settlePlan_(lineIds);
    if (Object.keys(plan.marks).length) {
      Db.updateWhere('lines', 'Bills', function (b) {
        var ch = plan.marks[b.id];
        return ch ? Object.assign({ month: String(b.month).slice(0, 7), updatedAt: nowIso() }, ch) : null;
      });
    }
    if (Object.keys(plan.state).length) {
      Db.updateWhere('lines', 'Statements', function (x) {
        var ch = plan.state[x.id];
        return ch ? Object.assign({ month: String(x.month).slice(0, 7) }, ch) : null;
      });
    }
    if (!quiet && (plan.paid || plan.unpaid)) {
      Audit.log(ctx.user, 'lines', 'bills.settle', 'Bill', '', { amount: plan.paidAmount, note: 'عُلّمت مسددة: ' + plan.paid + '، أُلغي تعليمها: ' + plan.unpaid });
    }
    return plan;
  },

  /** آخر شهر فيه فاتورة أو رصيد */
  lastMonth_: function () {
    var last = '';
    Lines.rows_('Bills').forEach(function (b) { if (b.month > last) last = b.month; });
    Lines.rows_('Statements').forEach(function (x) { if (x.month > last) last = x.month; });
    return last || localMonth_();
  },

  /**
   * لكل خط الآن: arrears ما عليه لزين من قبل آخر شهر (السالب رصيد للشركة)، وcurrent ما لم يُسدد من رسوم آخر شهر، وdue مجموعهما.
   * المتأخرات = ما حمله آخر رصيد للخط مما لا تفسره فواتير + فواتيره غير المسددة قبل آخر شهر.
   */
  balances_: function () {
    var last = Lines.lastMonth_(), out = {};
    var at = function (id) {
      return out[id] || (out[id] = { arrears: 0, current: 0, due: 0, late: 0, since: '', stated: '', manual: false, carried: 0, partBill: '', partPaid: 0 });
    };
    Lines.rows_('Statements').forEach(function (x) {
      var o = at(x.lineId);
      if (x.month < o.stated) return;
      o.stated = x.month; o.manual = x.source === 'manual'; o.carried = x.carried; o.partBill = x.partBill; o.partPaid = x.partPaid;
    });
    Lines.rows_('Bills').forEach(function (b) {
      if (b.paidAt) return;
      var o = at(b.lineId);
      if (b.month >= last) { o.current += b.amount; return; }
      o.arrears += b.id === o.partBill ? b.amount - o.partPaid : b.amount;
      o.late++;
      if (!o.since || b.month < o.since) o.since = b.month;
    });
    Object.keys(out).forEach(function (id) { var o = out[id]; o.arrears += o.carried; o.due = o.arrears + o.current; });
    return { month: last, lines: out };
  },

  /** تبويب المتأخرات: الخطوط التي عليها شيء لزين، وما استلمته زين كما في أرصدتها */
  arrears: function () {
    var maps = Lines.maps_(), bal = Lines.balances_();
    var totals = { arrears: 0, count: 0, credit: 0, current: 0, due: 0, received: 0 };
    var rows = [];
    Lines.rows_('Lines').forEach(function (l) {
      var o = bal.lines[l.id];
      if (!o || (!o.arrears && !o.current)) return;
      if (o.arrears > 0) { totals.arrears += o.arrears; totals.count++; } else totals.credit -= o.arrears;
      totals.current += o.current;
      totals.due += o.due;
      rows.push({
        lineId: l.id, number: l.number, status: l.status, holderType: l.holderType, holderName: Lines.holderName_(l, maps), payerName: Lines.payerName_(l, maps),
        arrears: o.arrears, current: o.current, due: o.due, late: o.late, since: o.since, stated: o.stated, manual: o.manual
      });
    });
    var payments = [];
    Lines.rows_('Statements').forEach(function (x) {
      var l = maps.lines[x.lineId];
      if (!l || !x.received) return;
      if (x.month === bal.month) totals.received += x.received;
      payments.push({ lineId: l.id, number: l.number, holderType: l.holderType, holderName: Lines.holderName_(l, maps), month: x.month, received: x.received, manual: x.source === 'manual' });
    });
    return {
      month: bal.month, totals: totals,
      rows: rows.sort(function (a, b) { return b.arrears - a.arrears || a.number.localeCompare(b.number); }),
      payments: payments.sort(function (a, b) { return b.month.localeCompare(a.month) || a.number.localeCompare(b.number); }).slice(0, 1000)
    };
  },

  statementSave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var line = Lines.line_(p.lineId);
      var month = Lines.pastMonth_(p.month);
      var v = Lines.statementInput_(p, true);
      Lines.saveStatements_(ctx, [{ lineId: line.id, month: month, arrears: v.arrears, received: v.received }], 'manual', '');
      var plan = Lines.settle_(ctx, [line.id], true);
      Audit.log(ctx.user, 'lines', 'statement.save', 'Line', line.id, {
        number: line.number, label: month, amount: v.arrears, note: 'المدفوع: ' + kwd_(v.received) + '، عُلّمت مسددة: ' + plan.paid + '، أُلغي تعليمها: ' + plan.unpaid
      });
      return { paid: plan.paid, unpaid: plan.unpaid };
    });
  },

  statementRemove: function (ctx, p) {
    return withLock(function () {
      var line = Lines.line_(p && p.lineId), month = requireMonth_(p && p.month);
      var removed = Db.removeWhere('lines', 'Statements', function (x) { return x.lineId === line.id && String(x.month).slice(0, 7) === month; });
      if (!removed) throw appError('لا متأخرات مسجلة لهذا الخط في هذا الشهر.', 'NOT_FOUND');
      var plan = Lines.settle_(ctx, [line.id], true);
      Audit.log(ctx.user, 'lines', 'statement.delete', 'Line', line.id, { number: line.number, label: month, note: 'أُلغي تعليمها: ' + plan.unpaid });
      return { paid: plan.paid, unpaid: plan.unpaid };
    });
  },

  bills: function (ctx, p) {
    var months = Lines.monthsWithBills_();
    var month = p && p.month ? requireMonth_(p.month) : (months[0] || localMonth_());
    var maps = Lines.maps_();
    var rows = Lines.rows_('Bills').filter(function (b) { return b.month === month; });
    var has = {};
    rows.forEach(function (b) { has[b.lineId] = true; });
    return {
      month: month, months: months, totals: Lines.totals_(rows),
      bills: rows.map(function (b) { return Lines.billView_(b, maps); }).sort(function (a, b) { return a.number.localeCompare(b.number); }),
      missing: Lines.rows_('Lines').filter(function (l) { return l.status === 'active' && !has[l.id]; })
        .map(function (l) { return Lines.lineView_(l, maps); })
    };
  },

  dashboard: function (ctx, p) {
    var months = Lines.monthsWithBills_();
    var month = p && p.month ? requireMonth_(p.month) : (months[0] || localMonth_());
    var maps = Lines.maps_();
    var bills = Lines.rows_('Bills'), lines = Lines.rows_('Lines');
    var of = function (m) { return bills.filter(function (b) { return b.month === m; }); };

    var trend = [];
    var parts = month.split('-').map(Number);
    for (var i = 5; i >= 0; i--) {
      var m = new Date(Date.UTC(parts[0], parts[1] - 1 - i, 1)).toISOString().slice(0, 7);
      var t = Lines.totals_(of(m));
      trend.push({ month: m, all: t.all, company: t.company, holder: t.holder, party: t.party });
    }

    var debtors = {};
    bills.forEach(function (b) {
      if (!Lines.recovers_(b) || b.recoveredAt) return;
      var key = b.payer + ':' + (b.payer === 'party' ? b.partyId : b.holderId);
      var d = debtors[key] || (debtors[key] = { key: key, kind: b.payer, name: Lines.payerName_(b, maps), count: 0, amount: 0, allowance: 0, months: {} });
      d.count++; d.amount += b.amount; d.months[b.month] = true;
      if (b.payMethod === 'allowance') d.allowance += b.amount;
    });

    var live = lines.filter(function (l) { return l.status !== 'cancelled'; });
    var views = live.map(function (l) { return Lines.lineView_(l, maps); });
    var today = localDate_(), until = addDays_(today, LIN.COMMIT_ALERT_DAYS);
    var all = Lines.totals_(bills);
    var late = { count: 0, amount: 0 }, bal = Lines.balances_().lines;
    Object.keys(bal).forEach(function (id) { if (bal[id].arrears > 0) { late.count++; late.amount += bal[id].arrears; } });
    return {
      month: month, months: months, arrears: late,
      totals: Lines.totals_(of(month)),
      previous: trend[trend.length - 2].all,
      trend: trend,
      unpaid: { count: all.unpaidCount, amount: all.unpaid },
      toRecover: { count: all.toRecoverCount, amount: all.toRecover },
      debtors: Object.keys(debtors).map(function (k) { var d = debtors[k]; d.months = Object.keys(d.months).sort(); return d; })
        .sort(function (a, b) { return b.amount - a.amount; }),
      lines: {
        total: live.length,
        active: lines.filter(function (l) { return l.status === 'active'; }).length,
        suspended: lines.filter(function (l) { return l.status === 'suspended'; }).length,
        cancelled: lines.length - live.length,
        employees: live.filter(function (l) { return l.holderType === 'employee'; }).length
      },
      alerts: {
        terminated: views.filter(function (v) { return v.terminated; }),
        unassigned: views.filter(function (v) { return v.status === 'active' && v.holderType === 'none'; }),
        ending: views.filter(function (v) { return v.commitmentEnd && v.commitmentEnd >= today && v.commitmentEnd <= until; })
          .sort(function (a, b) { return a.commitmentEnd.localeCompare(b.commitmentEnd); }),
        high: of(month).map(function (b) { return Lines.billView_(b, maps); })
          .filter(function (b) { return b.monthlyFee > 0 && b.amount > b.monthlyFee * LIN.HIGH_RATIO; })
          .sort(function (a, b) { return (b.amount - b.monthlyFee) - (a.amount - a.monthlyFee); })
      }
    };
  },

  // ───────── الخطوط ─────────
  assertNumberFree_: function (number, exceptId) {
    if (!/^\d{8}$/.test(number)) throw appError('رقم الخط 8 أرقام.');
    if (Db.view('lines', 'Lines').some(function (l) { return l.number === number && l.id !== exceptId; })) throw appError('الرقم ' + number + ' مسجل من قبل.');
  },

  lineSave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var cur = p.id ? Lines.line_(p.id) : null;
      var number = Lines.number_(p.number);
      Lines.assertNumberFree_(number, cur && cur.id);
      var rec = {
        number: number,
        kind: Lines.enum_(p.kind, LIN.KIND, 'نوع الخط', 'mobile'),
        plan: optionalText(p.plan, 60),
        monthlyFee: String(p.monthlyFee == null ? '' : p.monthlyFee).trim() === '' ? 0 : parseMoney_(p.monthlyFee, 'الاشتراك الشهري', { allowZero: true, max: LIN.MAX_AMOUNT }),
        simNo: optionalText(normalizeDigits(p.simNo), 30),
        status: Lines.enum_(p.status, LIN.STATUS, 'حالة الخط', 'active'),
        startDate: optionalDate_(p.startDate, 'بداية العقد'),
        commitmentEnd: optionalDate_(p.commitmentEnd, 'نهاية الالتزام'),
        notes: optionalText(p.notes, 500),
        updatedAt: nowIso()
      };
      if (rec.startDate && rec.commitmentEnd && rec.commitmentEnd < rec.startDate) throw appError('نهاية الالتزام قبل بداية العقد.');
      var cancelled = rec.status === 'cancelled';
      var today = localDate_();
      if (!cur) {
        var holder = cancelled ? { holderType: 'none', holderId: '', holderName: '' } : Lines.holderInput_(p);
        var pay = Lines.payInput_(cancelled ? {} : p, holder.holderType);
        var since = optionalDate_(p.holderSince, 'تاريخ التسليم') || today;
        if (since > today) throw appError('تاريخ التسليم لا يكون في المستقبل.');
        Lines.ensurePerson_(ctx, holder);
        var saved = Db.insert('lines', 'Lines', Object.assign(rec, holder, pay, { holderSince: since, createdBy: ctx.user.id, createdAt: nowIso() }));
        Db.insert('lines', 'Moves', Object.assign({ lineId: saved.id, fromDate: since, toDate: '', note: '', byId: ctx.user.id, createdAt: nowIso() }, holder, pay));
        Audit.log(ctx.user, 'lines', 'line.create', 'Line', saved.id, {
          number: number, name: holder.holderName, toEmployee: holder.holderType === 'employee' ? holder.holderId : ''
        });
        return { id: saved.id };
      }
      // صاحب الخط لا يتغير من هنا: بالنقل فقط
      var arrangement = cancelled ? { payer: cur.payer, partyId: cur.partyId, payMethod: cur.payMethod } : Lines.payInput_(p, cur.holderType, cur.partyId);
      var next = Db.update('lines', 'Lines', cur.id, Object.assign(rec, arrangement));
      // إلغاء الخط يجعله بلا مستلم
      if (cancelled && cur.holderType !== 'none') {
        Lines.move_(ctx, next, { holderType: 'none', holderId: '', holderName: '' }, { payer: 'company', partyId: '', payMethod: '' }, today, 'إلغاء الخط');
      }
      Audit.log(ctx.user, 'lines', 'line.update', 'Line', cur.id, { number: number, status: LIN.STATUS[rec.status] });
      return { id: cur.id };
    });
  },

  lineTransfer: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var line = Lines.line_(p.id);
      if (line.status === 'cancelled') throw appError('الخط ملغى. أعد تفعيله قبل نقله.');
      var holder = Lines.holderInput_(p);
      var same = holder.holderType === line.holderType && (holder.holderType === 'other' ? holder.holderName === line.holderName : holder.holderId === line.holderId);
      if (same) throw appError('الخط مع هذا الصاحب أصلاً. لتغيير من يدفع عدّل الخط.');
      var pay = Lines.payInput_(p, holder.holderType, line.partyId);
      var date = requireDate_(p.date, 'تاريخ النقل');
      if (date > localDate_()) throw appError('تاريخ النقل لا يكون في المستقبل.');
      var moves = Lines.movesOf_(line.id);
      // أول مستلم يُسجَّل للخط: تاريخه تاريخ استلامه الفعلي ولو سبق إضافة الخط إلى النظام
      var first = Lines.unrecorded_(line, moves);
      if (!first && line.holderSince && date < line.holderSince) throw appError('تاريخ النقل قبل تسليم الخط لصاحبه الحالي (' + dmy_(line.holderSince) + ').');
      var from = Lines.holderName_(line, Lines.maps_());
      var note = optionalText(p.note, 300);
      Lines.ensurePerson_(ctx, holder);
      var bills = 0;
      if (first) {
        Db.update('lines', 'Moves', moves[0].id, Object.assign({ fromDate: date, note: note, byId: ctx.user.id }, holder, pay));
        Db.update('lines', 'Lines', line.id, Object.assign({ holderSince: date, updatedAt: nowIso() }, holder, pay));
        var assigned = {};
        assigned[line.id] = Object.assign({}, holder, pay);
        bills = Lines.claimBills_(assigned, date.slice(0, 7));
      } else {
        Lines.move_(ctx, line, holder, pay, date, note);
      }
      Audit.log(ctx.user, 'lines', 'line.transfer', 'Line', line.id, {
        number: line.number, name: (from || LIN.HOLDER.none) + ' ← ' + (holder.holderName || LIN.HOLDER.none), date: date,
        fromEmployee: line.holderType === 'employee' ? line.holderId : '', toEmployee: holder.holderType === 'employee' ? holder.holderId : ''
      });
      return { id: line.id, bills: bills };
    });
  },

  lineRemove: function (ctx, p) {
    return withLock(function () {
      var line = Lines.line_(p && p.id);
      if (Lines.rows_('Bills').some(function (b) { return b.lineId === line.id; })) throw appError('للخط فواتير مسجلة فلا يُحذف. اجعل حالته «ملغى».');
      Db.removeWhere('lines', 'Moves', function (m) { return m.lineId === line.id; });
      Db.removeWhere('lines', 'Statements', function (x) { return x.lineId === line.id; });
      Db.remove('lines', 'Lines', line.id);
      Audit.log(ctx.user, 'lines', 'line.delete', 'Line', line.id, { number: line.number });
      return true;
    });
  },

  // ───────── الفواتير ─────────
  pastMonth_: function (v) {
    var month = requireMonth_(v);
    if (month > localMonth_()) throw appError('لا تُسجَّل فاتورة لشهر لم يأتِ.');
    return month;
  },

  billSave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var cur = p.id ? Db.getOrThrow('lines', 'Bills', p.id, 'الفاتورة') : null;
      var line = Lines.line_(cur ? cur.lineId : p.lineId);
      var month = cur ? Lines.rows_('Bills').filter(function (b) { return b.id === cur.id; })[0].month : Lines.pastMonth_(p.month);
      if (!cur && Lines.rows_('Bills').some(function (b) { return b.lineId === line.id && b.month === month; })) {
        throw appError('للخط فاتورة مسجلة لهذا الشهر. عدّلها بدل إضافة أخرى.');
      }
      var moves = Lines.movesOf_(line.id);
      var snap;
      if (p.moveId) {
        var move = moves.filter(function (m) { return m.id === p.moveId; })[0];
        if (!move) throw appError('فترة صاحب الخط غير موجودة.', 'NOT_FOUND');
        snap = Lines.snapshotOfMove_(line, move);
      } else {
        snap = cur ? { holderType: cur.holderType, holderId: cur.holderId, holderName: cur.holderName, payer: cur.payer, partyId: cur.partyId, payMethod: cur.payMethod }
          : Lines.snapshot_(line, month, moves);
      }
      if (p.payer) Object.assign(snap, Lines.payInput_(p, snap.holderType, snap.partyId));
      var rec = Object.assign(snap, {
        amount: parseMoney_(p.amount, 'مبلغ الفاتورة', { allowZero: true, max: LIN.MAX_AMOUNT }),
        note: optionalText(p.note, 300), updatedAt: nowIso()
      });
      if (cur && Lines.locked_(cur)) {
        var changed = ['amount', 'holderType', 'holderId', 'payer', 'partyId', 'payMethod'].some(function (k) { return String(rec[k] || '') !== String(cur[k] || ''); });
        if (changed) throw appError('الفاتورة مسددة أو محصّلة. ألغِ التعليم أولاً ثم عدّلها.');
      }
      var stated = Lines.statementInput_(p);
      var id;
      if (cur) { Db.update('lines', 'Bills', cur.id, Object.assign(rec, { month: month })); id = cur.id; }
      else id = Db.insert('lines', 'Bills', Object.assign(rec, { lineId: line.id, month: month, createdBy: ctx.user.id, createdAt: nowIso() })).id;
      if (stated) Lines.saveStatements_(ctx, [{ lineId: line.id, month: month, arrears: stated.arrears, received: stated.received }], 'manual', '');
      Audit.log(ctx.user, 'lines', cur ? 'bill.update' : 'bill.create', 'Bill', id, { number: line.number, label: month, amount: rec.amount });
      Lines.settle_(ctx, [line.id]);
      return { id: id };
    });
  },

  billRemove: function (ctx, p) {
    return withLock(function () {
      var bill = Db.getOrThrow('lines', 'Bills', p && p.id, 'الفاتورة');
      if (Lines.locked_(bill)) throw appError('الفاتورة مسددة أو محصّلة. ألغِ التعليم أولاً ثم احذفها.');
      var line = Db.get('lines', 'Lines', bill.lineId);
      Db.remove('lines', 'Bills', bill.id);
      Audit.log(ctx.user, 'lines', 'bill.delete', 'Bill', bill.id, { number: line ? line.number : '', label: String(bill.month).slice(0, 7), amount: bill.amount });
      Lines.settle_(ctx, [bill.lineId]);
      return true;
    });
  },

  /** تعليم فاتورة أو أكثر «سُددت لزين» (paid) أو «حُصّلت» (recovered)، أو التراجع (undo) */
  billsMark: function (ctx, p) {
    p = p || {};
    var what = p.what === 'recovered' ? 'recovered' : p.what === 'paid' ? 'paid' : '';
    if (!what) throw appError('طلب غير صالح.', 'BAD_REQUEST');
    var ids = {};
    (Array.isArray(p.ids) ? p.ids : []).forEach(function (id) { ids[String(id)] = true; });
    if (!Object.keys(ids).length) throw appError('اختر فاتورة واحدة على الأقل.');
    var undo = bool_(p.undo), date = '', method = '', ref = '';
    if (!undo) {
      date = requireDate_(p.date, 'التاريخ');
      if (date > localDate_()) throw appError('التاريخ لا يكون في المستقبل.');
      method = Lines.enum_(p.method, Lines.manualMethods_(), 'الطريقة');
      if (what === 'paid' && (method === 'salary' || method === 'allowance')) throw appError('الخصم من الراتب أو المخصص للتحصيل، لا للسداد إلى زين.');
      ref = optionalText(p.ref, 60);
    }
    return withLock(function () {
      if (undo && what === 'paid' && Lines.rows_('Bills').some(function (b) { return ids[b.id] && b.paidAt && b.paidMethod === LIN.MARK_AUTO; })) {
        throw appError('من المختار فواتير عُلّمت مسددة حسب رصيد زين. عدّل متأخرات خطها بدل إلغاء تعليمها.');
      }
      var total = 0, touched = {};
      var changed = Db.updateWhere('lines', 'Bills', function (b) {
        if (!ids[b.id]) return null;
        if (what === 'recovered' && !Lines.recovers_(b)) return null;
        if (undo ? !b[what + 'At'] : !!b[what + 'At']) return null;
        total += b.amount;
        touched[b.lineId] = true;
        var ch = { updatedAt: nowIso(), month: String(b.month).slice(0, 7) };
        ch[what + 'At'] = date; ch[what + 'Method'] = method; ch[what + 'Ref'] = ref; ch[what + 'By'] = undo ? '' : ctx.user.id;
        return ch;
      });
      if (changed) {
        Audit.log(ctx.user, 'lines', undo ? 'bills.unmark' : 'bills.' + what, 'Bill', '', {
          label: what === 'paid' ? 'السداد إلى زين' : 'التحصيل', amount: total, date: date, note: 'عدد الفواتير: ' + changed
        });
        if (what === 'paid') Lines.settle_(ctx, Object.keys(touched));
      }
      return { changed: changed, skipped: Object.keys(ids).length - changed };
    });
  },

  /** يحذف فواتير الشهر غير المعلّمة (لإعادة استيراد ملف خاطئ) */
  monthClear: function (ctx, p) {
    var month = requireMonth_(p && p.month);
    return withLock(function () {
      var touched = {};
      var removed = Db.removeWhere('lines', 'Bills', function (b) {
        var hit = String(b.month).slice(0, 7) === month && !Lines.locked_(b);
        if (hit) touched[b.lineId] = true;
        return hit;
      });
      // أرصدة ملف الشهر تذهب معه، فيعود ما علّمته مسدداً
      var stated = Db.removeWhere('lines', 'Statements', function (x) {
        var hit = String(x.month).slice(0, 7) === month && x.source === 'pdf';
        if (hit) touched[x.lineId] = true;
        return hit;
      });
      if (removed || stated) {
        Lines.settle_(ctx, Object.keys(touched), true);
        Audit.log(ctx.user, 'lines', 'bills.clear', 'Bill', month, { label: month, note: 'عدد الفواتير: ' + removed });
      }
      return { removed: removed };
    });
  },

  // ───────── قراءة الملفات المستوردة ─────────
  amount_: function (v) {
    var s = normalizeDigits(v).replace(/٫/g, '.').replace(/(د\.?\s?ك\.?|kwd|kd)/ig, '').replace(/[,،\s]/g, '');
    if (!/^-?(\d+(\.\d+)?|\.\d+)$/.test(s)) return null;
    return Math.round(Number(s) * 1000);
  },

  /** صفوف الملف كما أرسلها المتصفح ← نصوص مقصوصة الأطراف */
  cells_: function (raw) {
    if (!Array.isArray(raw) || !raw.length) throw appError('الملف فارغ.');
    if (raw.length > LIN.MAX_ROWS) throw appError('الملف أكبر من المسموح (' + LIN.MAX_ROWS + ' صف).');
    return raw.map(function (r) { return (Array.isArray(r) ? r : []).slice(0, LIN.MAX_COLS).map(function (c) { return String(c == null ? '' : c).trim(); }); });
  },

  /** عمود أرقام الهواتف (أو المختار) وسطر العناوين فوقه وصفوف البيانات. null = لا عمود فيه أرقام */
  table_: function (rows, wanted) {
    var width = rows.reduce(function (n, r) { return Math.max(n, r.length); }, 0);
    var known = {};
    Lines.rows_('Lines').forEach(function (l) { known[l.number] = true; });
    var phone = function (cell) {
      if (!/^[+\d\s\-()٠-٩]+$/.test(cell || '')) return '';
      var n = Lines.number_(cell);
      return known[n] || /^[4569]\d{7}$/.test(n) ? n : '';
    };
    var chosen = function (v) { var n = v === '' || v == null ? -1 : Number(v); return n >= 0 && n < width && Math.floor(n) === n ? n : -1; };

    var numberCol = chosen(wanted);
    if (numberCol < 0) {
      var best = 0;
      for (var c = 0; c < width; c++) {
        var score = rows.reduce(function (n, r) { var x = phone(r[c]); return n + (x ? (known[x] ? 1000 : 1) : 0); }, 0);
        if (score > best) { best = score; numberCol = c; }
      }
    }
    if (numberCol < 0) return null;
    var first = -1;
    for (var i = 0; i < rows.length && first < 0; i++) if (phone(rows[i][numberCol])) first = i;
    if (first < 0) throw appError('العمود المختار لا يحوي أرقام هواتف.');
    var header = [];
    for (var h = first - 1; h >= 0; h--) if (rows[h].some(String)) { header = rows[h]; break; }
    var data = rows.slice(first).filter(function (r) { return phone(r[numberCol]); });
    var columns = [];
    for (var k = 0; k < width; k++) columns.push({ index: k, label: header[k] || '', sample: data[0][k] || '' });
    return { width: width, numberCol: numberCol, header: header, data: data, columns: columns, phone: phone, chosen: chosen };
  },

  /** أول عمود يحوي عنوانه إحدى الكلمات (بترتيبها) */
  columnBy_: function (header, width, words, skip) {
    var found = -1;
    words.some(function (word) {
      for (var a = 0; a < width; a++) if (a !== skip && String(header[a] || '').toLowerCase().indexOf(word) >= 0) { found = a; return true; }
      return false;
    });
    return found;
  },

  /** مجموع المبلغ لكل رقم، ويستبعد غير الصالح */
  sumByNumber_: function (pairs) {
    var sums = {}, order = [], invalid = 0;
    pairs.forEach(function (x) {
      if (x.amount === null) { invalid++; return; }
      if (!sums[x.number]) { sums[x.number] = { number: x.number, amount: 0, rows: 0 }; order.push(x.number); }
      sums[x.number].amount += x.amount;
      sums[x.number].rows++;
      if (x.arrears !== undefined) {
        sums[x.number].arrears = (sums[x.number].arrears || 0) + x.arrears;
        sums[x.number].received = (sums[x.number].received || 0) + x.received;
      }
    });
    var items = [];
    order.forEach(function (n) {
      var x = sums[n];
      if (x.amount < 0 || x.amount > LIN.MAX_AMOUNT * 1000) invalid += x.rows; else items.push(x);
    });
    return { items: items, invalid: invalid };
  },

  /**
   * فاتورة زين PDF: كل صف سطر من الصفحة وخلاياه من اليسار. سطر الخط رقم وأربعة مبالغ ترتيبها من اليسار:
   * الإجمالي، الجديدة، المدفوعة (بالسالب)، السابقة. المبلغ المأخوذ «الفاتورة الجديدة»، ومتأخرات الخط ما بقي من إجماليه بعدها.
   * ومن رأس الفاتورة: الشهر ورقم العقد ومبالغ الفترة.
   */
  zain_: function (rows) {
    var MONEY = /^-?(\d{1,3}(,\d{3})+|\d+)\.\d{3}$/;
    var found = [], pdf = { month: '', contractNo: '', periodTotal: null, linesTotal: 0, unbalanced: [], arrears: 0, credit: 0, received: 0 };
    rows.forEach(function (raw) {
      var cells = [];
      for (var i = 0; i < raw.length; i++) {
        var c = normalizeDigits(raw[i].normalize('NFKC')).trim();
        // علامة السالب قد تأتي خلية وحدها قبل رقمها
        if (c === '-' && i + 1 < raw.length) c = '-' + normalizeDigits(raw[++i].normalize('NFKC')).trim();
        cells.push(c);
      }
      var tokens = cells.join(' ').split(/\s+/);
      var amounts = tokens.filter(function (t) { return MONEY.test(t); }).map(Lines.amount_);
      var phones = tokens.filter(function (t) { return /^[4569]\d{7}$/.test(t); });
      if (amounts.length === 4 && phones.length === 1) {
        var total = amounts[0], fresh = amounts[1], paid = amounts[2], previous = amounts[3];
        if (previous + paid + fresh !== total) pdf.unbalanced.push(phones[0]);
        var rest = total - fresh;
        pdf.linesTotal += fresh;
        if (rest > 0) pdf.arrears += rest; else pdf.credit -= rest;
        pdf.received -= paid;
        found.push({ number: phones[0], amount: fresh, arrears: rest, received: -paid });
        return;
      }
      var text = cells.join(' ').replace(/[أإآ]/g, 'ا'); // i18n:line
      var pick = function (re) { return tokens.filter(function (t) { return re.test(t); })[0] || ''; };
      if (!pdf.contractNo && text.indexOf('رقم العقد') >= 0) pdf.contractNo = pick(/^\d{5,12}$/); // i18n:line
      if (!pdf.month && text.indexOf('فترة الفاتورة من') >= 0) { // i18n:line
        var d = pick(/^\d{4}\/\d{2}\/\d{2}$/);
        if (d) pdf.month = d.slice(0, 4) + '-' + d.slice(5, 7);
      }
      if (pdf.periodTotal === null && text.indexOf('المبالغ المستحقة') >= 0 && amounts.length) pdf.periodTotal = amounts[0]; // i18n:line
    });
    if (!found.length) throw appError('لم أجد في الملف جدول خطوط فاتورة زين.');
    var sum = Lines.sumByNumber_(found);
    return { numberCol: 0, amountCol: 1, columns: [], rows: found.length, invalid: sum.invalid, items: sum.items, pdf: pdf };
  },

  /** يعرف عمودي الرقم والمبلغ (أو يأخذ المختارين) ويجمع المبلغ لكل رقم */
  parseFile_: function (p) {
    var rows = Lines.cells_(p.rows);
    if (p.format === 'zain-pdf') return Lines.zain_(rows);
    var t = Lines.table_(rows, p.numberCol);
    if (!t) throw appError('لم أجد في الملف عمود أرقام هواتف.');
    var width = t.width, numberCol = t.numberCol, header = t.header, data = t.data, columns = t.columns, phone = t.phone;

    var amountCol = t.chosen(p.amountCol);
    if (amountCol < 0) amountCol = Lines.columnBy_(header, width, LIN.AMOUNT_HEADERS, numberCol);
    if (amountCol < 0) {
      // بلا عنوان معروف: أكثر الأعمدة أرقاماً عشرية، والأيمن عند التساوي
      var most = 0;
      for (var d = 0; d < width; d++) {
        if (d === numberCol) continue;
        var decimals = data.filter(function (r) { return /^-?\d+\.\d+$/.test(r[d] || ''); }).length;
        if (decimals && decimals >= most) { most = decimals; amountCol = d; }
      }
    }

    var sum = Lines.sumByNumber_(amountCol < 0 ? [] : data.map(function (r) { return { number: phone(r[numberCol]), amount: Lines.amount_(r[amountCol] || '') }; }));
    return { numberCol: numberCol, amountCol: amountCol, columns: columns, rows: data.length, invalid: sum.invalid, items: sum.items };
  },

  /** يطابق أرقام الملف بالخطوط ويبيّن ما سيحدث، دون حفظ */
  match_: function (month, parsed) {
    var maps = Lines.maps_();
    var byNumber = indexBy_(Lines.rows_('Lines'), 'number');
    var bills = {};
    Lines.rows_('Bills').forEach(function (b) { if (b.month === month) bills[b.lineId] = b; });
    var matched = [], unmatched = [], seen = {};
    parsed.items.forEach(function (it) {
      var line = byNumber[it.number];
      if (!line) { unmatched.push(it); return; }
      seen[line.id] = true;
      var moves = Lines.movesOf_(line.id), old = bills[line.id];
      var snap = old || Lines.snapshot_(line, month, moves);
      matched.push({
        lineId: line.id, number: it.number, amount: it.amount, rows: it.rows, holderName: Lines.holderName_(snap, maps), payerName: Lines.payerName_(snap, maps),
        existing: old ? old.amount : null, locked: !!old && Lines.locked_(old), cancelled: line.status === 'cancelled',
        arrears: it.arrears, received: it.received,
        moved: moves.some(function (m, i) { return i > 0 && m.fromDate.slice(0, 7) === month; })
      });
    });
    var missing = Lines.rows_('Lines').filter(function (l) { return l.status === 'active' && !seen[l.id] && !bills[l.id]; })
      .map(function (l) { return { lineId: l.id, number: l.number, holderName: Lines.holderName_(l, maps) }; });
    return { matched: matched, unmatched: unmatched, missing: missing };
  },

  /** الشهر المختار، وإلا شهر فاتورة PDF */
  importMonth_: function (p, parsed) {
    var v = String(p.month || (parsed.pdf && parsed.pdf.month) || '');
    if (parsed.pdf && !v) throw appError('لم أعرف شهر الفاتورة من الملف. اختره.');
    return Lines.pastMonth_(v);
  },

  importPreview: function (ctx, p) {
    p = p || {};
    var parsed = Lines.parseFile_(p);
    var month = Lines.importMonth_(p, parsed);
    var m = Lines.match_(month, parsed);
    var out = {
      month: month, numberCol: parsed.numberCol, amountCol: parsed.amountCol, columns: parsed.columns, rows: parsed.rows, invalid: parsed.invalid,
      matched: m.matched, unmatched: m.unmatched, missing: m.missing,
      total: parsed.items.reduce(function (n, x) { return n + x.amount; }, 0)
    };
    if (parsed.pdf) {
      var ours = Lines.settings_().contractNo.replace(/\D/g, '');
      // ما سيُعلَّم مسدداً من الفواتير السابقة عند الحفظ
      var extra = {};
      m.matched.forEach(function (it) { extra[it.lineId] = { lineId: it.lineId, month: month, arrears: it.arrears, received: it.received, byId: ctx.user.id }; });
      var plan = Lines.settlePlan_(Object.keys(extra), extra);
      out.pdf = Object.assign({
        contractMismatch: !!ours && !!parsed.pdf.contractNo && ours !== parsed.pdf.contractNo, settle: plan.paid, settleAmount: plan.paidAmount, unsettle: plan.unpaid
      }, parsed.pdf);
    }
    return out;
  },

  /** add: أرقام غير مسجلة تُضاف خطوطاً (بلا مستلم، على الشركة) وتُسجَّل فواتيرها */
  importCommit: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var parsed = Lines.parseFile_(p);
      var month = Lines.importMonth_(p, parsed);
      if (parsed.amountCol < 0) throw appError('اختر عمود المبلغ.');
      if (!parsed.items.length) throw appError('لا مبالغ صالحة في الملف.');
      var today = localDate_(), since = month + '-01';
      var add = {};
      (Array.isArray(p.add) ? p.add : []).forEach(function (n) { add[String(n)] = true; });
      var newLines = 0;
      Lines.match_(month, parsed).unmatched.forEach(function (it) {
        if (!add[it.number] || !/^\d{8}$/.test(it.number)) return;
        var base = { holderType: 'none', holderId: '', holderName: '', payer: 'company', partyId: '', payMethod: '' };
        var saved = Db.insert('lines', 'Lines', Object.assign({
          number: it.number, kind: 'mobile', plan: '', monthlyFee: 0, simNo: '', status: 'active', holderSince: since < today ? since : today,
          startDate: '', commitmentEnd: '', notes: '', createdBy: ctx.user.id, createdAt: nowIso(), updatedAt: nowIso()
        }, base));
        Db.insert('lines', 'Moves', Object.assign({ lineId: saved.id, fromDate: saved.holderSince, toDate: '', note: 'من استيراد الفاتورة', byId: ctx.user.id, createdAt: nowIso() }, base));
        newLines++;
      });

      var m = Lines.match_(month, parsed);
      var importId = newId(), fresh = [], changes = {}, kept = [], total = 0;
      var current = {};
      Lines.rows_('Bills').forEach(function (b) { if (b.month === month) current[b.lineId] = b; });
      var lines = indexBy_(Lines.rows_('Lines'));
      m.matched.forEach(function (it) {
        var old = current[it.lineId];
        if (old && Lines.locked_(old)) { if (old.amount !== it.amount) kept.push(it.number); return; }
        total += it.amount;
        if (old) { if (old.amount !== it.amount) changes[old.id] = it.amount; return; }
        fresh.push(Object.assign(Lines.snapshot_(lines[it.lineId], month, Lines.movesOf_(it.lineId)), {
          lineId: it.lineId, month: month, amount: it.amount, note: '', importId: importId, createdBy: ctx.user.id, createdAt: nowIso(), updatedAt: nowIso()
        }));
      });
      Db.insertMany('lines', 'Bills', fresh);
      var updated = Object.keys(changes).length;
      if (updated) {
        Db.updateWhere('lines', 'Bills', function (b) {
          return changes[b.id] === undefined ? null : { amount: changes[b.id], month: month, importId: importId, updatedAt: nowIso() };
        });
      }
      if (parsed.pdf) {
        Lines.saveStatements_(ctx, m.matched.map(function (it) { return { lineId: it.lineId, month: month, arrears: it.arrears, received: it.received }; }), 'pdf', importId);
      }
      var plan = Lines.settle_(ctx, m.matched.map(function (it) { return it.lineId; }), true);
      var out = {
        month: month, added: fresh.length, updated: updated, kept: kept, newLines: newLines, total: total, settled: plan.paid,
        unmatched: m.unmatched.map(function (x) { return x.number; })
      };
      Db.insert('lines', 'Imports', {
        id: importId, month: month, fileName: optionalText(p.fileName, 120), rows: parsed.rows, added: out.added, updated: updated, kept: kept.length,
        total: total, unmatched: out.unmatched, byId: ctx.user.id, at: nowIso()
      });
      Audit.log(ctx.user, 'lines', 'bills.import', 'Import', importId, {
        label: month, file: optionalText(p.fileName, 120), amount: total, note: 'جديدة: ' + out.added + '، محدّثة: ' + updated + '، خطوط مضافة: ' + newLines + '، عُلّمت مسددة: ' + plan.paid
      });
      return out;
    });
  },

  // ───────── استيراد ملف الخطوط (الأرقام والمستلمون) ─────────
  // i18n:off — كلمات تُطابق محتوى ملف الخطوط، لا تُعرض
  /** اسم موحّد للمقارنة: بلا تشكيل ولا همزات، و«عبد العزيز» = «عبدالعزيز» */
  personKey_: function (s) {
    return String(s || '').normalize('NFKC').replace(/[ً-ٰٟـ]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase().replace(/\s+/g, ' ').trim()
      .replace(/(^| )عبد /g, '$1عبد').trim();
  },

  /** ومثله بلا اللقب، لمطابقة اسم في ملف الخطوط بموظف */
  nameKey_: function (s) {
    return Lines.personKey_(s).replace(/^(د|م|ا|دكتور|الدكتور|مهندس|المهندس|استاذ|الاستاذ|الشيخ)([.\/]\s*| )/, '').trim();
  },

  /**
   * لكل اسم في الملف: { holder: المقترح، similar: موظفون يشبهونه إن لم يُقترح أحدهم }.
   * الموظف المطابق تماماً، وإلا مستلم مسجل بالاسم نفسه، وإلا الموظف الوحيد الذي يشبهه، وإلا مستلم جديد من خارج الموظفين.
   */
  suggestHolders_: function (names) {
    var emps = Staff.current_().map(function (e) { return { id: e.id, name: e.fullName, words: Lines.nameKey_(e.fullName).split(' ') }; });
    var hits = {}, similar = {}, known = {};
    names.forEach(function (name) {
      var words = Lines.nameKey_(name).split(' ');
      var exact = emps.filter(function (e) { return e.words.join(' ') === words.join(' '); });
      // أول الاسم أوله، وباقي كلماته فيه بالترتيب
      var partial = exact.length ? exact : emps.filter(function (e) {
        var at = 0;
        return e.words[0] === words[0] && words.every(function (w) { var i = e.words.indexOf(w, at); at = i + 1; return i >= 0; });
      });
      similar[name] = partial;
      var person = Lines.personNamed_(name);
      if (person && !exact.length) { known[name] = person; return; }
      if (partial.length === 1) hits[name] = { emp: partial[0], size: words.length };
    });
    var out = {};
    names.forEach(function (name) {
      var h = hits[name];
      // إن طابق اسمان في الملف موظفاً واحداً فالأطول أولى به
      var taken = h && names.some(function (n) { return hits[n] && hits[n].emp.id === h.emp.id && hits[n].size > h.size; });
      if (h && !taken) { out[name] = { holder: { holderType: 'employee', holderId: h.emp.id, holderName: h.emp.name }, similar: [] }; return; }
      var p = known[name];
      out[name] = {
        holder: { holderType: 'person', holderId: p ? p.id : '', holderName: p ? p.name : name.slice(0, 60) },
        similar: p ? [] : similar[name].map(function (e) { return e.name; })
      };
    });
    return out;
  },

  suggestPay_: function (value) {
    var k = Lines.nameKey_(value);
    if (!k || /^(kmk|كي ?ام ?كي|الشركه|شركه kmk|company)$/.test(k)) return { payer: 'company', partyName: '', payMethod: '' };
    if (/^(شخصي|الشخص|صاحب الخط|personal)$/.test(k)) return { payer: 'holder', partyName: '', payMethod: 'recover' };
    if (/^(من )?(ال)?مخصص(ات)?$/.test(k)) return { payer: 'holder', partyName: '', payMethod: 'allowance' };
    return { payer: 'party', partyName: value.slice(0, 80), payMethod: 'recover' };
  },

  REGISTER_HEADERS: {
    holder: ['المستلم', 'صاحب الخط', 'الموظف', 'holder', 'assigned'],
    usage: ['الجهة', 'القسم', 'department'],
    pay: ['طريقة الدفع', 'الدفع', 'payment'],
    fee: ['package', 'الباقة', 'الاشتراك'],
    sim: ['sim', 'الشريحة']
  },

  // i18n:on

  /** { sheets, sheet, cols, columns, items, duplicates } من أوراق الملف. cols[مفتاح] = رقم العمود، -1 = لا يوجد، وغيابه = يُقترح */
  register_: function (p) {
    var sheets = (Array.isArray(p.sheets) ? p.sheets : []).slice(0, 20).map(function (s, i) {
      return { name: String((s && s.name) || (i + 1)), rows: s && Array.isArray(s.rows) && s.rows.length ? Lines.cells_(s.rows) : [] };
    });
    var wanted = p.cols || {};
    var read = sheets.map(function (s) {
      var t = s.rows.length ? Lines.table_(s.rows, s.name === p.sheet ? wanted.number : '') : null;
      return { name: s.name, t: t };
    }).filter(function (x) { return x.t; });
    if (!read.length) throw appError('لم أجد في الملف عمود أرقام هواتف.');
    var score = function (x) {
      return (Lines.columnBy_(x.t.header, x.t.width, Lines.REGISTER_HEADERS.pay, x.t.numberCol) >= 0 ? 100000 : 0) + x.t.data.length;
    };
    var chosen = read.filter(function (x) { return x.name === p.sheet; })[0] || read.slice().sort(function (a, b) { return score(b) - score(a); })[0];
    var t = chosen.t;
    // أعمدة المستخدم تخص الورقة التي اختارها فقط
    var mine = chosen.name === p.sheet ? wanted : {};
    var cols = { number: t.numberCol };
    Object.keys(Lines.REGISTER_HEADERS).forEach(function (k) {
      cols[k] = mine[k] === undefined || mine[k] === null ? Lines.columnBy_(t.header, t.width, Lines.REGISTER_HEADERS[k], t.numberCol) : t.chosen(mine[k]);
    });

    var items = [], seen = {}, duplicates = [];
    t.data.forEach(function (r) {
      var number = t.phone(r[t.numberCol]);
      if (seen[number]) { if (duplicates.indexOf(number) < 0) duplicates.push(number); return; }
      seen[number] = true;
      var at = function (k) { return cols[k] < 0 ? '' : String(r[cols[k]] || '').replace(/\s+/g, ' ').trim(); };
      var fee = at('fee') ? Lines.amount_(at('fee')) : 0;
      var simText = at('sim'), sim = normalizeDigits(simText).replace(/[\s-]/g, '');
      var isSim = /^\d{10,22}$/.test(sim);
      var notes = [at('usage') ? 'الجهة: ' + at('usage') : '', simText && !isSim ? simText : '', fee === null ? at('fee') : ''].filter(String).join(' · '); // i18n:line
      items.push({
        number: number, holderKey: at('holder').slice(0, 60), payKey: at('pay').slice(0, 80), usage: at('usage'),
        fee: fee > 0 && fee <= LIN.MAX_AMOUNT * 1000 ? fee : 0, simNo: isSim ? sim : '', notes: notes.slice(0, 500)
      });
    });

    // ما سيحدث لكل رقم: جديد، أو يُسلَّم (لم يُسلَّم لأحد من قبل وله مستلم في الملف)، أو يبقى كما هو
    var byNumber = indexBy_(Lines.rows_('Lines'), 'number'), moves = Lines.rows_('Moves'), maps = Lines.maps_();
    items.forEach(function (it) {
      var line = byNumber[it.number];
      it.lineId = line ? line.id : '';
      it.currentHolder = line ? Lines.holderName_(line, maps) : '';
      if (!line) { it.state = 'new'; return; }
      if (line.status === 'cancelled') { it.state = 'cancelled'; return; }
      var own = moves.filter(function (m) { return m.lineId === line.id; });
      it.state = it.holderKey && Lines.unrecorded_(line, own) ? 'assign' : 'keep';
    });

    return {
      sheets: read.map(function (x) { return { name: x.name, count: x.t.data.length }; }),
      sheet: chosen.name, cols: cols, columns: t.columns, items: items, duplicates: duplicates
    };
  },

  /** القيم المختلفة في عمود بين ما سيُسلَّم، مع عددها */
  distinct_: function (items, key) {
    var count = {}, order = [];
    items.forEach(function (it) {
      if (it.state !== 'new' && it.state !== 'assign') return;
      var v = it[key];
      if (!count.hasOwnProperty(v)) { count[v] = 0; order.push(v); }
      count[v]++;
    });
    return order.map(function (v) { return { key: v, count: count[v] }; }).sort(function (a, b) { return b.count - a.count; });
  },

  /** تاريخ التسليم: المختار، وإلا أول الشهر السابق */
  handoverDate_: function (v) {
    var date = optionalDate_(v, 'تاريخ التسليم');
    if (!date) {
      var m = localMonth_().split('-').map(Number);
      date = new Date(Date.UTC(m[0], m[1] - 2, 1)).toISOString().slice(0, 10);
    }
    if (date > localDate_()) throw appError('تاريخ التسليم لا يكون في المستقبل.');
    return date;
  },

  registerPreview: function (ctx, p) {
    p = p || {};
    var r = Lines.register_(p);
    var holders = Lines.distinct_(r.items, 'holderKey').filter(function (h) { return h.key; });
    var suggested = Lines.suggestHolders_(holders.map(function (h) { return h.key; }));
    var parties = indexBy_(Lines.rows_('Parties'), 'name');
    return Object.assign(r, {
      date: Lines.handoverDate_(p.date),
      holders: holders.map(function (h) { return Object.assign(h, { suggest: suggested[h.key].holder, similar: suggested[h.key].similar }); }),
      payments: Lines.distinct_(r.items, 'payKey').map(function (v) {
        var s = Lines.suggestPay_(v.key);
        return Object.assign(v, { suggest: s, known: s.payer === 'party' && !!parties[s.partyName] });
      })
    });
  },

  /** holders[اسم] = { holderType, holderId, holderName } (مستلم جديد: person بلا holderId) · payments[قيمة] = { payer, partyName, payMethod } */
  registerCommit: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var r = Lines.register_(p);
      var date = Lines.handoverDate_(p.date);
      var work = r.items.filter(function (it) { return it.state === 'new' || it.state === 'assign'; });
      var out = { added: 0, assigned: 0, bills: 0, people: [], parties: [], kept: r.items.filter(function (it) { return it.state === 'keep' || it.state === 'cancelled'; }).map(function (it) { return it.number; }) };
      if (!work.length) return out;

      // يُتحقق من كل الاختيارات قبل أي كتابة
      var pick = function (dict, key) { return dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : null; };
      var names = Lines.distinct_(work, 'holderKey').map(function (h) { return h.key; }).filter(String);
      var suggested = Lines.suggestHolders_(names);
      var holders = { '': { holderType: 'none', holderId: '', holderName: '' } };
      names.forEach(function (n) { holders[n] = Lines.holderInput_(pick(p.holders, n) || suggested[n].holder); });
      var parties = indexBy_(Lines.rows_('Parties'), 'name');
      var usable = function (name) {
        var n = requireText(name, 'اسم الجهة', 80);
        if (parties[n] && !parties[n].active) throw appError('الجهة «' + n + '» موقوفة.');
        return n;
      };
      // ترتيب كل خط: { payer, partyName, payMethod }. «صاحب الخط» لقسم أو استخدام باسم حر يصير جهة باسمه
      var plans = work.map(function (it) {
        var holder = holders[it.holderKey];
        var c = pick(p.payments, it.payKey) || Lines.suggestPay_(it.payKey);
        var payer = Lines.enum_(c.payer, LIN.PAYER, 'من يدفع', 'company');
        if (payer === 'holder' && holder.holderType === 'none') payer = 'company';
        if (payer === 'company') return { it: it, holder: holder, payer: payer, partyName: '', payMethod: '' };
        var payMethod = Lines.enum_(c.payMethod, LIN.PAY_METHOD, 'طريقة الدفع');
        if (payMethod === 'allowance' && payer !== 'holder') throw appError('الخصم من المخصص لفاتورة يتحملها صاحب الخط.');
        var partyName = '';
        if (payer === 'party') partyName = usable(c.partyName || it.payKey);
        else if (holder.holderType !== 'employee' && holder.holderType !== 'person') {
          payer = 'party'; partyName = usable(holder.holderName);
          if (payMethod === 'allowance') payMethod = 'recover';
        }
        return { it: it, holder: holder, payer: payer, partyName: partyName, payMethod: payMethod };
      });

      names.forEach(function (n) { Lines.ensurePerson_(ctx, holders[n], out.people); });
      var partyId = function (name) {
        if (!parties[name]) {
          parties[name] = Db.insert('lines', 'Parties', { name: name, phone: '', notes: '', active: true, createdAt: nowIso(), updatedAt: nowIso() });
          out.parties.push(name);
          Audit.log(ctx.user, 'lines', 'party.save', 'Party', parties[name].id, { name: name });
        }
        return parties[name].id;
      };

      var lines = indexBy_(Lines.rows_('Lines')), fresh = [], assigned = {};
      var moveRows = Lines.rows_('Moves'), changedMoves = {}, changedLines = {};
      plans.forEach(function (x) {
        var it = x.it, pay = { payer: x.payer, partyId: x.payer === 'party' ? partyId(x.partyName) : '', payMethod: x.payMethod };
        if (it.state === 'new') {
          fresh.push(Object.assign({
            id: newId(), number: it.number, kind: 'mobile', plan: '', monthlyFee: it.fee, simNo: it.simNo, status: 'active', holderSince: date,
            startDate: '', commitmentEnd: '', notes: it.notes, createdBy: ctx.user.id, createdAt: nowIso(), updatedAt: nowIso()
          }, x.holder, pay));
          return;
        }
        var line = lines[it.lineId];
        // اختير «بلا مستلم» على الشركة: لا شيء يتغير
        if (x.holder.holderType === 'none' && pay.payer === 'company') { out.kept.push(it.number); return; }
        // متحمل حدّده المسؤول من قبل لخط بلا مستلم يبقى
        if (line.payer !== 'company') pay = { payer: line.payer, partyId: line.partyId, payMethod: line.payMethod };
        var move = moveRows.filter(function (m) { return m.lineId === line.id; })[0];
        changedMoves[move.id] = Object.assign({ fromDate: date, note: LIN.REGISTER_NOTE, byId: ctx.user.id }, x.holder, pay);
        changedLines[line.id] = Object.assign({
          holderSince: date, monthlyFee: line.monthlyFee || it.fee, simNo: line.simNo || it.simNo, notes: line.notes || it.notes, updatedAt: nowIso()
        }, x.holder, pay);
        assigned[line.id] = Object.assign({}, x.holder, pay);
      });

      Db.insertMany('lines', 'Lines', fresh);
      Db.insertMany('lines', 'Moves', fresh.map(function (l) {
        return {
          lineId: l.id, holderType: l.holderType, holderId: l.holderId, holderName: l.holderName, fromDate: date, toDate: '',
          payer: l.payer, partyId: l.partyId, payMethod: l.payMethod, note: LIN.REGISTER_NOTE, byId: ctx.user.id, createdAt: nowIso()
        };
      }));
      out.added = fresh.length;
      out.assigned = Object.keys(changedLines).length;
      if (out.assigned) {
        Db.updateWhere('lines', 'Lines', function (l) { return changedLines[l.id] || null; });
        Db.updateWhere('lines', 'Moves', function (m) { return changedMoves[m.id] || null; });
        // فواتير سُجلت لهذه الخطوط قبل معرفة أصحابها
        out.bills = Lines.claimBills_(assigned, date.slice(0, 7));
      }
      Audit.log(ctx.user, 'lines', 'register.import', 'Import', newId(), {
        label: optionalText(p.fileName, 120) || r.sheet, file: optionalText(p.fileName, 120),
        note: 'خطوط جديدة: ' + out.added + '، سُلّمت: ' + out.assigned + '، بقيت كما هي: ' + out.kept.length + '، فواتير نُسبت: ' + out.bills +
          '، مستلمون جدد: ' + out.people.length
      });
      return out;
    });
  },

  // ───────── التراجع عن استيراد ملف الخطوط ─────────
  /**
   * drop: خطوط أضافها ملف الخطوط وبقيت كما تركها (سطر واحد من الملف، بلا فواتير ولا متأخرات، ولم تُعدَّل). keep: ما عداها،
   * ومنه خط كان مسجلاً قبل الملف وأخذ منه مستلمه. people وparties: من أنشأهم الملف ولا يبقى لهم أثر بعد الحذف.
   */
  undoPlan_: function () {
    var moves = {}, billed = {}, gone = {}, drop = [], keep = [];
    Lines.rows_('Moves').forEach(function (m) { (moves[m.lineId] = moves[m.lineId] || []).push(m); });
    Lines.rows_('Bills').forEach(function (b) { billed[b.lineId] = true; });
    Lines.rows_('Statements').forEach(function (x) { billed[x.lineId] = true; });
    Lines.rows_('Lines').forEach(function (l) {
      var own = moves[l.id] || [];
      // ما يضيفه الملف يتطابق وقت إنشائه وتعديله، وكل تعديل بعده يفرّق بينهما
      var untouched = !billed[l.id] && own.length === 1 && own[0].note === LIN.REGISTER_NOTE &&
        Date.parse(l.updatedAt) - Date.parse(l.createdAt) < 1000;
      if (untouched) { gone[l.id] = true; drop.push(l); } else keep.push(l);
    });
    var left = keep.concat(
      Lines.rows_('Moves').filter(function (m) { return !gone[m.lineId]; }),
      Lines.rows_('Bills').filter(function (b) { return !gone[b.lineId]; })
    );
    var orphans = function (table, idOf) {
      var since = {}, used = {};
      drop.forEach(function (l) { var id = idOf(l); if (id) since[id] = Math.min(since[id] || Infinity, Date.parse(l.createdAt)); });
      left.forEach(function (r) { used[idOf(r)] = true; });
      // ما سُجّل قبل الاستيراد بيد المسؤول يبقى ولو لم يعد مستخدماً
      return Lines.rows_(table).filter(function (x) { return since[x.id] && !used[x.id] && Date.parse(x.createdAt) >= since[x.id] - LIN.IMPORT_SPAN_MS; });
    };
    return {
      drop: drop, keep: keep,
      people: orphans('People', function (r) { return r.holderType === 'person' ? r.holderId : ''; }),
      parties: orphans('Parties', function (r) { return r.partyId; })
    };
  },

  undoView_: function (plan) {
    var maps = Lines.maps_();
    var byNumber = function (a, b) { return a.number.localeCompare(b.number); };
    var name = function (x) { return x.name; };
    return {
      lines: plan.drop.map(function (l) { return { number: l.number, holderName: Lines.holderName_(l, maps) }; }).sort(byNumber),
      kept: plan.keep.map(function (l) { return { number: l.number, holderName: Lines.holderName_(l, maps) }; }).sort(byNumber),
      people: plan.people.map(name), parties: plan.parties.map(name)
    };
  },

  registerUndoPreview: function () { return Lines.undoView_(Lines.undoPlan_()); },

  /** expect: عدد الخطوط التي رآها المسؤول في المعاينة */
  registerUndo: function (ctx, p) {
    return withLock(function () {
      var plan = Lines.undoPlan_();
      if (!plan.drop.length) throw appError('لا خطوط من ملف الخطوط يمكن حذفها.');
      if (Number(p && p.expect) !== plan.drop.length) throw appError('تغيّرت الخطوط منذ المعاينة. افتح التراجع من جديد.');
      var out = Lines.undoView_(plan);
      var idSet = function (list) { var s = {}; list.forEach(function (x) { s[x.id] = true; }); return s; };
      var lines = idSet(plan.drop), people = idSet(plan.people), parties = idSet(plan.parties);
      Db.removeWhere('lines', 'Moves', function (m) { return lines[m.lineId]; });
      Db.removeWhere('lines', 'Lines', function (l) { return lines[l.id]; });
      Db.removeWhere('lines', 'People', function (x) { return people[x.id]; });
      Db.removeWhere('lines', 'Parties', function (x) { return parties[x.id]; });
      Audit.log(ctx.user, 'lines', 'register.undo', 'Import', newId(), {
        note: 'خطوط محذوفة: ' + out.lines.length + '، بقيت: ' + out.kept.length + '، مستلمون: ' + out.people.length + '، جهات: ' + out.parties.length,
        // تُحفظ نصوصاً مختصرة: خلية السجل محدودة الطول
        numbers: out.lines.map(function (l) { return l.number; }).join(' '), people: out.people.join('، '), parties: out.parties.join('، ')
      });
      return out;
    });
  },

  // ───────── المستلمون والجهات والإعدادات ─────────
  partySave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var cur = p.id ? Db.getOrThrow('lines', 'Parties', p.id, 'الجهة') : null;
      var name = requireText(p.name, 'اسم الجهة', 80);
      if (Lines.rows_('Parties').some(function (x) { return x.name === name && x.id !== (cur && cur.id); })) throw appError('الجهة «' + name + '» مسجلة من قبل.');
      var rec = {
        name: name, phone: optionalText(normalizeDigits(p.phone), 30), notes: optionalText(p.notes, 300),
        active: p.active === undefined ? true : bool_(p.active), updatedAt: nowIso()
      };
      var id = cur ? cur.id : Db.insert('lines', 'Parties', Object.assign({ createdAt: nowIso() }, rec)).id;
      if (cur) Db.update('lines', 'Parties', id, rec);
      Audit.log(ctx.user, 'lines', 'party.save', 'Party', id, { name: name });
      return { id: id };
    });
  },

  partyRemove: function (ctx, p) {
    return withLock(function () {
      var party = Db.getOrThrow('lines', 'Parties', p && p.id, 'الجهة');
      var used = ['Lines', 'Moves', 'Bills'].some(function (t) { return Lines.rows_(t).some(function (r) { return r.partyId === party.id; }); });
      if (used) throw appError('الجهة مستخدمة في خطوط أو فواتير. أوقفها بدل حذفها.');
      Db.remove('lines', 'Parties', party.id);
      Audit.log(ctx.user, 'lines', 'party.delete', 'Party', party.id, { name: party.name });
      return true;
    });
  },

  personSave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var cur = p.id ? Db.getOrThrow('lines', 'People', p.id, 'مستلم الخط') : null;
      var name = requireText(p.name, 'اسم مستلم الخط', 60);
      var same = Lines.personNamed_(name);
      if (same && same.id !== (cur && cur.id)) throw appError('المستلم «' + same.name + '» مسجل من قبل.');
      var rec = { name: name, phone: optionalText(normalizeDigits(p.phone), 30), notes: optionalText(p.notes, 300), updatedAt: nowIso() };
      var id = cur ? cur.id : Db.insert('lines', 'People', Object.assign({ createdAt: nowIso() }, rec)).id;
      if (cur) Db.update('lines', 'People', id, rec);
      Audit.log(ctx.user, 'lines', 'person.save', 'Person', id, { name: name });
      return { id: id };
    });
  },

  personRemove: function (ctx, p) {
    return withLock(function () {
      var person = Db.getOrThrow('lines', 'People', p && p.id, 'مستلم الخط');
      var used = ['Lines', 'Moves', 'Bills'].some(function (t) {
        return Lines.rows_(t).some(function (r) { return r.holderType === 'person' && r.holderId === person.id; });
      });
      if (used) throw appError('المستلم مسجل على خطوط أو فواتير فلا يُحذف.');
      Db.remove('lines', 'People', person.id);
      Audit.log(ctx.user, 'lines', 'person.delete', 'Person', person.id, { name: person.name });
      return true;
    });
  },

  settingsSave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var value = { contractNo: optionalText(normalizeDigits(p.contractNo), 60), accountNo: optionalText(normalizeDigits(p.accountNo), 60) };
      var cur = Db.all('lines', 'Config').filter(function (x) { return x.key === 'contract'; })[0];
      if (cur) Db.update('lines', 'Config', cur.id, { value: value, updatedBy: ctx.user.id, updatedAt: nowIso() });
      else Db.insert('lines', 'Config', { key: 'contract', value: value, updatedBy: ctx.user.id, updatedAt: nowIso() });
      Audit.log(ctx.user, 'lines', 'lines.settings', 'Config', 'contract', value);
      return value;
    });
  },

  // ───────── الربط بباقي النظام ─────────
  /** يمنع إنهاء خدمة موظف معه خط أو عليه فواتير لم تُسدَّد أو تُحصَّل */
  offboardBlock_: function (empId) {
    var held = Lines.rows_('Lines').filter(function (l) { return l.holderType === 'employee' && l.holderId === empId; });
    var due = Lines.rows_('Bills').filter(function (b) {
      return b.payer === 'holder' && b.holderId === empId && !(Lines.recovers_(b) ? b.recoveredAt : b.paidAt);
    });
    var out = [];
    if (held.length) out.push('معه خط هاتف (' + held.map(function (l) { return l.number; }).join('، ') + '). انقله أولاً.');
    if (due.length) out.push('عليه فواتير خطوط لم تُسدد بقيمة ' + kwd_(due.reduce(function (n, b) { return n + b.amount; }, 0)) + '.');
    return out.join(' ');
  },

  notify_: function (ev) {
    if (ev.entity !== 'Line' || (ev.action !== 'line.create' && ev.action !== 'line.transfer')) return [];
    var d = ev.details || {}, out = [];
    var userOf = function (empId) { var e = empId && Staff.get_(empId); return e ? e.userId : ''; };
    if (d.toEmployee) out.push({ to: userOf(d.toEmployee), title: 'سُلّم إليك خط هاتف', detail: d.number, link: '/lines/me' });
    if (d.fromEmployee) out.push({ to: userOf(d.fromEmployee), title: 'نُقل خط هاتف كان معك', detail: d.number, link: '/lines/me' });
    return out;
  },

  routes_: function () {
    var any = { module: 'lines' }, view = { module: 'lines', roles: ['viewer', 'manager'] }, mgr = { module: 'lines', roles: ['manager'] };
    return {
      'lin.lookups': { perm: any, fn: Lines.lookups },
      'lin.mine': { perm: any, fn: Lines.mine },
      'lin.dashboard': { perm: view, fn: Lines.dashboard },
      'lin.lines': { perm: view, fn: Lines.lines },
      'lin.line': { perm: view, fn: Lines.line },
      'lin.bills': { perm: view, fn: Lines.bills },
      'lin.arrears': { perm: view, fn: Lines.arrears },
      'lin.statement.save': { perm: mgr, fn: Lines.statementSave },
      'lin.statement.remove': { perm: mgr, fn: Lines.statementRemove },
      'lin.line.save': { perm: mgr, fn: Lines.lineSave },
      'lin.line.transfer': { perm: mgr, fn: Lines.lineTransfer },
      'lin.line.remove': { perm: mgr, fn: Lines.lineRemove },
      'lin.bill.save': { perm: mgr, fn: Lines.billSave },
      'lin.bill.remove': { perm: mgr, fn: Lines.billRemove },
      'lin.bills.mark': { perm: mgr, fn: Lines.billsMark },
      'lin.month.clear': { perm: mgr, fn: Lines.monthClear },
      'lin.import.preview': { perm: mgr, fn: Lines.importPreview },
      'lin.import.commit': { perm: mgr, fn: Lines.importCommit },
      'lin.register.preview': { perm: mgr, fn: Lines.registerPreview },
      'lin.register.commit': { perm: mgr, fn: Lines.registerCommit },
      'lin.register.undo.preview': { perm: mgr, fn: Lines.registerUndoPreview },
      'lin.register.undo': { perm: mgr, fn: Lines.registerUndo },
      'lin.person.save': { perm: mgr, fn: Lines.personSave },
      'lin.person.remove': { perm: mgr, fn: Lines.personRemove },
      'lin.party.save': { perm: mgr, fn: Lines.partySave },
      'lin.party.remove': { perm: mgr, fn: Lines.partyRemove },
      'lin.settings.save': { perm: mgr, fn: Lines.settingsSave }
    };
  }
};
