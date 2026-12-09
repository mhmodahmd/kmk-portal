import { eq, test, truthy } from './harness.mjs';
import { company, at, SUN } from './phase1.test.mjs';

/** هدى مديرة المهام، سارة وأحمد مستخدمان */
function setup() {
  const c = company(at(SUN, '07:00'));
  const users = c.ok('users.list', {}, c.A).users;
  const uid = (u) => users.find((x) => x.username === u).id;
  const U = { sara: uid('sara'), ahmad: uid('ahmad'), huda: uid('huda') };
  c.ok('users.setRoles', { id: U.huda, roles: { tasks: 'manager' } }, c.A);
  return { ...c, U };
}

/** على شكل «خطة الحفل الختامي»: عنوان للورقة ثم صف العناوين، والمحور في خلية مدموجة (يظهر في أول صف فقط) */
const SHEET = {
  name: 'الخطة',
  rows: [
    ['خطة الحفل الختامي — المعلم المتقن'],
    [],
    ['م', 'المحور', 'المهمة', 'التفاصيل / الخطوات', 'المسؤول', 'الحالة', 'الموعد'],
    ['1', 'التنسيق مع وزارة التربية', 'إرسال كتاب رسمي', 'عبر البريد', 'محمود', 'تم', '46000'],
    ['2', '', 'تأكيد حضور الوزير', '', 'محمود، د. أحمد', 'جارٍ', '12/12/2026'],
    ['3', 'الدعوات', 'تصميم الدعوة', '', 'سارة + عاطف', 'لم تبدأ', ''],
    ['', '', '', 'صف بلا مهمة', 'x', '', ''],
    ['4', '', 'إرسال الدعوات', '', '', '', 'غير مفهوم']
  ]
};

test('plan import: preview finds the header row, the columns, sections and people without writing', () => {
  const c = setup();
  const p = c.ok('tsk.plan.import.preview', { sheets: [SHEET] }, c.T.huda);
  eq(p.cols, { title: 2, section: 1, people: 4, status: 5, details: 3, due: 6 });
  eq(p.tasks.map((t) => [t.title, t.section, t.status]), [
    ['إرسال كتاب رسمي', 'التنسيق مع وزارة التربية', 'done'], ['تأكيد حضور الوزير', 'التنسيق مع وزارة التربية', 'doing'],
    ['تصميم الدعوة', 'الدعوات', 'todo'], ['إرسال الدعوات', 'الدعوات', 'todo']
  ]);
  eq(p.tasks[1].due, '2026-12-12');
  eq(p.tasks[0].due, '2025-12-09', 'an Excel serial date');
  eq(p.unreadDates, 1);
  eq(p.sections.map((s) => [s.name, s.count]), [['التنسيق مع وزارة التربية', 2], ['الدعوات', 2]]);
  eq(p.people.map((x) => [x.key, x.suggest.type, x.count]), [['محمود', 'external', 2], ['د. أحمد', 'user', 1], ['سارة', 'user', 1], ['عاطف', 'external', 1]]);
  eq(p.people[1].suggest.id, c.U.ahmad, 'a title such as «د.» does not stop the match');
  eq(c.ok('tsk.plan.list', {}, c.T.huda).plans.length, 0, 'preview writes nothing');
  eq(c.fail('tsk.plan.import.preview', { sheets: [SHEET] }, c.T.sara).code, 'FORBIDDEN');
});

