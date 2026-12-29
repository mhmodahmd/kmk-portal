/**
 * صفحة القرار (docs/03): inbox.get يجمع لكل نوع ما يحتاجه صاحب القرار بالشكل نفسه، وأثر كل قرار،
 * ولا يفتحه إلا من ينتظره القرار. و inbox.decide بإجراء صريح وتسوية الإقفال.
 */
import { eq, test, truthy } from './harness.mjs';
import { company, at, SUN } from './phase1.test.mjs';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const SHAPE = ['actions', 'chain', 'createdAt', 'custody', 'facts', 'fileVia', 'files', 'highlights', 'kind', 'link', 'onBehalfOf', 'overdue', 'reason', 'reasonLabel', 'refId', 'settle', 'signLink', 'start', 'status', 'steps', 'title', 'typeLabel', 'who'];

/** هدى محاسبة وموارد بشرية، وأحمد صاحب عهدة، وسارة مديرته المباشرة بلا دور في العهد، ومدير النظام مدير الشركة */
function setup() {
  const c = company(at(SUN, '07:00'));
  const users = c.ok('users.list', {}, c.A).users;
  const uid = (u) => users.find((x) => x.username === u).id;
  const U = { sara: uid('sara'), ahmad: uid('ahmad'), huda: uid('huda'), admin: uid('admin') };
  c.ok('users.setRoles', { id: U.huda, roles: { attendance: 'hr', hr: 'hr', custody: 'accountant' } }, c.A);
  c.ok('users.setRoles', { id: U.ahmad, roles: { attendance: 'employee', hr: 'employee', custody: 'holder' } }, c.A);
  c.ok('settings.update', { company: { name: 'كي ام كي', managerUserId: U.admin } }, c.A);
  const box = (tok) => c.ok('inbox.list', {}, tok);
  const review = (tok, kind) => { const it = box(tok).find((x) => x.kind === kind); return c.ok('inbox.get', { kind, id: it.refId }, tok); };
  const bind = (type, steps) => {
    const t = c.ok('wf.template.save', { module: 'system', name: 'سلسلة ' + type, steps }, c.A).find((x) => x.name === 'سلسلة ' + type);
    c.ok('wf.binding.save', { requestType: type, templateId: t.id }, c.A);
  };
  return { ...c, U, box, review, bind };
}
const act = (r, id) => r.actions.find((a) => a.id === id);
const BOSS = { name: 'مدير الشركة', kind: 'approve', assignee: { type: 'company_manager' } };
const DIRECT = { name: 'المدير المباشر', kind: 'approve', assignee: { type: 'direct_manager' } };

/** عهدة لأحمد مستلمة وفيها بند بمرفق وبند بلا مرفق، وطُلب إقفالها */
function closing(c, amounts = ['30', '12.5']) {
  const cu = c.ok('cus.open', { employeeId: c.emp.ahmad.id, amount: '100' }, c.T.huda);
  const pv = c.ok('cus.get', { id: cu.id }, c.T.huda).custody.openVoucherId;
  c.ok('cus.markSigned', { kind: 'voucher', id: pv }, c.T.huda);
  c.ok('cus.confirmReceipt', { id: cu.id }, c.T.ahmad);
  const e = c.ok('cus.expense.save', { custodyId: cu.id, date: SUN, amount: amounts[0], description: 'ورق طباعة', category: 'أدوات ومعدات مكتبية' }, c.T.ahmad);
  const file = c.ok('cus.attachment.upload', { expenseId: e.expenseId, fileName: 'فاتورة.png', mimeType: 'image/png', data: PNG }, c.T.ahmad);
  c.ok('cus.expense.save', { custodyId: cu.id, date: SUN, amount: amounts[1], description: 'ضيافة اجتماع', category: 'ضيافة وبوفيه', noAttachmentReason: 'فاتورة ورقية' }, c.T.ahmad);
  c.ok('cus.requestClose', { id: cu.id, closeNote: 'انتهى الشهر', acknowledgeOverspend: true }, c.T.ahmad);
  return { cu, file };
}

