/**
 * خطط العمل (docs/11): طبقة فوق المهام داخل وحدة المهام نفسها.
 *
 * - مهمة الخطة مهمة عادية تحمل planId و sectionId و performers (المنفّذون: أعضاء أو خارجيون).
 * - المسؤول (assigneeId) عضو في الخطة؛ المنفّذ الخارجي اسم في PlanPeople بلا حساب.
 * - يرى الخطة ومهامها أعضاؤها ومديرها ومدير المهام. ينشئها مدير المهام، ويديرها مديرها.
 * - اعتماد الإنجاز خيار لكل خطة، مغلق افتراضياً.
 * - المتابعة الأسبوعية (PlanSlots): أسابيع من الأحد إلى السبت بين تاريخي الخطة.
 */
var PLN = {
  SLOT: { planned: 'مخطط', doing: 'جارٍ', done: 'تم' },
  MAX_SECTIONS: 50,
  MAX_PEOPLE: 100,
  MAX_MEMBERS: 60,
  MAX_PERFORMERS: 15,
  MAX_WEEKS: 53
};

var Plans = {
  // ───────── أساسيات وصلاحيات ─────────
  rows_: function (t) { return Db.view('tasks', t); },
  find_: function (id) { return id ? Db.get('tasks', 'Plans', id) : null; },
  of_: function (t) { return t && t.planId ? Plans.find_(t.planId) : null; },

  isLead_: function (ctx, plan) { return !!plan && (Tasks.isMgr_(ctx) || plan.managerId === ctx.user.id); },
  isMember_: function (ctx, plan) {
    return !!plan && (Plans.isLead_(ctx, plan) || (plan.memberIds || []).indexOf(ctx.user.id) >= 0);
  },
  /** مدير الخطة (أو مدير المهام) على مهمة فيها */
  leadsTask_: function (ctx, t) { return !!t.planId && Plans.isLead_(ctx, Plans.find_(t.planId)); },
  seesTask_: function (ctx, t) { return !!t.planId && Plans.isMember_(ctx, Plans.find_(t.planId)); },
  /** مهمة في خطة بلا «اعتماد الإنجاز»: ينجزها مسؤولها ويعيد فتحها مباشرة */
  noReview_: function (t) { var p = Plans.of_(t); return !!p && !p.review; },

  visible_: function (ctx, id) {
    var p = Plans.find_(id);
    if (!p || !Plans.isMember_(ctx, p)) throw appError('الخطة غير موجودة.', 'NOT_FOUND');
    return p;
  },
  led_: function (ctx, id) {
    var p = Plans.visible_(ctx, id);
    if (!Plans.isLead_(ctx, p)) throw appError('يعدّل الخطة مديرها أو مدير المهام.', 'FORBIDDEN');
    return p;
  },

  memberIds_: function (plan) {
    return [plan.managerId].concat(plan.memberIds || []).filter(function (id, i, a) { return id && a.indexOf(id) === i; });
  },

  // ───────── حقول مهمة الخطة (يستدعيها Tasks.save) ─────────
  assertAssignee_: function (plan, userId) {
    var u = Db.get('core', 'Users', userId);
    if (!u || !u.active) throw appError('المسؤول غير موجود أو حسابه معطّل.');
    if (Plans.memberIds_(plan).indexOf(userId) < 0) throw appError('المسؤول ليس من أعضاء الخطة.');
  },

  sectionId_: function (plan, id) {
    if (!id) return '';
    var s = Db.get('tasks', 'PlanSections', String(id));
    if (!s || s.planId !== plan.id) throw appError('المحور غير موجود في هذه الخطة.');
    return s.id;
  },

  performers_: function (plan, list) {
    var allowed = {};
    Plans.memberIds_(plan).forEach(function (id) { allowed[id] = true; });
    Plans.rows_('PlanPeople').forEach(function (x) { if (x.planId === plan.id) allowed[x.id] = true; });
    var out = (Array.isArray(list) ? list : []).map(String).filter(function (id, i, a) { return a.indexOf(id) === i; });
    if (out.some(function (id) { return !allowed[id]; })) throw appError('منفّذ ليس من فريق الخطة.');
    if (out.length > PLN.MAX_PERFORMERS) throw appError('المنفّذون ' + PLN.MAX_PERFORMERS + ' كحد أقصى.');
    return out;
  },

  // ───────── الأسابيع ─────────
  /** أسابيع الخطة: المفتاح تاريخ الأحد، و from/to مقصوصان على تاريخي الخطة */
  weeks_: function (plan) {
    if (!plan.startDate || !plan.endDate) return [];
    var day = new Date(plan.startDate + 'T12:00:00Z').getUTCDay();
    var out = [], start = addDays_(plan.startDate, -day);
    while (start <= plan.endDate && out.length < PLN.MAX_WEEKS) {
      var end = addDays_(start, 6);
      out.push({ key: start, from: start < plan.startDate ? plan.startDate : start, to: end > plan.endDate ? plan.endDate : end });
      start = addDays_(start, 7);
    }
    return out;
  },

  // ───────── القراءة ─────────
  /** مهام الخطة المحسوبة: بلا الملغاة */
  tasksOf_: function (planId) {
    return Tasks.rows_('Tasks').filter(function (t) { return t.planId === planId && t.status !== 'cancelled'; });
  },

  stats_: function (tasks, today) {
    var done = tasks.filter(function (t) { return t.status === 'done'; }).length;
    return {
      total: tasks.length, done: done,
      doing: tasks.filter(function (t) { return t.status === 'doing' || t.status === 'review'; }).length,
      overdue: tasks.filter(function (t) { return t.dueDate && t.dueDate < today && TSK.OPEN.indexOf(t.status) >= 0; }).length,
      progress: tasks.length ? Math.round(done * 100 / tasks.length) : 0
    };
  },

  head_: function (ctx, plan, m) {
    var proj = plan.projectId && m.projects[plan.projectId];
    return {
      id: plan.id, number: plan.number, name: plan.name, description: plan.description || '',
      projectId: plan.projectId || '', projectName: proj ? proj.name : '',
      startDate: plan.startDate || '', endDate: plan.endDate || '',
      managerId: plan.managerId, managerName: Tasks.userName_(m, plan.managerId),
      memberIds: plan.memberIds || [], review: !!plan.review, archived: !!plan.archived,
      stats: Plans.stats_(Plans.tasksOf_(plan.id), localDate_()),
      canManage: Plans.isLead_(ctx, plan)
    };
  },

  /** خطط المستخدم للتصفية في قوائم المهام */
  options_: function (ctx) {
    return Plans.rows_('Plans').filter(function (p) { return Plans.isMember_(ctx, p); })
      .map(function (p) { return { id: p.id, name: p.name }; });
  },

  list: function (ctx) {
    var m = Tasks.maps_();
    var rows = Plans.rows_('Plans').filter(function (p) { return Plans.isMember_(ctx, p); }).slice()
      .sort(function (a, b) { return (a.archived ? 1 : 0) - (b.archived ? 1 : 0) || (b.createdAt || '').localeCompare(a.createdAt || ''); });
    return { plans: rows.map(function (p) { return Plans.head_(ctx, p, m); }), canCreate: Tasks.isMgr_(ctx) };
  },

  /** ما يلزم حوار الخطة: المستخدمون والمشاريع (لمن ينشئ أو يدير خطة) */
  lookups: function (ctx) {
    var uid = ctx.user.id;
    if (!Tasks.isMgr_(ctx) && !Plans.rows_('Plans').some(function (p) { return p.managerId === uid; })) {
      throw appError('إعداد الخطط لمدير الخطة أو مدير المهام.', 'FORBIDDEN');
    }
    var l = Tasks.lookups(ctx);
    return { me: uid, users: l.everyone, projects: l.projects, canSetManager: Tasks.isMgr_(ctx) };
  },

  get: function (ctx, p) {
    var plan = Plans.visible_(ctx, p && p.id), m = Tasks.maps_(), today = localDate_();
    var lead = Plans.isLead_(ctx, plan), mgr = Tasks.isMgr_(ctx);
    var users = indexBy_(Db.view('core', 'Users')), emps = m.emps;
    var members = Plans.memberIds_(plan).filter(function (id) { return users[id]; }).map(function (id) {
      var u = users[id], e = u.employeeId && emps[u.employeeId];
      return { id: id, name: u.fullName, jobTitle: u.jobTitle || (e ? e.jobTitle : '') || '', active: !!u.active };
    });
    var externals = Plans.rows_('PlanPeople').filter(function (x) { return x.planId === plan.id; })
      .map(function (x) { return { id: x.id, name: x.name, jobTitle: x.jobTitle || '', phone: x.phone || '', org: x.org || '' }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
    var sections = Plans.rows_('PlanSections').filter(function (s) { return s.planId === plan.id; }).slice()
      .sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    var order = {};
    sections.forEach(function (s, i) { order[s.id] = i; });
    var rank = function (t) { return order[t.sectionId] !== undefined ? order[t.sectionId] : sections.length; };
    // ترتيب الإدخال داخل المحور، كما في الجدول الأصلي
    var raw = Tasks.rows_('Tasks').filter(function (t) { return t.planId === plan.id; }).slice().sort(function (a, b) {
      return rank(a) - rank(b) || (a.number || '').localeCompare(b.number || '');
    });
    var live = raw.filter(function (t) { return t.status !== 'cancelled'; });
    var weeks = Plans.weeks_(plan), weekEnd = {};
    weeks.forEach(function (w) { weekEnd[w.key] = w.to; });
    var slots = Plans.rows_('PlanSlots').filter(function (s) { return s.planId === plan.id && weekEnd[s.week]; })
      .map(function (s) { return { taskId: s.taskId, week: s.week, state: s.state, late: s.state !== 'done' && weekEnd[s.week] < today }; });
    var people = members.map(function (x) { return { id: x.id, name: x.name, external: false }; })
      .concat(externals.map(function (x) { return { id: x.id, name: x.name, external: true }; }))
      .map(function (x) {
        var s = Plans.stats_(live.filter(function (t) { return (t.performers || []).indexOf(x.id) >= 0; }), today);
        return Object.assign(x, { total: s.total, done: s.done, overdue: s.overdue });
      });
    return {
      plan: Plans.head_(ctx, plan, m),
      sections: sections.map(function (s) {
        var st = Plans.stats_(live.filter(function (t) { return t.sectionId === s.id; }), today);
        return { id: s.id, name: s.name, total: st.total, done: st.done };
      }),
      members: members, externals: externals, people: people,
      tasks: raw.map(function (t) { return Tasks.view_(t, m, ctx); }),
      weeks: weeks, slots: slots, today: today,
      can: { manage: lead, remove: mgr && !raw.length }
    };
  },

  // ───────── الخطة ─────────
  save: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var cur = p.id ? Plans.led_(ctx, p.id) : null;
      if (!cur && !Tasks.isMgr_(ctx)) throw appError('ينشئ خطط العمل مدير المهام.', 'FORBIDDEN');
      var users = indexBy_(Tasks.activeUsers_());
      var managerId = String(p.managerId || (cur ? cur.managerId : ctx.user.id));
      if (cur && managerId !== cur.managerId && !Tasks.isMgr_(ctx)) throw appError('يغيّر مدير الخطة مدير المهام.', 'FORBIDDEN');
      if ((!cur || managerId !== cur.managerId) && !users[managerId]) throw appError('مدير الخطة غير موجود أو حسابه معطّل.');
      var before = cur ? Plans.memberIds_(cur) : [];
      var memberIds = (Array.isArray(p.memberIds) ? p.memberIds : (cur ? cur.memberIds || [] : [])).map(String)
        .filter(function (id, i, a) { return id !== managerId && a.indexOf(id) === i && (users[id] || before.indexOf(id) >= 0); });
      if (memberIds.length > PLN.MAX_MEMBERS) throw appError('الأعضاء ' + PLN.MAX_MEMBERS + ' كحد أقصى.');
      var rec = {
        name: requireText(p.name, 'اسم الخطة', 160),
        description: optionalText(p.description, 2000),
        startDate: optionalDate_(p.startDate, 'بداية الخطة'),
        endDate: optionalDate_(p.endDate, 'نهاية الخطة'),
        projectId: '', managerId: managerId, memberIds: memberIds,
        review: bool_(p.review), archived: bool_(p.archived),
        updatedBy: ctx.user.id, updatedAt: nowIso()
      };
      if (rec.startDate && rec.endDate) {
        if (rec.startDate > rec.endDate) throw appError('بداية الخطة بعد نهايتها.');
        if (daysBetween_(rec.startDate, rec.endDate) > PLN.MAX_WEEKS * 7 - 7) throw appError('مدة الخطة سنة كحد أقصى.');
      }
      if (p.projectId) {
        if (!indexBy_(Tasks.projects_())[p.projectId]) throw appError('المشروع غير موجود.');
        rec.projectId = p.projectId;
      }
      var now = [managerId].concat(memberIds);
      var saved;
      if (cur) {
        var gone = before.filter(function (id) { return now.indexOf(id) < 0; });
        var holding = Plans.tasksOf_(cur.id).filter(function (t) { return TSK.OPEN.indexOf(t.status) >= 0 && gone.indexOf(t.assigneeId) >= 0; });
        if (holding.length) {
          var who = Db.get('core', 'Users', holding[0].assigneeId);
          throw appError((who ? who.fullName : '') + ' مسؤول عن مهام مفتوحة في الخطة. انقلها أولاً.');
        }
        saved = Db.update('tasks', 'Plans', cur.id, rec);
        // من خرج من الخطة لا يبقى منفّذاً في مهامها
        if (gone.length) Plans.dropPerformers_(cur.id, gone);
      } else {
        saved = Db.insert('tasks', 'Plans', Object.assign(rec, { number: Db.nextSerial('PL', 3), createdBy: ctx.user.id, createdAt: nowIso() }));
      }
      Audit.log(ctx.user, 'tasks', cur ? 'plan.update' : 'plan.create', 'Plan', saved.id, {
        number: saved.number, name: saved.name, newMembers: now.filter(function (id) { return before.indexOf(id) < 0; })
      });
      return { id: saved.id };
    });
  },

  dropPerformers_: function (planId, ids) {
    Db.updateWhere('tasks', 'Tasks', function (t) {
      if (t.planId !== planId) return null;
      var next = (t.performers || []).filter(function (id) { return ids.indexOf(id) < 0; });
      return next.length === (t.performers || []).length ? null : { performers: next };
    });
  },

  remove: function (ctx, p) {
    return withLock(function () {
      var plan = Plans.visible_(ctx, p && p.id);
      if (!Tasks.isMgr_(ctx)) throw appError('يحذف الخطة مدير المهام.', 'FORBIDDEN');
      if (Tasks.rows_('Tasks').some(function (t) { return t.planId === plan.id; })) throw appError('في الخطة مهام. أرشفها بدل حذفها.');
      ['PlanSections', 'PlanPeople', 'PlanSlots'].forEach(function (table) {
        Plans.rows_(table).filter(function (x) { return x.planId === plan.id; }).forEach(function (x) { Db.remove('tasks', table, x.id); });
      });
      Db.remove('tasks', 'Plans', plan.id);
      Audit.log(ctx.user, 'tasks', 'plan.delete', 'Plan', plan.id, { number: plan.number, name: plan.name });
      return true;
    });
  },

  // ───────── المحاور ─────────
  /** إضافة أو إعادة تسمية، و move = -1 | 1 لتغيير الترتيب */
  sectionSave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var s = p.id ? Db.getOrThrow('tasks', 'PlanSections', p.id, 'المحور') : null;
      var plan = Plans.led_(ctx, s ? s.planId : p.planId);
      var all = Plans.rows_('PlanSections').filter(function (x) { return x.planId === plan.id; }).slice()
        .sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
      if (s && p.move) {
        var i = all.map(function (x) { return x.id; }).indexOf(s.id), j = i + (Number(p.move) < 0 ? -1 : 1);
        if (j >= 0 && j < all.length) {
          var other = all[j];
          Db.update('tasks', 'PlanSections', s.id, { sortOrder: other.sortOrder });
          Db.update('tasks', 'PlanSections', other.id, { sortOrder: s.sortOrder });
        }
      } else {
        var name = requireText(p.name, 'اسم المحور', 120);
        if (all.some(function (x) { return x.name === name && (!s || x.id !== s.id); })) throw appError('المحور «' + name + '» موجود في الخطة.');
        if (s) Db.update('tasks', 'PlanSections', s.id, { name: name });
        else {
          if (all.length >= PLN.MAX_SECTIONS) throw appError('المحاور ' + PLN.MAX_SECTIONS + ' كحد أقصى.');
          s = Db.insert('tasks', 'PlanSections', { planId: plan.id, name: name, sortOrder: all.reduce(function (a, x) { return Math.max(a, x.sortOrder || 0); }, 0) + 1 });
        }
      }
      Audit.log(ctx.user, 'tasks', 'plan.section', 'Plan', plan.id, { number: plan.number, section: p.name || s.name });
      return { id: s.id };
    });
  },

  /** حذف المحور يبقي مهامه بلا محور */
  sectionRemove: function (ctx, p) {
    return withLock(function () {
      var s = Db.getOrThrow('tasks', 'PlanSections', p && p.id, 'المحور'), plan = Plans.led_(ctx, s.planId);
      Db.updateWhere('tasks', 'Tasks', function (t) { return t.sectionId === s.id ? { sectionId: '' } : null; });
      Db.remove('tasks', 'PlanSections', s.id);
      Audit.log(ctx.user, 'tasks', 'plan.section.delete', 'Plan', plan.id, { number: plan.number, section: s.name });
      return true;
    });
  },

  // ───────── الأعضاء الخارجيون ─────────
  personSave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var x = p.id ? Db.getOrThrow('tasks', 'PlanPeople', p.id, 'المنفّذ') : null;
      var plan = Plans.led_(ctx, x ? x.planId : p.planId);
      var rec = { name: requireText(p.name, 'الاسم', 120), jobTitle: optionalText(p.jobTitle, 80), phone: optionalText(p.phone, 30), org: optionalText(p.org, 120) };
      var all = Plans.rows_('PlanPeople').filter(function (y) { return y.planId === plan.id; });
      if (all.some(function (y) { return y.name === rec.name && (!x || y.id !== x.id); })) throw appError('«' + rec.name + '» مضاف إلى الخطة.');
      if (x) Db.update('tasks', 'PlanPeople', x.id, rec);
      else {
        if (all.length >= PLN.MAX_PEOPLE) throw appError('الأعضاء الخارجيون ' + PLN.MAX_PEOPLE + ' كحد أقصى.');
        x = Db.insert('tasks', 'PlanPeople', Object.assign(rec, { planId: plan.id }));
      }
      // رقم الجوال لا يُكتب في سجل العمليات
      Audit.log(ctx.user, 'tasks', 'plan.person', 'Plan', plan.id, { number: plan.number, person: rec.name });
      return { id: x.id };
    });
  },

  personRemove: function (ctx, p) {
    return withLock(function () {
      var x = Db.getOrThrow('tasks', 'PlanPeople', p && p.id, 'المنفّذ'), plan = Plans.led_(ctx, x.planId);
      Plans.dropPerformers_(plan.id, [x.id]);
      Db.remove('tasks', 'PlanPeople', x.id);
      Audit.log(ctx.user, 'tasks', 'plan.person.delete', 'Plan', plan.id, { number: plan.number, person: x.name });
      return true;
    });
  },

  // ───────── الخانات الأسبوعية ─────────
  /** state: planned | doing | done، والفارغ يمسح الخانة */
  slot: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var t = Tasks.visible_(ctx, p.taskId), plan = Plans.of_(t);
      if (!plan) throw appError('المهمة ليست ضمن خطة.');
      if (!Tasks.canWork_(ctx, t)) throw appError('يحدّث الأسابيع مسؤول المهمة أو مدير الخطة.', 'FORBIDDEN');
      var week = String(p.week || ''), state = String(p.state || '');
      if (!Plans.weeks_(plan).some(function (w) { return w.key === week; })) throw appError('الأسبوع خارج مدة الخطة.');
      if (state && !PLN.SLOT[state]) throw appError('حالة غير معروفة.');
      var cur = Plans.rows_('PlanSlots').filter(function (s) { return s.taskId === t.id && s.week === week; })[0];
      if (!state) { if (cur) Db.remove('tasks', 'PlanSlots', cur.id); }
      else if (cur) Db.update('tasks', 'PlanSlots', cur.id, { state: state, updatedBy: ctx.user.id, updatedAt: nowIso() });
      else Db.insert('tasks', 'PlanSlots', { planId: plan.id, taskId: t.id, week: week, state: state, updatedBy: ctx.user.id, updatedAt: nowIso() });
      Audit.log(ctx.user, 'tasks', 'plan.slot', 'Task', t.id, { number: t.number, week: week, state: state });
      return true;
    });
  },

  /** إشعار من أُضيف إلى خطة (يستدعيه Tasks.notify_) */
  notify_: function (ev) {
    var plan = Plans.find_(ev.id), d = ev.details || {};
    if (!plan || !(d.newMembers || []).length) return [];
    return [{ to: d.newMembers, title: 'أضافك ' + ev.actor.fullName + ' إلى خطة عمل', detail: plan.name, link: '/tasks/plans/' + plan.id }];
  },

  routes_: function () {
    var any = { module: 'tasks' }; // الصلاحية الدقيقة داخل كل إجراء حسب الخطة
    return Object.assign({
      'tsk.plan.list': { perm: any, fn: Plans.list },
      'tsk.plan.get': { perm: any, fn: Plans.get },
      'tsk.plan.lookups': { perm: any, fn: Plans.lookups },
      'tsk.plan.save': { perm: any, fn: Plans.save },
      'tsk.plan.remove': { perm: any, fn: Plans.remove },
      'tsk.plan.section.save': { perm: any, fn: Plans.sectionSave },
      'tsk.plan.section.remove': { perm: any, fn: Plans.sectionRemove },
      'tsk.plan.person.save': { perm: any, fn: Plans.personSave },
      'tsk.plan.person.remove': { perm: any, fn: Plans.personRemove },
      'tsk.plan.slot': { perm: any, fn: Plans.slot }
    }, PlanImport.routes_());
  }
};