test('plan import: wrong columns can be fixed, and an empty file is refused', () => {
  const c = setup();
  const odd = { name: 'x', rows: [['a', 'b', 'c'], ['1', 'بند أول', 'سارة'], ['2', 'بند ثان', '']] };
  const p = c.ok('tsk.plan.import.preview', { sheets: [odd] }, c.T.huda);
  eq([p.cols.title, p.tasks.length], [-1, 0], 'no title column is found by itself');
  eq(p.columns.map((x) => x.sample), ['1', 'بند أول', 'سارة']);
  const q = c.ok('tsk.plan.import.preview', { sheets: [odd], cols: { title: 1, people: 2 } }, c.T.huda);
  eq(q.tasks.map((t) => [t.title, t.people]), [['بند أول', ['سارة']], ['بند ثان', []]]);
  eq(c.fail('tsk.plan.import.commit', { sheets: [odd], name: 'خطة', managerId: c.U.huda }, c.T.huda).message.includes('لا مهام'), true);
  eq(c.fail('tsk.plan.import.preview', { sheets: [] }, c.T.huda).message.includes('فارغ'), true);
  const many = { name: 'm', rows: [['المهمة'], ...Array.from({ length: 201 }, (_, i) => ['مهمة ' + i])] };
  truthy(c.fail('tsk.plan.import.preview', { sheets: [many] }, c.T.huda).message.includes('200'));
});

test('plan import: commit builds the plan with sections, outside people, owners and statuses', () => {
  const c = setup();
  const r = c.ok('tsk.plan.import.commit', {
    sheets: [SHEET], name: 'الحفل الختامي', startDate: '2026-12-01', endDate: '2026-12-31', managerId: c.U.sara,
    people: { 'محمود': { type: 'external' }, 'د. أحمد': { type: 'user', id: c.U.ahmad }, 'سارة': { type: 'user', id: c.U.sara }, 'عاطف': { type: 'skip' } }
  }, c.T.huda);
  eq(r.tasks, 4);
  const g = c.ok('tsk.plan.get', { id: r.id }, c.T.sara);
  eq(g.sections.map((s) => s.name), ['التنسيق مع وزارة التربية', 'الدعوات']);
  eq(g.externals.map((x) => x.name), ['محمود']);
  eq(g.members.map((m) => m.id).sort(), [c.U.ahmad, c.U.sara].sort(), 'matched users become members');
  const t = Object.fromEntries(g.tasks.map((x) => [x.title, x]));
  eq([t['إرسال كتاب رسمي'].status, t['إرسال كتاب رسمي'].assigneeId], ['done', c.U.sara], 'no user performer: the plan manager owns it');
  eq(t['تأكيد حضور الوزير'].assigneeId, c.U.ahmad, 'the first performer with an account owns it');
  eq(t['تأكيد حضور الوزير'].performers.map((x) => [x.name, x.external]), [['أحمد', false], ['محمود', true]]);
  eq([t['تأكيد حضور الوزير'].status, t['تأكيد حضور الوزير'].dueDate], ['doing', '2026-12-12']);
  eq(t['تصميم الدعوة'].performers.map((x) => x.name), ['سارة'], 'a skipped person is dropped');
  eq(t['تصميم الدعوة'].sectionName, 'الدعوات');
  eq(g.tasks.map((x) => x.number), ['T-0001', 'T-0002', 'T-0003', 'T-0004'], 'serials are consecutive');
  const next = c.ok('tsk.save', { title: 'بعدها' }, c.T.huda);
  eq(next.number, 'T-0005', 'the counter moved past the imported tasks');
  eq(g.plan.stats.done, 1);
  eq(c.fail('tsk.plan.import.commit', { sheets: [SHEET], name: 'x' }, c.T.sara).code, 'FORBIDDEN');
  truthy(c.fail('tsk.plan.import.commit', { sheets: [SHEET], name: 'x', people: { 'سارة': { type: 'user', id: 'nobody' } } }, c.T.huda).message.includes('سارة'));
  eq(c.ok('tsk.plan.list', {}, c.T.huda).plans.length, 1, 'a refused import leaves no plan behind');
  truthy(JSON.stringify(c.ok('notify.list', {}, c.T.ahmad)).includes('إلى خطة عمل'), 'members are told');
});