test('approvals: a leave shows the balance after it and what each decision does', () => {
  const c = setup();
  const r = c.ok('hr.leave.request', { typeId: 'lt_annual', from: '2026-11-22', to: '2026-11-24', reason: 'سفر' }, c.T.ahmad);
  let v = c.review(c.T.sara, 'hr.leave');
  eq(Object.keys(v).sort(), SHAPE, 'one shape for every kind, nothing internal');
  eq([v.title, v.who, v.reason, v.typeLabel], ['طلب إجازة سنوية لمدة 3 أيام', { name: 'أحمد', jobTitle: 'مصمم', department: 'التصميم' }, 'سفر', 'إجازة']);
  eq(v.highlights.map((x) => x.k + '=' + x.v), ['أيام العمل=3 أيام', 'من=الأحد 22/11/2026', 'إلى=الثلاثاء 24/11/2026', 'الرصيد بعد الاعتماد=27 يوماً']);
  eq(v.actions.map((a) => a.label), ['اعتماد', 'رفض']);
  truthy(act(v, 'approve').effect.includes('الموارد البشرية'), 'the direct manager passes it to HR');
  eq(v.steps.map((s) => [s.name, s.status]), [['المدير المباشر', 'current'], ['الموارد البشرية', 'pending']]);

  // قرار المدير ثم الموارد البشرية: نهائي ويُخصم
  c.ok('inbox.decide', { kind: 'hr.leave', id: r.id, action: 'approve', note: 'موفق' }, c.T.sara);
  eq(c.fail('inbox.get', { kind: 'hr.leave', id: r.id }, c.T.sara).code, 'NOT_WAITING', 'no longer hers');
  v = c.review(c.T.huda, 'hr.leave');
  truthy(act(v, 'approve').effect.includes('تُخصم من الرصيد'));
  eq(v.facts.find((f) => f.k === 'ملاحظة المدير المباشر').v, 'موفق');
});

test('approvals: a leave beyond the balance says so and HR cannot approve it', () => {
  const c = setup();
  c.ok('hr.leave.adjust', { employeeId: c.emp.ahmad.id, typeId: 'lt_annual', year: '2026', adjustment: -28, note: 'تصفية' }, c.T.huda);
  const r = c.ok('hr.leave.request', { typeId: 'lt_annual', from: '2026-11-22', to: '2026-11-23', reason: 'سفر' }, c.T.ahmad);
  c.ok('inbox.decide', { kind: 'hr.leave', id: r.id, approve: true }, c.T.sara);
  c.ok('hr.leave.adjust', { employeeId: c.emp.ahmad.id, typeId: 'lt_annual', year: '2026', adjustment: -29, note: 'تصفية' }, c.T.huda);
  const v = c.review(c.T.huda, 'hr.leave');
  eq(v.highlights[3], { k: 'الرصيد بعد الاعتماد', v: '-1 يوم', tone: 'bad' });
  truthy(act(v, 'approve').blocked.includes('الرصيد لا يكفي'));
  truthy(c.fail('inbox.decide', { kind: 'hr.leave', id: r.id, action: 'approve' }, c.T.huda).message.includes('الرصيد لا يكفي'));
});

test('approvals: only whoever may decide can open the details', () => {
  const c = setup();
  const r = c.ok('hr.leave.request', { typeId: 'lt_annual', from: '2026-11-22', to: '2026-11-22', reason: 'موعد' }, c.T.ahmad);
  eq(c.fail('inbox.get', { kind: 'hr.leave', id: r.id }, c.T.ahmad).code, 'NOT_WAITING', 'not his own request');
  // الموارد البشرية تقرر قبل المدير المباشر من صفحة الطلبات، والطلب ليس في صندوقها
  eq(c.box(c.T.huda).length, 0);
  const v = c.ok('inbox.get', { kind: 'hr.leave', id: r.id }, c.T.huda);
  truthy(act(v, 'approve').effect.includes('معتمدة'));
  truthy(c.fail('inbox.get', { kind: 'zzz', id: r.id }, c.T.sara).message.includes('غير معروف'));
  eq(c.fail('inbox.get', { kind: 'hr.leave', id: 'nope' }, c.T.sara).code, 'NOT_WAITING');
});

