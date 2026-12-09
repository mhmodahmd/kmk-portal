/**
 * استيراد خطة من Excel وقوالب الخطط (docs/11): فوق Plans، ومن مدير المهام.
 * الملف يقرؤه المتصفح صفوفاً من النصوص ويرسلها، فالخادم لا يفتح ملفات.
 * المعاينة لا تكتب شيئاً، والحفظ ينشئ خطة جديدة كاملة بمحاورها ومهامها.
 */
var PlanImport = {
  // ───────── نصوص ─────────
  // i18n:off
  norm_: function (s) {
    return normalizeDigits(s).replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[\s‎‏]+/g, ' ').trim().toLowerCase();
  },
  // i18n:on

  /** أسماء الأشخاص في خلية: الفاصلة و / و + وسطر جديد و«و» بين فراغين */
  names_: function (v) {
    var seen = {}, out = [];
    String(v || '').split(/[،,;؛\/+|\n\r]+|\s+و\s+/).forEach(function (x) {
      var n = x.replace(/\s+/g, ' ').trim().slice(0, 120);
      var k = PlanImport.norm_(n);
      if (!k || k === '-' || seen[k]) return;
      seen[k] = true; out.push(n);
    });
    return out;
  },

  status_: function (v) {
    var n = PlanImport.norm_(v);
    if (!n || /^(لم|لا|غير)(\s|$)/.test(n)) return 'todo';
    if (/(جار|قيد|يعمل|تنفيذ|doing|progress)/.test(n)) return 'doing';
    if (/(^|\s)تم($|\s)|منجز|مكتمل|اكتمل|انتهي|منتهي|done/.test(n)) return 'done';
    return 'todo';
  },

  /** تاريخ من خلية: yyyy-mm-dd أو d/m/yyyy أو رقم Excel التسلسلي، وغير ذلك فارغ */
  date_: function (v) {
    var s = normalizeDigits(v).trim(), m, out = '';
    if (!s) return '';
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) out = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    else if ((m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(s))) {
      var y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
      out = y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    } else if (/^\d+(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000) out = addDays_('1899-12-30', Math.floor(Number(s)));
    return out && isDate_(out) ? out : '';
  },

  tokens_: function (s) {
    var t = PlanImport.norm_(s).replace(/[.]/g, ' ').split(' ').filter(Boolean);
    while (t.length > 1 && PLI.TITLES.indexOf(t[0]) >= 0) t.shift();
    return t;
  },

  /** مستخدم يطابق الاسم: الكامل، أو اسم أول أو أجزاء منه لا تشبه غير مستخدم واحد */
  matchUser_: function (name, users) {
    var t = PlanImport.tokens_(name), key = t.join(' ');
    if (!key) return { user: null, similar: [] };
    var rows = users.map(function (u) { return { u: u, t: PlanImport.tokens_(u.fullName) }; });
    var exact = rows.filter(function (r) { return r.t.join(' ') === key; });
    if (exact.length === 1) return { user: exact[0].u, similar: [] };
    var has = function (a, b) { return b.every(function (x) { return a.indexOf(x) >= 0; }); };
    var part = rows.filter(function (r) { return has(r.t, t) || (r.t.length >= 2 && has(t, r.t)); });
    if (part.length === 1) return { user: part[0].u, similar: [] };
    return { user: null, similar: part.slice(0, 5).map(function (r) { return r.u.fullName; }) };
  },

  // ───────── قراءة الملف ─────────
  /** اكتشاف صف العناوين والأعمدة: يعيد { headerRow, cols } وcols قيم -1 لما لم يُوجد */
  detect_: function (rows) {
    var found = null;
    for (var r = 0; r < Math.min(rows.length, PLI.SCAN_ROWS) && !found; r++) {
      var cols = PlanImport.assign_(rows[r] || []);
      if (cols.title >= 0) found = { headerRow: r, cols: cols };
    }
    if (found) return found;
    var first = 0;
    while (first < rows.length && !(rows[first] || []).some(Boolean)) first++;
    return { headerRow: Math.min(first, Math.max(rows.length - 1, 0)), cols: { title: -1, section: -1, people: -1, status: -1, details: -1, due: -1 }, guessed: false };
  },

  assign_: function (header) {
    var cols = { title: -1, section: -1, people: -1, status: -1, details: -1, due: -1 }, used = {};
    PLI.FIELDS.forEach(function (f) {
      var names = f[1].map(PlanImport.norm_);
      for (var i = 0; i < header.length; i++) {
        var h = PlanImport.norm_(header[i]);
        if (!h || used[i]) continue;
        if (names.some(function (n) { return h.indexOf(n) >= 0; })) { cols[f[0]] = i; used[i] = true; break; }
      }
    });
    return cols;
  },

  /** يحلل ورقة الملف إلى مهام. p: { sheets, sheet?, cols? } */
  parse_: function (p) {
    var sheets = Array.isArray(p && p.sheets) ? p.sheets.slice(0, 20) : [];
    if (!sheets.length) throw appError('الملف فارغ.');
    sheets = sheets.map(function (s) {
      var rows = (Array.isArray(s && s.rows) ? s.rows : []).slice(0, 2000).map(function (r) {
        return (Array.isArray(r) ? r : []).slice(0, 60).map(function (c) { return String(c == null ? '' : c).trim().slice(0, 2000); });
      });
      return { name: String(s && s.name || ''), rows: rows };
    });
    var withTitle = function (s) { return PlanImport.detect_(s.rows).cols.title >= 0; };
    var sheet = sheets.filter(function (s) { return s.name === String(p.sheet || ''); })[0] || sheets.filter(withTitle)[0] || sheets[0];
    var rows = sheet.rows, det = PlanImport.detect_(rows);
    var cols = Object.assign({}, det.cols);
    if (p.cols && typeof p.cols === 'object') {
      Object.keys(cols).forEach(function (k) {
        if (p.cols[k] !== undefined) { var n = Math.floor(Number(p.cols[k])); cols[k] = isFinite(n) && n >= 0 && n < 60 ? n : -1; }
      });
    }
    var width = rows.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
    var header = rows[det.headerRow] || [];
    var columns = [];
    for (var i = 0; i < width; i++) {
      var sample = '';
      for (var j = det.headerRow + 1; j < rows.length && !sample; j++) sample = (rows[j] || [])[i] || '';
      columns.push({ index: i, label: header[i] || '', sample: sample.slice(0, 30) });
    }
    var tasks = [], section = '', unreadDates = 0, cell = function (r, k) { return cols[k] >= 0 ? (r[cols[k]] || '') : ''; };
    for (var x = det.headerRow + 1; x < rows.length; x++) {
      var r = rows[x] || [];
      if (cols.section >= 0 && cell(r, 'section')) section = cell(r, 'section').slice(0, 120);
      var title = cols.title >= 0 ? cell(r, 'title') : '';
      if (!title) continue;
      var details = cell(r, 'details');
      if (title.length > 160) { details = (title.slice(160) + (details ? '\n' + details : '')).slice(0, 4000); title = title.slice(0, 160); }
      var dueRaw = cell(r, 'due'), due = PlanImport.date_(dueRaw);
      if (dueRaw && !due) unreadDates++;
      tasks.push({
        row: x + 1, section: cols.section >= 0 ? section : '', title: title, details: details.slice(0, 4000),
        people: PlanImport.names_(cell(r, 'people')), status: PlanImport.status_(cell(r, 'status')), due: due
      });
      if (tasks.length > PLI.MAX_TASKS) throw appError('الملف فيه أكثر من ' + PLI.MAX_TASKS + ' مهمة.');
    }
    return {
      sheets: sheets.map(function (s) { return { name: s.name, count: PlanImport.detect_(s.rows).cols.title >= 0 ? s.rows.length : 0 }; }),
      sheet: sheet.name, headerRow: det.headerRow, columns: columns, cols: cols, tasks: tasks, unreadDates: unreadDates
    };
  },

  // ───────── المعاينة ─────────
  preview: function (ctx, p) {
    PlanImport.assertMgr_(ctx);
    var f = PlanImport.parse_(p || {}), users = Tasks.activeUsers_(), seen = {}, people = [], sections = [], secCount = {};
    var statuses = { todo: 0, doing: 0, done: 0 };
    f.tasks.forEach(function (t) {
      statuses[t.status]++;
      if (t.section) { if (!secCount[t.section]) { secCount[t.section] = 0; sections.push(t.section); } secCount[t.section]++; }
      t.people.forEach(function (name) {
        var k = PlanImport.norm_(name);
        if (!seen[k]) {
          var m = PlanImport.matchUser_(name, users);
          seen[k] = { key: name, count: 0, suggest: m.user ? { type: 'user', id: m.user.id } : { type: 'external', id: '' }, similar: m.similar };
          people.push(seen[k]);
        }
        seen[k].count++;
      });
    });
    return {
      sheets: f.sheets, sheet: f.sheet, columns: f.columns, cols: f.cols, unreadDates: f.unreadDates, statuses: statuses,
      sections: sections.map(function (n) { return { name: n, count: secCount[n] }; }), people: people,
      tasks: f.tasks.map(function (t) { return { row: t.row, section: t.section, title: t.title, people: t.people, status: t.status, due: t.due }; })
    };
  },

  assertMgr_: function (ctx) {
    if (!Tasks.isMgr_(ctx)) throw appError('ينشئ خطط العمل مدير المهام.', 'FORBIDDEN');
  },

  // ───────── الإنشاء المشترك ─────────
  /**
   * ينشئ محاور الخطة ومنفّذيها الخارجيين ومهامها دفعة واحدة.
   * spec: { sections: [اسم], externals: [{name, phone, org}], tasks: [{title, details, priority, section, userIds, ext: [اسم], status, due, assigneeId}] }
   */
  build_: function (ctx, plan, spec) {
    var secId = {}, extId = {};
    Db.insertMany('tasks', 'PlanSections', spec.sections.map(function (n, i) { return { planId: plan.id, name: n, sortOrder: i + 1 }; }))
      .forEach(function (s) { secId[s.name] = s.id; });
    Db.insertMany('tasks', 'PlanPeople', spec.externals.map(function (x) { return { planId: plan.id, name: x.name, jobTitle: x.jobTitle || '', phone: x.phone || '', org: x.org || '' }; }))
      .forEach(function (x) { extId[x.name] = x.id; });
    if (!spec.tasks.length) return 0;
    var first = Number(/(\d+)$/.exec(Db.nextSerial('T', 4))[1]), base = Date.now(), now = nowIso();
    if (spec.tasks.length > 1) Db.raiseSerial('T', first + spec.tasks.length - 1);
    Db.insertMany('tasks', 'Tasks', spec.tasks.map(function (t, i) {
      var done = t.status === 'done';
      return {
        number: 'T-' + ('0000' + (first + i)).slice(-4), title: t.title, description: t.details || '', status: t.status || 'todo',
        priority: TSK.PRIORITY[t.priority] ? t.priority : 'normal', assigneeId: t.assigneeId, watchers: [], dueDate: t.due || '', startDate: '',
        completedAt: done ? now : '', projectId: '', linkedType: '', linkedId: '', parentId: '', recurrence: null, nextTaskId: '',
        sortOrder: base + i, createdBy: ctx.user.id, createdAt: now, updatedBy: ctx.user.id, updatedAt: now, private: false,
        planId: plan.id, sectionId: t.section ? secId[t.section] || '' : '',
        performers: (t.userIds || []).concat((t.ext || []).map(function (n) { return extId[n]; }).filter(Boolean))
      };
    }));
    return spec.tasks.length;
  },

  /** بيانات الخطة من نموذج الاستيراد أو القالب */
  planInput_: function (p, memberIds) {
    return {
      name: p.name, description: p.description, startDate: p.startDate, endDate: p.endDate, projectId: p.projectId,
      managerId: p.managerId, memberIds: memberIds
    };
  },

  // ───────── الحفظ من ملف ─────────
  /** p: بيانات الخطة + { sheets, sheet, cols, people: { اسم: {type: user|external|skip, id} } } */
  commit: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      PlanImport.assertMgr_(ctx);
      requireText(p.name, 'اسم الخطة', 160);
      var f = PlanImport.parse_(p);
      if (!f.tasks.length) throw appError('لا مهام في الملف. تأكد من عمود المهمة.');
      var users = indexBy_(Tasks.activeUsers_()), choice = p.people && typeof p.people === 'object' ? p.people : {};
      var managerId = String(p.managerId || ctx.user.id);
      var members = [], externals = [], sections = [], seenSec = {}, seenExt = {}, userOf = {};
      f.tasks.forEach(function (t) {
        if (t.section && !seenSec[t.section]) { seenSec[t.section] = true; sections.push(t.section); }
        t.people.forEach(function (name) {
          if (name in userOf || seenExt[name]) return;
          var c = choice[name] || {}, type = c.type === 'user' || c.type === 'skip' ? c.type : 'external';
          if (type === 'user') {
            if (!users[c.id]) throw appError('«' + name + '»: المستخدم غير موجود أو حسابه معطّل.');
            userOf[name] = c.id;
            if (c.id !== managerId && members.indexOf(c.id) < 0) members.push(c.id);
          } else if (type === 'skip') userOf[name] = '';
          else { seenExt[name] = true; externals.push({ name: name }); }
        });
      });
      if (sections.length > PLN.MAX_SECTIONS) throw appError('المحاور ' + PLN.MAX_SECTIONS + ' كحد أقصى.');
      if (externals.length > PLN.MAX_PEOPLE) throw appError('الأعضاء الخارجيون ' + PLN.MAX_PEOPLE + ' كحد أقصى.');
      var saved = Plans.save(ctx, PlanImport.planInput_(p, members.concat(Array.isArray(p.memberIds) ? p.memberIds : [])));
      var plan = Plans.find_(saved.id);
      var tasks = f.tasks.map(function (t) {
        var uids = [], ext = [];
        t.people.forEach(function (name) {
          if (name in userOf) { if (userOf[name] && uids.indexOf(userOf[name]) < 0) uids.push(userOf[name]); } else ext.push(name);
        });
        return {
          title: t.title, details: t.details, section: t.section, userIds: uids, ext: ext, status: t.status, due: t.due,
          assigneeId: uids.length ? uids[0] : plan.managerId
        };
      });
      var n = PlanImport.build_(ctx, plan, { sections: sections, externals: externals, tasks: tasks });
      Audit.log(ctx.user, 'tasks', 'plan.import', 'Plan', plan.id, { number: plan.number, name: plan.name, tasks: n, sections: sections.length, people: externals.length });
      return { id: plan.id, tasks: n };
    });
  },

  // ───────── القوالب ─────────
  templateList: function (ctx) {
    PlanImport.assertMgr_(ctx);
    var users = indexBy_(Db.view('core', 'Users'));
    return {
      templates: Db.view('tasks', 'PlanTemplates').slice().sort(function (a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); }).map(function (t) {
        var d = t.data || {};
        return {
          id: t.id, name: t.name, description: t.description || '', createdAt: t.createdAt || '',
          createdByName: users[t.createdBy] ? users[t.createdBy].fullName : '',
          sections: (d.sections || []).length, people: (d.people || []).length, tasks: (d.tasks || []).length
        };
      })
    };
  },

  /** حفظ بنية خطة قالباً: المحاور والخارجيون والمهام، بلا الحالات والخانات والمستخدمين */
  templateSave: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      var plan = Plans.led_(ctx, p.planId);
      var name = requireText(p.name, 'اسم القالب', 120);
      var secs = Db.view('tasks', 'PlanSections').filter(function (s) { return s.planId === plan.id; })
        .sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
      var secName = {}, order = {};
      secs.forEach(function (s, i) { secName[s.id] = s.name; order[s.id] = i; });
      var people = Db.view('tasks', 'PlanPeople').filter(function (x) { return x.planId === plan.id; }), extName = {};
      people.forEach(function (x) { extName[x.id] = x.name; });
      var tasks = Plans.tasksOf_(plan.id).slice().sort(function (a, b) {
        var ra = order[a.sectionId] !== undefined ? order[a.sectionId] : secs.length, rb = order[b.sectionId] !== undefined ? order[b.sectionId] : secs.length;
        return ra - rb || (a.number || '').localeCompare(b.number || '');
      });
      if (tasks.length > PLI.MAX_TASKS) throw appError('القالب ' + PLI.MAX_TASKS + ' مهمة كحد أقصى.');
      var data = {
        sections: secs.map(function (s) { return s.name; }),
        people: people.map(function (x) { return { name: x.name, jobTitle: x.jobTitle || '', phone: x.phone || '', org: x.org || '' }; }),
        tasks: tasks.map(function (t) {
          return {
            title: t.title, description: t.description || '', priority: t.priority || 'normal', section: secName[t.sectionId] || '',
            performers: (t.performers || []).map(function (id) { return extName[id]; }).filter(Boolean),
            offset: plan.startDate && t.dueDate ? daysBetween_(plan.startDate, t.dueDate) : null
          };
        })
      };
      if (JSON.stringify(data).length > PLI.TEMPLATE_CHARS) throw appError('الخطة أكبر من أن تُحفظ قالباً. اختصر الأوصاف أو المهام.');
      var saved = Db.insert('tasks', 'PlanTemplates', { name: name, description: optionalText(p.description, 500), data: data, createdBy: ctx.user.id, createdAt: nowIso() });
      Audit.log(ctx.user, 'tasks', 'plantemplate.save', 'PlanTemplate', saved.id, { name: name, plan: plan.number, tasks: tasks.length });
      return { id: saved.id };
    });
  },

  templateRemove: function (ctx, p) {
    return withLock(function () {
      PlanImport.assertMgr_(ctx);
      var t = Db.getOrThrow('tasks', 'PlanTemplates', p && p.id, 'القالب');
      Db.remove('tasks', 'PlanTemplates', t.id);
      Audit.log(ctx.user, 'tasks', 'plantemplate.delete', 'PlanTemplate', t.id, { name: t.name });
      return true;
    });
  },

  /** خطة جديدة من قالب: المسؤول مدير الخطة، والموعد = بداية الخطة + الإزاحة */
  templateUse: function (ctx, p) {
    p = p || {};
    return withLock(function () {
      PlanImport.assertMgr_(ctx);
      var t = Db.getOrThrow('tasks', 'PlanTemplates', p.templateId, 'القالب'), d = t.data || {};
      requireText(p.name, 'اسم الخطة', 160);
      var start = optionalDate_(p.startDate, 'بداية الخطة');
      var saved = Plans.save(ctx, PlanImport.planInput_(p, Array.isArray(p.memberIds) ? p.memberIds : []));
      var plan = Plans.find_(saved.id);
      var n = PlanImport.build_(ctx, plan, {
        sections: d.sections || [], externals: d.people || [],
        tasks: (d.tasks || []).map(function (x) {
          return {
            title: x.title, details: x.description, priority: x.priority, section: x.section, userIds: [], ext: x.performers || [], status: 'todo',
            due: start && x.offset !== null && x.offset !== undefined ? addDays_(start, x.offset) : '', assigneeId: plan.managerId
          };
        })
      });
      Audit.log(ctx.user, 'tasks', 'plantemplate.use', 'Plan', plan.id, { number: plan.number, template: t.name, tasks: n });
      return { id: plan.id, tasks: n };
    });
  },

  routes_: function () {
    var any = { module: 'tasks' }; // التحقق داخل كل إجراء: مدير المهام أو مدير الخطة
    return {
      'tsk.plan.import.preview': { perm: any, fn: PlanImport.preview },
      'tsk.plan.import.commit': { perm: any, fn: PlanImport.commit },
      'tsk.plan.template.list': { perm: any, fn: PlanImport.templateList },
      'tsk.plan.template.save': { perm: any, fn: PlanImport.templateSave },
      'tsk.plan.template.remove': { perm: any, fn: PlanImport.templateRemove },
      'tsk.plan.template.use': { perm: any, fn: PlanImport.templateUse }
    };
  }
};

