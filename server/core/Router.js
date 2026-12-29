/**
 * نقطة الدخول الوحيدة للخادم.
 *
 * الطلب:   POST  body = {"action":"users.list","token":"…","payload":{…},"v":"0.1.0"}
 *          (Content-Type: text/plain لتجنب طلب CORS المسبق)
 * الرد:    {"ok":true,"data":…} | {"ok":false,"error":{"code":"…","message":"…"}}
 *
 * كل إجراء مسجّل هنا مع صلاحيته. لا دوال عامة خارج الموجّه.
 */
var Router = {
  /**
   * fn(ctx, payload) · public: بلا جلسة · perm: انظر Permissions.assert
   * allowMustChange: يُسمح به قبل تغيير كلمة المرور الإجباري
   */
  routes_: function () {
    return Object.assign({
      'system.status': { public: true, fn: System.status },
      'auth.setup': { public: true, fn: Auth.setup },
      'auth.login': { public: true, fn: Auth.login },
      'auth.resume': { public: true, fn: Auth.resume },
      'auth.me': { allowMustChange: true, fn: Auth.me },
      'auth.logout': { allowMustChange: true, fn: Auth.logout },
      'auth.changePassword': { allowMustChange: true, fn: Auth.changePassword },
      'auth.passkey.options': { public: true, fn: Passkeys.loginOptions },
      'auth.passkey.login': { public: true, fn: Passkeys.login },
      'auth.passkey.challenge': { fn: Passkeys.challenge },
      'auth.passkey.register': { fn: Passkeys.register },
      'auth.passkey.mine': { fn: Passkeys.mine },
      'auth.passkey.remove': { fn: Passkeys.remove },
      'home.summary': { fn: Home.summary },
      'home.dashboard': { fn: Home.dashboard },
      'inbox.list': { fn: Home.inbox },
      'inbox.get': { fn: Home.review },
      'inbox.decide': { fn: Home.decide },
      'notify.list': { fn: Notify.list },
      'notify.read': { fn: Notify.read },
      'notify.prefs': { fn: Notify.prefs },
      'settings.get': { fn: Settings.get },
      'settings.update': { perm: 'super', fn: Settings.update },
      'audit.list': { perm: 'super', fn: Audit.list },
      'system.selftest': { perm: 'super', fn: function () { return { webauthn: WebAuthn.selfTest_() }; } },
      'system.jobs': { perm: 'super', fn: Jobs.status },
      'system.backup': { perm: 'super', fn: Backup.now },
      'system.export.start': { perm: 'super', fn: Export.start },
      'system.export.summary': { perm: 'super', fn: Export.summary },
      'system.export.rows': { perm: 'super', fn: Export.rows },
      'system.export.file': { perm: 'super', fn: Export.file },
      'system.storage': { perm: 'super', fn: function () { return Files.storage_(); } },
      'system.migrate.legacyAttendance': { perm: 'super', fn: Migration.legacyAttendance },
      'system.migrate.legacyCustody': { perm: 'super', fn: Migration.legacyCustody },
      'system.migrate.legacyCrm': { perm: 'super', fn: MigrationCrm.run },
      'sign.mine': { fn: Signature.mine },
      'sign.save': { fn: Signature.save },
      'sign.verify': { fn: Signature.verify },
      'sign.list': { perm: 'super', fn: Signature.list },
      'sign.decide': { perm: 'super', fn: Signature.decide },
      'users.list': { perm: 'super', fn: Users.list },
      'users.create': { perm: 'super', fn: Users.create },
      'users.update': { perm: 'super', fn: Users.update },
      'users.resetPassword': { perm: 'super', fn: Users.resetPassword },
      'users.unlock': { perm: 'super', fn: Users.unlock },
      'users.setRoles': { perm: 'super', fn: Users.setRoles }
    }, ModuleRoutes_());
  },

  handle: function (req) {
    var started = Date.now();
    try {
      if (!req || typeof req.action !== 'string') throw appError('طلب غير صالح.', 'BAD_REQUEST');
      if (req.v && compareVersions_(req.v, APP.MIN_CLIENT) < 0) {
        throw appError('يوجد إصدار أحدث من البوابة. أعد تحميل الصفحة.', 'UPDATE_REQUIRED');
      }
      Freeze.assert_(req);
      var routes = Router.routes_();
      if (req.action === 'batch') {
        var calls = (req.payload && req.payload.calls) || [];
        if (calls.length > 10) throw appError('عدد كبير من الطلبات دفعة واحدة.', 'BAD_REQUEST');
        var ctx = null;
        var results = calls.map(function (c) {
          try {
            var route = routes[c.action];
            if (!route) throw appError('إجراء غير معروف.', 'UNKNOWN_ACTION');
            if (!route.public && !ctx) ctx = Router.context_(req.token, route);
            return { ok: true, data: Router.run_(route, route.public ? null : ctx, c.action, c.payload || {}) };
          } catch (e) { return Router.errorOf_(e, c.action); }
        });
        Notify.flush_();
        return { ok: true, data: results, ms: Date.now() - started };
      }
      var route = routes[req.action];
      if (!route) throw appError('إجراء غير معروف.', 'UNKNOWN_ACTION');
      var context = route.public ? { user: null, roles: {}, token: '' } : Router.context_(req.token, route);
      var data = Router.run_(route, context, req.action, req.payload || {});
      Notify.flush_();
      return { ok: true, data: data, ms: Date.now() - started };
    } catch (e) {
      Notify.discard_();
      return Router.errorOf_(e, req && req.action);
    }
  },

  context_: function (token, route) {
    var user = Auth.userFromToken_(token);
    if (!user) throw appError('انتهت الجلسة. سجّل الدخول من جديد.', 'SESSION_EXPIRED');
    if (user.mustChangePassword && !route.allowMustChange) {
      throw appError('غيّر كلمة المرور أولاً.', 'MUST_CHANGE_PASSWORD');
    }
    return { user: user, roles: Permissions.rolesOf(user.id), token: token };
  },

  run_: function (route, ctx, action, payload) {
    if (ctx && ctx.user) Permissions.assert(ctx, route.perm);
    return route.fn(ctx || { user: null, roles: {}, token: '' }, payload);
  },

  errorOf_: function (e, action) {
    if (e && e.isAppError) return { ok: false, error: { code: e.code, message: e.message } };
    console.error('[' + action + '] ' + (e && e.stack ? e.stack : e));
    return { ok: false, error: { code: 'INTERNAL', message: 'حدث خطأ غير متوقع. حاول مرة أخرى.' } };
  }
};