test('approvals: overtime shows the month total; a correction shows now and after', () => {
  const c = setup();
  c.ok('att.record.save', { employeeId: c.emp.ahmad.id, date: '2026-11-12', inTime: '08:00', outTime: '18:30', note: 'يدوي' }, c.T.huda);
  c.ok('hr.ot.add', { employeeId: c.emp.ahmad.id, date: '2026-11-11', minutes: 60, reason: 'تسليم' }, c.T.huda);
  c.ok('hr.ot.request', { date: '2026-11-12', minutes: 150, reason: 'مشروع عاجل' }, c.T.ahmad);
  let v = c.review(c.T.sara, 'hr.ot');
  eq([v.title, v.highlights.map((x) => x.v)], ['طلب عمل إضافي لمدة ساعتين و30 دقيقة', ['ساعتان و30 دقيقة', 'الخميس 12/11/2026', 'ساعة']]);

  c.ok('att.correction.request', { date: '2026-11-12', kind: 'wrongTime', inTime: '07:30', outTime: '18:30', reason: 'دخلت قبل البصمة' }, c.T.ahmad);
  v = c.review(c.T.sara, 'att.correction');
  eq(v.highlights.map((x) => x.k + '=' + x.v), ['اليوم=الخميس 12/11/2026', 'المسجّل الآن=الحضور 08:00 ص · الانصراف 06:30 م', 'بعد الاعتماد=الحضور 07:30 ص · الانصراف 06:30 م']);
  truthy(act(v, 'approve').effect.includes('سجل حضور هذا اليوم') && !act(v, 'approve').blocked);
  // حُذف التسجيل الأصلي: لا يُعتمد
  const rec = c.srv.Db.view('attendance', 'Attendance').find((x) => x.date === '2026-11-12');
  c.ok('att.record.delete', { id: rec.id, note: 'خطأ' }, c.T.huda);
  v = c.review(c.T.sara, 'att.correction');
  truthy(act(v, 'approve').blocked.includes('التسجيل الأصلي لم يعد موجوداً'));
});

test('approvals: a task review shows its due date and checklist, opens its files, and returns it for more work', () => {
  const c = setup();
  c.ok('users.setRoles', { id: c.U.sara, roles: { tasks: 'member' } }, c.A);
  c.ok('users.setRoles', { id: c.U.ahmad, roles: { tasks: 'member' } }, c.A);
  const t = c.ok('tsk.save', { title: 'تصميم الغلاف', assigneeId: c.U.ahmad, dueDate: '2026-11-12', description: 'ثلاثة مقترحات' }, c.T.sara);
  c.ok('tsk.check.save', { taskId: t.id, text: 'المقترح الأول' }, c.T.sara);
  const f = c.ok('tsk.file.upload', { taskId: t.id, fileName: 'غلاف.png', mimeType: 'image/png', data: PNG }, c.T.ahmad);
  c.ok('tsk.status', { id: t.id, status: 'doing' }, c.T.ahmad);
  c.ok('tsk.status', { id: t.id, status: 'review' }, c.T.ahmad);
  const v = c.review(c.T.sara, 'tsk.review');
  eq([v.title, v.reasonLabel, v.reason], ['مراجعة إنجاز: تصميم الغلاف', 'وصف المهمة', 'ثلاثة مقترحات']);
  eq(v.highlights.map((x) => [x.k, x.v, x.tone || '']).slice(0, 2), [['الموعد', 'الخميس 12/11/2026', 'warn'], ['القائمة الفرعية', '0 من 1', '']]);
  eq(v.actions.map((a) => [a.id, a.label]), [['approve', 'اعتماد'], ['return', 'إعادة للتعديل']]);
  eq(c.ok(v.fileVia.action, { ...v.fileVia.payload, id: v.files[0].id }, c.T.sara).data, PNG);
  truthy(f);
  c.ok('inbox.decide', { kind: 'tsk.review', id: t.id, action: 'return', note: 'أكمل القائمة' }, c.T.sara);
  eq(c.ok('tsk.get', { id: t.id }, c.T.ahmad).task.status, 'doing');
});

