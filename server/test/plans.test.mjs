import { eq, test, truthy } from './harness.mjs';
import { company, at, SUN } from './phase1.test.mjs';

/** هدى مديرة المهام، سارة مديرة الخطة، أحمد عضو، يوسف حساب خارج الخطة */
function setup() {
  const c = company(at(SUN, '07:00'));
  const users = c.ok('users.list', {}, c.A).users;
  const uid = (u) => users.find((x) => x.username === u).id;
  const U = { sara: uid('sara'), ahmad: uid('ahmad'), huda: uid('huda') };
  c.ok('users.setRoles', { id: U.huda, roles: { tasks: 'manager' } }, c.A);
  const plan = (extra = {}) => c.ok('tsk.plan.save', { name: 'الحفل الختامي', startDate: '2026-12-06', endDate: '2026-12-31', managerId: U.sara, memberIds: [U.ahmad], ...extra }, c.T.huda).id;
  return { ...c, U, plan };
}

test('plans: only the task manager creates; members see the plan and all its tasks', () => {
  const c = setup();
  eq(c.fail('tsk.plan.save', { name: 'x' }, c.T.sara).code, 'FORBIDDEN');
  const id = c.plan({ memberIds: [] });
  eq(c.ok('tsk.plan.list', {}, c.T.sara).plans.map((p) => [p.number, p.name, p.canManage]), [['PL-001', 'الحفل الختامي', true]]);
  eq(c.ok('tsk.plan.list', {}, c.T.ahmad).plans.length, 0);
  eq(c.fail('tsk.plan.get', { id }, c.T.ahmad).code, 'NOT_FOUND');
  const t = c.ok('tsk.save', { planId: id, title: 'تصميم الدعوة' }, c.T.sara);
  eq([t.planName, t.assigneeId], ['الحفل الختامي', c.U.sara], 'the plan manager is the default owner');
  eq(c.fail('tsk.get', { id: t.id }, c.T.ahmad).code, 'NOT_FOUND');
  c.ok('tsk.plan.save', { id, name: 'الحفل الختامي', memberIds: [c.U.ahmad] }, c.T.sara);
  eq(c.ok('tsk.get', { id: t.id }, c.T.ahmad).task.title, 'تصميم الدعوة', 'a member sees every task of the plan');
  eq(c.ok('tsk.plan.get', { id }, c.T.ahmad).can.manage, false);
  eq(c.fail('tsk.status', { id: t.id, status: 'doing' }, c.T.ahmad).code, 'FORBIDDEN', 'but works only on his own');
  eq(c.fail('tsk.plan.save', { id, name: 'y' }, c.T.ahmad).code, 'FORBIDDEN');
  eq(c.fail('tsk.plan.save', { id, name: 'y', managerId: c.U.ahmad }, c.T.sara).code, 'FORBIDDEN', 'the task manager changes the plan manager');
});