/** مسارات الوحدات. كل وحدة تعلن مساراتها في routes_() */
function ModuleRoutes_() {
  return Object.assign({}, Hr.routes_(), Attendance.routes_(), Custody.routes_(), Tasks.routes_(), Plans.routes_(), Crm.routes_(), Correspondence.routes_(), Platforms.routes_(), Subscribers.routes_(), Lines.routes_(), Workflow.routes_());
}

/** مخططات ملفات بيانات الوحدات (النواة في Db.js) */
function ModuleSchemas_() {
  return { hr: HR_SCHEMA, attendance: ATT_SCHEMA, custody: CUS_SCHEMA, tasks: TSK_SCHEMA, crm: CRM_SCHEMA, correspondence: COR_SCHEMA, platforms: PLT_SCHEMA, subscribers: SUB_SCHEMA, lines: LIN_SCHEMA, workflow: WF_SCHEMA };
}

/** الوحدات التي تقدّم بطاقات للرئيسية وعناصر لصندوق الموافقات. prefix: بادئة أنواع طلباتها */
function ModuleProviders_() {
  return [
    { key: 'attendance', prefix: 'att.', summary: Attendance.summary_, inbox: Attendance.inbox_, review: Attendance.review_, decide: Attendance.decide_, notify: Attendance.notify_, approvalActions: Attendance.approvalActions_, approvers: Attendance.approvers_ },
    { key: 'hr', prefix: 'hr.', summary: Hr.summary_, inbox: Hr.inbox_, review: Hr.review_, mayDecide: Hr.mayDecide_, decide: Hr.decide_, notify: Hr.notify_, approvalActions: Hr.approvalActions_, approvers: Hr.approvers_ },
    { key: 'custody', prefix: 'cus.', summary: Custody.summary_, inbox: Custody.inbox_, review: Custody.review_, decide: Custody.decide_, offboard: Custody.offboardBlock_, notify: Custody.notify_, approvalActions: Custody.approvalActions_, approvers: Custody.approvers_ },
    { key: 'tasks', prefix: 'tsk.', summary: Tasks.summary_, inbox: Tasks.inbox_, review: Tasks.review_, decide: Tasks.decide_, notify: Tasks.notify_, approvalActions: Tasks.approvalActions_, approvers: Tasks.approvers_ },
    { key: 'crm', prefix: 'crm.', summary: Crm.summary_, notify: Crm.notify_ },
    { key: 'correspondence', prefix: 'cor.', summary: Correspondence.summary_, notify: Correspondence.notify_ },
    { key: 'lines', prefix: 'lin.', offboard: Lines.offboardBlock_, notify: Lines.notify_ },
    // السلسلة الإجرائية: مراحلها في صندوق كل مسؤول ولو لم يكن له دور في الوحدة المضيفة
    { key: 'workflow', prefix: 'wf.', always: true, inbox: Workflow.inbox_, review: Workflow.review_, decide: Workflow.decide_, notify: Workflow.notify_, approvers: Workflow.approvers_ },
    // يستقبل بيانات التواصل من استيراد المنصات في الذاكرة (المنصات لا تحفظها)
    { key: 'subscribers', prefix: 'sub.', platformContacts: Subscribers.onPlatformImport_ }
  ];
}