test('approvals: a custody request shows the carried balance and is blocked while a custody is open', () => {
  const c = setup();
  c.ok('cus.request.create', { amount: '150', reason: 'مشتريات المعرض' }, c.T.ahmad);
  let v = c.review(c.T.huda, 'cus.request');
  eq([v.title, v.reason, v.highlights[0]], ['طلب عهدة بمبلغ 150.000 د.ك', 'مشتريات المعرض', { k: 'المبلغ المطلوب', v: '150.000 د.ك', tone: 'accent' }]);
  truthy(act(v, 'approve').effect.includes('سند صرف نقدي') && !act(v, 'approve').blocked);
  eq(act(v, 'approve').then, '/custody/vouchers', 'then sends the voucher link to the manager');
  // فُتحت له عهدة من طريق آخر: الزر مغلق بسببه
  c.ok('cus.open', { employeeId: c.emp.ahmad.id, amount: '20' }, c.T.huda);
  v = c.review(c.T.huda, 'cus.request');
  truthy(act(v, 'approve').blocked.includes('لم تُقفل'));

  // عهدة سابقة رُحّل متبقيها
  const d = setup(), { cu } = closing(d);
  d.ok('cus.approve', { id: cu.id, settlementMethod: 'carry' }, d.T.huda);
  d.ok('cus.markSigned', { kind: 'statement', id: cu.id }, d.T.huda);
  d.ok('cus.request.create', { amount: '100', reason: '' }, d.T.ahmad);
  v = d.review(d.T.huda, 'cus.request');
  eq(v.highlights.map((x) => x.v), ['100.000 د.ك', '57.500 د.ك', '157.500 د.ك']);
});

test('approvals: the accountant sees the whole custody before closing it and chooses the settlement', () => {
  const c = setup(), { cu, file } = closing(c);
  const v = c.review(c.T.huda, 'cus.close');
  eq(v.highlights.map((x) => x.k + '=' + x.v), ['المتاح=100.000 د.ك', 'المصروف=42.500 د.ك', 'المتبقي=57.500 د.ك']);
  eq(v.custody.categories.map((x) => [x.name, x.amount, x.count]), [['أدوات ومعدات مكتبية', 30000, 1], ['ضيافة وبوفيه', 12500, 1]]);
  eq(v.custody.items.map((x) => [x.description, x.amount, x.attachments.map((a) => a.id)]), [['ورق طباعة', 30000, [file.id]], ['ضيافة اجتماع', 12500, []]]);
  eq([v.reasonLabel, v.reason, v.who.name], ['ملاحظة صاحب العهدة', 'انتهى الشهر', 'أحمد']);
  eq(v.settle.methods.map((m) => m.id), ['carry', 'voucher']);
  eq([act(v, 'approve').then, act(v, 'approve').noNote], ['/custody/' + cu.id, true], 'then sends the manager link; no note is asked for because none is stored');
  truthy(c.fail('inbox.decide', { kind: 'cus.close', id: cu.id, action: 'return', note: 'x' }, c.T.huda).message.includes('ارفضه'));
  c.ok('inbox.decide', { kind: 'cus.close', id: cu.id, action: 'approve', settlementMethod: 'voucher', paymentMethod: 'transfer' }, c.T.huda);
  const g = c.ok('cus.get', { id: cu.id }, c.T.huda);
  const rv = g.vouchers.find((x) => x.id === g.custody.settlementVoucherId);
  eq([g.custody.status, g.custody.settlementMethod, rv.type, rv.amount, rv.paymentMethod], ['signing', 'voucher', 'receipt', 57500, 'transfer']);

  // بلا تسوية محددة يبقى الترحيل (نسخ الواجهة السابقة)، والتجاوز يظهر
  const d = setup(), over = closing(d, ['90', '15']);
  const o = d.review(d.T.huda, 'cus.close');
  eq(o.highlights[2], { k: 'التجاوز', v: '5.000 د.ك', tone: 'bad' });
  d.ok('inbox.decide', { kind: 'cus.close', id: over.cu.id, approve: true }, d.T.huda);
  eq(d.ok('cus.get', { id: over.cu.id }, d.T.huda).custody.settlementMethod, 'carry');
});