/** الثوابت بعد الكائن: وسم i18n:off قبل أول عبارة يُسقط الملف كله من فحص الترجمة */
// i18n:off (كلمات للمطابقة لا تُعرض للمستخدم)
var PLI = {
  MAX_TASKS: 200,
  SCAN_ROWS: 15,
  TEMPLATE_CHARS: 45000, // خلية Sheets تتسع لـ 50000 حرف
  // أسماء الأعمدة المعروفة بعد التطبيع (norm_): الترتيب هنا ترتيب الإسناد، وعمود واحد لا يُسند لحقلين
  FIELDS: [
    ['title', ['المهمه', 'المطلوب', 'المهام', 'البند', 'العمل', 'task', 'title']],
    ['section', ['المحور', 'الفئه', 'القسم', 'التصنيف', 'المرحله', 'section']],
    ['people', ['المسؤول', 'المسوول', 'المسئول', 'المكلف', 'المنفذ', 'responsible', 'assignee']],
    ['status', ['الحاله', 'status']],
    ['details', ['التفاصيل', 'الخطوات', 'الوصف', 'ملاحظات', 'details']],
    ['due', ['الموعد', 'الاستحقاق', 'التسليم', 'تاريخ', 'due']]
  ],
  TITLES: ['د', 'دكتور', 'الدكتور', 'م', 'مهندس', 'المهندس', 'ا', 'استاذ', 'الاستاذ', 'الشيخ', 'شيخ', 'السيد', 'سيد']
};
// i18n:on