/**
 * مضيفو السلسلة الإجرائية بمفتاح نوع الطلب (docs/09). system: يُربط بالسلاسل العامة من «النظام ← السلاسل الإجرائية».
 * module: وحدة الطلب (للصلاحيات)، managerRoles: من يدير سلاسلها إن لم تكن عامة، builtinLabel: المسار المدمج.
 */
function WorkflowHosts_() {
  return {
    correspondence: { module: 'correspondence', label: 'المستندات', entity_: Correspondence.wfEntity_, review_: Correspondence.wfReview_, onEvent_: Correspondence.onWorkflow_, link_: Correspondence.wfLink_,
      conditionFields_: Correspondence.conditionFields_, simEntity_: Correspondence.simEntity_, sign_: Correspondence.wfSign_ },
    'hr.leave': Hr.wfLeave_(),
    'hr.overtime': Hr.wfOvertime_(),
    'att.correction': Attendance.wfCorrection_(), 'tsk.review': Tasks.wfReview_(),
    'cus.request': Custody.wfRequest_(), 'cus.voucher': Custody.wfVoucher_(), 'cus.close': Custody.wfClose_()
  };
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e && e.postData ? e.postData.contents : '{}'); } catch (err) { req = null; }
  return ContentService.createTextOutput(JSON.stringify(Router.handle(req))).setMimeType(ContentService.MimeType.JSON);
}

/** فحص سريع أن الخادم يعمل: يفتح الرابط في المتصفح فيظهر الإصدار. */
function doGet() {
  var body = { ok: true, app: APP.NAME, version: APP.VERSION };
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

/** شغّلها من المحرر مرة واحدة للموافقة على الصلاحيات وإنشاء ملف البيانات. */
function setup() {
  Custody.seed_();
  var urls = ['core', 'hr', 'attendance', 'custody', 'tasks', 'crm', 'correspondence', 'platforms', 'subscribers', 'lines', 'workflow'].map(function (k) { return k + ': ' + Db.spreadsheet_(k).getUrl(); });
  Logger.log('KMK databases:\n' + urls.join('\n'));
  return urls.join('\n');
}