test('approvals: the manager in the chain sees the custody items and opens their attachments before the final close', () => {
  const c = setup();
  c.bind('cus.close', [DIRECT, BOSS]);
  c.ok('users.setRoles', { id: c.U.sara, roles: {} }, c.A);
  const { cu, file } = closing(c);
  c.ok('inbox.decide', { kind: 'cus.close', id: cu.id, action: 'approve', settlementMethod: 'carry' }, c.T.huda);
  // منشئ السلسلة المحاسبة، ومديرها المباشر غير محدد: تنتقل المرحلة إلى مدير النظام
  let v = c.review(c.A, 'wf.step');
  eq([v.title, v.who.name, v.custody.items.length], ['إقفال العهدة ' + cu.id, 'أحمد', 2]);
  eq(c.box(c.A).find((x) => x.kind === 'wf.step').who, 'أحمد', 'the holder, not the accountant who sent it');
  eq(v.actions.map((a) => a.id), ['approve', 'return', 'reject', 'ask', 'forward']);
  eq(act(v, 'approve').effect, 'ينتقل إلى المرحلة التالية: مدير الشركة (مدير النظام).');
  truthy(act(v, 'return').effect.startsWith('يعود إلى هدى'));
  // تُحال إلى سارة: ترى الكشف ومرفقاته بلا دور في العهد، ولا ترى مرفقات عهدة أخرى
  c.ok('wf.act', { instanceId: v.refId, action: 'forward', toId: c.U.sara }, c.A);
  v = c.review(c.T.sara, 'wf.step');
  eq([v.custody.items[0].attachments[0].id, v.link], [file.id, null], 'no link to a module she has no role in');
  eq(c.ok('wf.file', { ...v.fileVia.payload, id: file.id }, c.T.sara).data, PNG);
  eq(c.fail('wf.file', { ...v.fileVia.payload, id: 'other' }, c.T.sara).code, 'NOT_FOUND');
  eq(c.fail('cus.attachment.content', { id: file.id }, c.T.sara).code, 'FORBIDDEN', 'only through her chain');
  c.ok('inbox.decide', { kind: 'wf.step', id: v.refId, action: 'approve' }, c.T.sara);
  eq(c.fail('inbox.get', { kind: 'wf.step', id: v.refId }, c.T.sara).code, 'NOT_WAITING');
  v = c.review(c.A, 'wf.step');
  eq(act(v, 'approve').effect, 'هذه آخر مرحلة. تُغلق العهدة نهائياً بتوقيعك على كشف التسوية.');
  c.ok('inbox.decide', { kind: 'wf.step', id: v.refId, action: 'reject', note: 'فاتورة ناقصة' }, c.A);
  eq(c.ok('cus.get', { id: cu.id }, c.T.huda).custody.status, 'signing', 'a rejected close goes back to the accountant');
});