test('plans: sections, outside performers, and who may own a task', () => {
  const c = setup();
  const id = c.plan();
  const s1 = c.ok('tsk.plan.section.save', { planId: id, name: 'التنسيق مع الوزارة' }, c.T.sara).id;
  const s2 = c.ok('tsk.plan.section.save', { planId: id, name: 'الدعوات' }, c.T.sara).id;
  truthy(c.fail('tsk.plan.section.save', { planId: id, name: 'الدعوات' }, c.T.sara).message.includes('موجود'));
  const atef = c.ok('tsk.plan.person.save', { planId: id, name: 'عاطف', phone: '50000000' }, c.T.sara).id;
  const t = c.ok('tsk.save', { planId: id, sectionId: s2, title: 'تصميم الدعوة', assigneeId: c.U.ahmad, performers: [c.U.ahmad, atef], dueDate: '2026-12-10' }, c.T.sara);
  eq(t.performers.map((p) => [p.name, p.external]), [['أحمد', false], ['عاطف', true]]);
  eq(t.sectionName, 'الدعوات');
  c.ok('tsk.save', { planId: id, sectionId: s1, title: 'إرسال الكتاب' }, c.T.sara);
  eq(c.ok('tsk.plan.get', { id }, c.T.sara).tasks.map((x) => x.title), ['إرسال الكتاب', 'تصميم الدعوة'], 'ordered by section');
  c.ok('tsk.plan.section.save', { id: s2, move: -1 }, c.T.sara);
  eq(c.ok('tsk.plan.get', { id }, c.T.sara).sections.map((s) => s.name), ['الدعوات', 'التنسيق مع الوزارة']);
  truthy(c.fail('tsk.save', { planId: id, title: 'x', assigneeId: c.U.huda }, c.T.sara).message.includes('أعضاء'));
  truthy(c.fail('tsk.save', { planId: id, title: 'x', performers: ['nobody'] }, c.T.sara).message.includes('فريق'));
  truthy(c.fail('tsk.save', { planId: id, title: 'x', private: true }, c.T.sara).message.includes('خاصة'));
  eq(c.fail('tsk.save', { planId: id, title: 'x' }, c.T.ahmad).code, 'FORBIDDEN', 'members do not add plan tasks');
  // المسؤول يعدّل الوصف فقط، فلا يتغير المنفّذون
  c.ok('tsk.save', { id: t.id, title: 'x', description: 'بالذهبي', performers: [] }, c.T.ahmad);
  eq(c.ok('tsk.get', { id: t.id }, c.T.ahmad).task.performers.length, 2);
  // التعديل بلا ذكر المحور والمنفّذين يبقيهما
  c.ok('tsk.save', { id: t.id, title: 'تصميم الدعوة الرسمية', assigneeId: c.U.ahmad }, c.T.sara);
  const kept = c.ok('tsk.get', { id: t.id }, c.T.sara).task;
  eq([kept.sectionName, kept.performers.length], ['الدعوات', 2]);
  // حذف الخارجي والمحور لا يحذف المهمة
  c.ok('tsk.plan.person.remove', { id: atef }, c.T.sara);
  c.ok('tsk.plan.section.remove', { id: s2 }, c.T.sara);
  const after = c.ok('tsk.get', { id: t.id }, c.T.sara).task;
  eq([after.sectionName, after.performers.map((p) => p.name)], ['', ['أحمد']]);
  truthy(c.fail('tsk.plan.save', { id, name: 'الحفل', memberIds: [] }, c.T.sara).message.includes('مفتوحة'), 'an owner of open work stays');
});

test('plans: done is direct by default, and reviewed when the plan asks for it', () => {
  const c = setup();
  const id = c.plan();
  const t = c.ok('tsk.save', { planId: id, title: 'تجهيز القاعة', assigneeId: c.U.ahmad }, c.T.sara);
  const done = c.ok('tsk.status', { id: t.id, status: 'done' }, c.T.ahmad);
  eq([done.status, done.review], ['done', false]);
  eq(c.ok('tsk.status', { id: t.id, status: 'doing' }, c.T.ahmad).status, 'doing', 'the owner reopens a mistaken tick');
  c.ok('tsk.plan.save', { id, name: 'الحفل الختامي', review: true }, c.T.sara);
  eq(c.ok('tsk.status', { id: t.id, status: 'done' }, c.T.ahmad).status, 'review');
  truthy(c.ok('inbox.list', {}, c.T.sara).some((x) => x.kind === 'tsk.review'));
  c.ok('inbox.decide', { kind: 'tsk.review', id: t.id, approve: true }, c.T.sara);
  eq(c.fail('tsk.status', { id: t.id, status: 'doing' }, c.T.ahmad).code, 'FORBIDDEN');
});