test('plan templates: save from a plan, use it for a new plan with shifted dates', () => {
  const c = setup();
  const id = c.ok('tsk.plan.save', { name: 'الحفل', startDate: '2026-12-01', endDate: '2026-12-31', managerId: c.U.sara, memberIds: [c.U.ahmad] }, c.T.huda).id;
  const s = c.ok('tsk.plan.section.save', { planId: id, name: 'الدعوات' }, c.T.sara).id;
  const k = c.ok('tsk.plan.person.save', { planId: id, name: 'عاطف', phone: '50000000', jobTitle: 'منسق الفعاليات' }, c.T.sara).id;
  const a = c.ok('tsk.save', { planId: id, sectionId: s, title: 'تصميم الدعوة', description: 'ألوان الشعار', assigneeId: c.U.ahmad, performers: [k, c.U.ahmad], dueDate: '2026-12-11', priority: 'high' }, c.T.sara);
  c.ok('tsk.save', { planId: id, title: 'بلا موعد' }, c.T.sara);
  c.ok('tsk.status', { id: a.id, status: 'done' }, c.T.sara);
  c.ok('tsk.plan.slot', { taskId: a.id, week: '2026-12-06', state: 'done' }, c.T.sara);

  eq(c.fail('tsk.plan.template.save', { planId: id, name: 'قالب' }, ).code, 'SESSION_EXPIRED', 'needs a session');
  eq(c.fail('tsk.plan.template.save', { planId: id, name: 'قالب' }, c.T.ahmad).code, 'FORBIDDEN', 'a plain member cannot');
  eq(c.fail('tsk.plan.template.list', {}, c.T.sara).code, 'FORBIDDEN', 'only the task manager lists and uses templates');
  const tpl = c.ok('tsk.plan.template.save', { planId: id, name: 'حفل ختامي', description: 'قالب' }, c.T.sara).id;
  const list = c.ok('tsk.plan.template.list', {}, c.T.huda).templates;
  eq(list.map((x) => [x.name, x.sections, x.people, x.tasks]), [['حفل ختامي', 1, 1, 2]]);

  const r = c.ok('tsk.plan.template.use', { templateId: tpl, name: 'حفل 2027', startDate: '2027-01-10', endDate: '2027-01-31', managerId: c.U.ahmad }, c.T.huda);
  eq(r.tasks, 2);
  const g = c.ok('tsk.plan.get', { id: r.id }, c.T.ahmad);
  eq(g.sections.map((x) => x.name), ['الدعوات']);
  eq(g.externals.map((x) => [x.name, x.phone, x.jobTitle]), [['عاطف', '50000000', 'منسق الفعاليات']], 'the title travels with the template');
  const t = g.tasks.find((x) => x.title === 'تصميم الدعوة');
  eq([t.status, t.priority, t.description, t.assigneeId], ['todo', 'high', 'ألوان الشعار', c.U.ahmad], 'fresh task, owned by the plan manager');
  eq(t.dueDate, '2027-01-20', 'the 10-day offset from the plan start');
  eq(t.performers.map((x) => x.name), ['عاطف'], 'only outside performers travel with a template');
  eq(g.tasks.find((x) => x.title === 'بلا موعد').dueDate, '');
  eq(g.slots, [], 'no weekly cells');
  eq(c.ok('tsk.plan.get', { id }, c.T.sara).tasks.length, 2, 'the source plan is untouched');

  const bare = c.ok('tsk.plan.template.use', { templateId: tpl, name: 'بلا تواريخ' }, c.T.huda);
  eq(c.ok('tsk.plan.get', { id: bare.id }, c.T.huda).tasks.map((x) => x.dueDate), ['', '']);
  eq(c.fail('tsk.plan.template.use', { templateId: tpl, name: 'x' }, c.T.sara).code, 'FORBIDDEN');
  eq(c.fail('tsk.plan.template.use', { templateId: 'nope', name: 'x' }, c.T.huda).code, 'NOT_FOUND');
  eq(c.ok('tsk.plan.template.remove', { id: tpl }, c.T.huda), true);
  eq(c.ok('tsk.plan.template.list', {}, c.T.huda).templates.length, 0);
  eq(c.ok('tsk.plan.get', { id: r.id }, c.T.ahmad).tasks.length, 2, 'plans made from it stay');
});