test('approvals: a chain step tells what approval leads to, and return-only stages have no reject', () => {
  const c = setup();
  c.bind('hr.leave', [{ ...DIRECT, onReject: 'creator' }, { ...BOSS, mode: 'any' }]);
  const r = c.ok('hr.leave.request', { typeId: 'lt_annual', from: '2026-11-22', to: '2026-11-23', reason: 'سفر' }, c.T.ahmad);
  let v = c.review(c.T.sara, 'wf.step');
  eq([v.title, v.highlights[3].v], ['طلب إجازة سنوية لمدة يومين', '28 يوماً'], 'the leave details, inside the chain');
  eq(v.actions.map((a) => a.id), ['approve', 'return', 'ask', 'forward']);
  eq([v.chain.templateName, v.chain.steps.length, v.steps], ['سلسلة hr.leave', 2, []]);
  eq(c.ok('wf.get', { instanceId: r.wfInstanceId }, c.T.sara).review.actions, v.actions, 'the chain page offers the same decision');
  eq(c.ok('wf.get', { instanceId: r.wfInstanceId }, c.T.ahmad).review, null, 'the employee only follows it');
  c.ok('wf.act', { instanceId: r.wfInstanceId, action: 'ask', note: 'متى تعود؟' }, c.T.sara);
  eq(c.fail('inbox.get', { kind: 'wf.step', id: r.wfInstanceId }, c.T.sara).code, 'NOT_WAITING', 'waits for the answer');
  c.ok('wf.act', { instanceId: r.wfInstanceId, action: 'answer', note: 'الثلاثاء' }, c.T.ahmad);
  c.ok('inbox.decide', { kind: 'wf.step', id: r.wfInstanceId, action: 'approve' }, c.T.sara);
  v = c.review(c.A, 'wf.step');
  truthy(act(v, 'approve').effect.startsWith('هذه آخر مرحلة. تصبح الإجازة معتمدة'));
  c.ok('inbox.decide', { kind: 'wf.step', id: r.wfInstanceId, action: 'reject', note: 'ضغط عمل' }, c.A);
  eq(c.ok('hr.me', {}, c.T.ahmad).leaves[0].status, 'rejected', 'an explicit reject is final');
});

test('approvals: a chain that needs everyone, or a stage beside it, says it is not the end', () => {
  const c = setup();
  c.bind('cus.request', [
    { name: 'المحاسبة', kind: 'approve', assignee: { type: 'user', id: c.U.huda } },
    { name: 'المدير المباشر', kind: 'approve', assignee: { type: 'direct_manager' }, parallel: true },
    { ...BOSS, condition: { field: 'cus.request:amount', op: 'gt', value: '500' } }
  ]);
  c.ok('cus.request.create', { amount: '80', reason: 'أدوات' }, c.T.ahmad);
  let v = c.review(c.T.huda, 'wf.step');
  eq(act(v, 'approve').effect, 'يُسجَّل قرارك، وينتظر الطلب المرحلة الموازية: المدير المباشر.');
  c.ok('inbox.decide', { kind: 'wf.step', id: v.refId, action: 'approve' }, c.T.huda);
  v = c.review(c.T.sara, 'wf.step');
  eq(act(v, 'approve').effect, 'هذه آخر مرحلة. تُفتح العهدة ويُعتمد سند صرفها مباشرة، ثم يُسلَّم المبلغ للموظف.', 'the conditional stage does not apply to 80');
  c.ok('inbox.decide', { kind: 'wf.step', id: v.refId, action: 'approve' }, c.T.sara);
  eq(c.ok('cus.home', {}, c.T.ahmad).myCustody.stage, 'disbursing', 'and that is what happened');
});