test('plans: weekly follow-up runs Sunday to Saturday inside the plan dates', () => {
  const c = setup();
  const id = c.plan();
  const t = c.ok('tsk.save', { planId: id, title: 'مقابلة + فيديو', assigneeId: c.U.ahmad }, c.T.sara);
  let g = c.ok('tsk.plan.get', { id }, c.T.sara);
  eq(g.weeks.map((w) => [w.from, w.to]), [['2026-12-06', '2026-12-12'], ['2026-12-13', '2026-12-19'], ['2026-12-20', '2026-12-26'], ['2026-12-27', '2026-12-31']]);
  c.ok('tsk.plan.slot', { taskId: t.id, week: '2026-12-06', state: 'planned' }, c.T.ahmad);
  c.ok('tsk.plan.slot', { taskId: t.id, week: '2026-12-13', state: 'planned' }, c.T.sara);
  c.ok('tsk.plan.slot', { taskId: t.id, week: '2026-12-13', state: 'done' }, c.T.sara);
  g = c.ok('tsk.plan.get', { id }, c.T.ahmad);
  eq(g.slots.map((s) => [s.week, s.state, s.late]).sort(), [['2026-12-06', 'planned', false], ['2026-12-13', 'done', false]]);
  c.clock.set('2026-12-15T05:00:00Z');
  const later = c.ok('auth.login', { username: 'ahmad', password: 'pass12345' }).token;
  g = c.ok('tsk.plan.get', { id }, later);
  eq(g.slots.find((s) => s.week === '2026-12-06').late, true, 'the week ended and it was not done');
  c.ok('tsk.plan.slot', { taskId: t.id, week: '2026-12-06', state: '' }, later);
  eq(c.ok('tsk.plan.get', { id }, later).slots.length, 1);
  truthy(c.fail('tsk.plan.slot', { taskId: t.id, week: '2027-01-03', state: 'done' }, later).message.includes('خارج'));
});

test('plans: progress, per-performer numbers, filtering and removal', () => {
  const c = setup();
  const id = c.plan();
  const k = c.ok('tsk.plan.person.save', { planId: id, name: 'خالد الصفران' }, c.T.sara).id;
  const a = c.ok('tsk.save', { planId: id, title: 'شراء الهدايا', performers: [k], dueDate: '2026-11-01' }, c.T.sara);
  const b = c.ok('tsk.save', { planId: id, title: 'الدعوات', performers: [k] }, c.T.sara);
  c.ok('tsk.save', { title: 'مهمة خارج الخطط' }, c.T.sara);
  c.ok('tsk.status', { id: b.id, status: 'done' }, c.T.sara);
  const g = c.ok('tsk.plan.get', { id }, c.T.sara);
  eq([g.plan.stats.total, g.plan.stats.done, g.plan.stats.overdue, g.plan.stats.progress], [2, 1, 1, 50]);
  const person = g.people.find((p) => p.id === k);
  eq([person.total, person.done, person.overdue], [2, 1, 1]);
  eq(c.ok('tsk.list', { view: 'created', planId: id }, c.T.sara).length, 2);
  eq(c.ok('tsk.lookups', {}, c.T.ahmad).plans.map((p) => p.id), [id]);
  eq(c.fail('tsk.plan.remove', { id }, c.T.sara).code, 'FORBIDDEN');
  truthy(c.fail('tsk.plan.remove', { id }, c.T.huda).message.includes('أرشف'));
  c.ok('tsk.plan.save', { id, name: 'الحفل الختامي', archived: true }, c.T.sara);
  truthy(c.fail('tsk.save', { planId: id, title: 'x' }, c.T.sara).message.includes('مؤرشفة'));
  c.ok('tsk.remove', { id: a.id }, c.T.huda);
  c.ok('tsk.remove', { id: b.id }, c.T.huda);
  eq(c.ok('tsk.plan.remove', { id }, c.T.huda), true);
});

test('plans: a new member is notified', () => {
  const c = setup();
  c.plan();
  const n = c.ok('notify.list', {}, c.T.ahmad);
  truthy(JSON.stringify(n).includes('إلى خطة عمل'), 'ahmad was told about the plan');
});