test('approvals: a voucher names who asked, warns when nothing is attached, and notices open the decision page', () => {
  const c = setup();
  const v0 = c.ok('cus.voucher.request', { type: 'payment', partyName: 'مكتبة النور', amount: '35', reason: 'طباعة كتيبات', paymentMethod: 'cash' }, c.T.ahmad);
  let v = c.review(c.T.huda, 'cus.voucher');
  eq([v.title, v.who.name, v.reasonLabel, v.reason], ['سند صرف بمبلغ 35.000 د.ك', 'أحمد', 'البيان', 'طباعة كتيبات']);
  const n = c.ok('notify.list', {}, c.T.huda).items.find((x) => x.title === 'بانتظار قرارك: طلب سند');
  eq(n.link, '/inbox/cus.voucher/' + v0.id);
  c.bind('cus.voucher', [BOSS]);
  c.ok('inbox.decide', { kind: 'cus.voucher', id: v0.id, action: 'approve' }, c.T.huda);
  v = c.review(c.A, 'wf.step');
  eq([v.who.name, v.facts.find((f) => f.k === 'اعتمده المحاسب').v], ['أحمد', 'هدى'], 'the requester, and the accountant who approved it');
  truthy(act(v, 'approve').effect.includes('سارياً'));
});

test('approvals: the manager link carries the same summary without adding past custody data', () => {
  const c = setup(), { cu } = closing(c);
  c.ok('cus.approve', { id: cu.id, settlementMethod: 'carry' }, c.T.huda);
  const link = c.ok('cus.sign.create', { kind: 'statement', id: cu.id }, c.T.huda);
  const s = c.ok('cus.sign.view', { token: link.token });
  eq([s.review.custody.items.length, s.review.fileVia, s.review.link], [2, { action: 'cus.sign.file', payload: { token: link.token } }, null]);
  eq(s.review.actions.map((a) => a.id), ['approve', 'reject']);
  truthy(act(s.review, 'approve').effect.includes('تُغلق العهدة نهائياً'));

  const d = setup();
  d.bind('cus.request', [DIRECT]);
  const r = d.ok('cus.request.create', { amount: '80', reason: 'أدوات' }, d.T.ahmad);
  const l2 = d.ok('cus.sign.create', { kind: 'request', id: r.id }, d.T.huda);
  const q = d.ok('cus.sign.view', { token: l2.token }).review;
  eq([q.highlights.length, q.steps.map((x) => x.status), q.fileVia], [1, ['current'], null]);
  truthy(act(q, 'approve').effect.startsWith('هذه آخر مرحلة.'));
});

/** بند ثانٍ بملف في عهدة هدى، وسند مستقل بملف: لا يصل إليهما رابط عهدة أحمد */
function others(c) {
  const cu = c.ok('cus.open', { employeeId: c.emp.huda.id, amount: '50' }, c.A);
  c.ok('cus.markSigned', { kind: 'voucher', id: c.ok('cus.get', { id: cu.id }, c.A).custody.openVoucherId }, c.A);
  c.ok('cus.confirmReceipt', { id: cu.id }, c.T.huda);
  const e = c.ok('cus.expense.save', { custodyId: cu.id, date: SUN, amount: '5', description: 'بريد', category: 'أخرى' }, c.T.huda);
  const foreign = c.ok('cus.attachment.upload', { expenseId: e.expenseId, fileName: 'خاص.png', mimeType: 'image/png', data: PNG }, c.T.huda);
  const v = c.ok('cus.voucher.create', { type: 'payment', partyName: 'مورد', amount: '7', reason: 'صيانة' }, c.T.huda);
  const own = c.ok('cus.voucher.attachment.upload', { voucherId: v.id, fileName: 'عرض السعر.png', mimeType: 'image/png', data: PNG }, c.T.huda);
  return { foreign, v, own };
}

test('approvals: the manager link opens the files shown on its own page and no other file', () => {
  const c = setup(), { cu, file } = closing(c), o = others(c);
  c.ok('cus.approve', { id: cu.id, settlementMethod: 'voucher', paymentMethod: 'transfer' }, c.T.huda);
  const settle = c.ok('cus.get', { id: cu.id }, c.T.huda).custody.settlementVoucherId;
  const slip = c.ok('cus.voucher.attachment.upload', { voucherId: settle, fileName: 'إيصال.png', mimeType: 'image/png', data: PNG }, c.T.huda);
  const { token } = c.ok('cus.sign.create', { kind: 'statement', id: cu.id }, c.T.huda);
  const got = c.ok('cus.sign.file', { token, id: file.id });
  eq([got.fileName.endsWith('فاتورة.png'), got.mimeType, got.data], [true, 'image/png', PNG], 'an item file, without signing in');
  truthy(c.ok('cus.sign.file', { token, id: slip.id }).fileName.endsWith('إيصال.png'), 'a file on the custody voucher');
  for (const id of [o.foreign.id, o.own.id, cu.id, '', undefined]) eq(c.fail('cus.sign.file', { token, id }).code, 'NOT_FOUND', 'not shown on this page: ' + id);

  // رابط السند لا يفتح إلا مرفقات السند
  const v = c.ok('cus.sign.create', { kind: 'voucher', id: o.v.id }, c.T.huda);
  truthy(c.ok('cus.sign.file', { token: v.token, id: o.own.id }).fileName.endsWith('عرض السعر.png'));
  for (const id of [file.id, slip.id, o.foreign.id]) eq(c.fail('cus.sign.file', { token: v.token, id }).code, 'NOT_FOUND');
  // المسار العادي يبقى لمن سجّل الدخول فقط
  eq(c.fail('cus.attachment.content', { id: file.id }).code, 'SESSION_EXPIRED');
});

test('approvals: the manager link stops opening files once it is used, replaced, expired, or no longer needed', () => {
  const c = setup(), { cu, file } = closing(c), o = others(c), png = 'data:image/png;base64,' + PNG;
  const open = (token, id = file.id) => c.fail('cus.sign.file', { token, id }).code;
  const link = (kind, id) => c.ok('cus.sign.create', { kind, id }, c.T.huda).token;
  c.ok('cus.approve', { id: cu.id, settlementMethod: 'carry' }, c.T.huda);
  eq([open('ab'.repeat(32)), open(''), open('x')], ['BAD_LINK', 'BAD_LINK', 'BAD_LINK']);

  const first = link('statement', cu.id), second = link('statement', cu.id);
  eq(open(first), 'REVOKED', 'a newer link was sent');
  c.ok('cus.sign.file', { token: second, id: file.id });
  c.ok('cus.sign.reject', { token: second, reason: 'فاتورة ناقصة' });
  eq(open(second), 'USED', 'rejected');

  const third = link('statement', cu.id);
  c.ok('cus.sign.submit', { token: third, data: png });
  eq(open(third), 'USED', 'signed');

  // اعتُمد السند ورقياً والرابط لم يُستعمل
  const idle = link('voucher', o.v.id);
  c.ok('cus.markSigned', { kind: 'voucher', id: o.v.id }, c.T.huda);
  eq(open(idle, o.own.id), 'NOT_SIGNABLE', 'settled another way');

  const v2 = c.ok('cus.voucher.create', { type: 'payment', partyName: 'مورد', amount: '9', reason: 'نقل' }, c.T.huda);
  const f2 = c.ok('cus.voucher.attachment.upload', { voucherId: v2.id, fileName: 'x.png', mimeType: 'image/png', data: PNG }, c.T.huda);
  const late = link('voucher', v2.id);
  c.ok('cus.sign.file', { token: late, id: f2.id });
  const row = c.srv.Db.view('custody', 'SignLinks').find((l) => l.status === 'open' && l.targetId === v2.id);
  c.srv.Db.update('custody', 'SignLinks', row.id, { expiresAt: new Date(new Date(row.createdAt).getTime() - 1000).toISOString() });
  eq(open(late, f2.id), 'EXPIRED');
});
