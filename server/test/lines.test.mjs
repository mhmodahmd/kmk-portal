import { eq, test, truthy } from './harness.mjs';
import { company } from './phase1.test.mjs';

/** اليوم في الاختبارات 15/11/2026. سارة مسؤولة الخطوط، هدى مشاهدة، أحمد صاحب خط (الدور الافتراضي). */
function setup() {
  const c = company();
  const users = c.ok('users.list', {}, c.A).users;
  const uid = (u) => users.find((x) => x.username === u).id;
  c.ok('users.setRoles', { id: uid('sara'), roles: { lines: 'manager' } }, c.A);
  c.ok('users.setRoles', { id: uid('huda'), roles: { attendance: 'hr', hr: 'hr', lines: 'viewer' } }, c.A);
  const add = (extra) => c.ok('lin.line.save', { number: '99000001', payer: 'company', holderType: 'none', holderSince: '2026-09-01', ...extra }, c.T.sara).id;
  const party = () => c.ok('lin.party.save', { name: 'جمعية إحياء التراث' }, c.T.sara).id;
  const bill = (lineId, month, amount, extra = {}) => c.ok('lin.bill.save', { lineId, month, amount, ...extra }, c.T.sara).id;
  const mark = (ids, what, extra = {}) => c.ok('lin.bills.mark', { ids, what, date: '2026-11-10', method: 'transfer', ...extra }, c.T.sara);
  const view = (id) => c.ok('lin.line', { id }, c.T.sara);
  return { ...c, c, uid, add, party, bill, mark, view };
}

test('lines: roles, number rules and who pays', () => {
  const s = setup();
  eq(s.ok('lin.lookups', {}, s.T.ahmad).canView, false, 'every user has the holder role by default');
  eq(s.ok('lin.lookups', {}, s.T.ahmad).employees, [], 'a holder gets no employee list');
  ['lin.lines', 'lin.bills', 'lin.dashboard'].forEach((a) => eq(s.fail(a, {}, s.T.ahmad).code, 'FORBIDDEN', a));
  eq(s.fail('lin.line.save', { number: '99000001' }, s.T.huda).code, 'FORBIDDEN', 'a viewer cannot edit');
  eq(s.ok('lin.lines', {}, s.T.huda), []);
  s.add({ number: '+965 9900 0001', monthlyFee: '12.5' });
  eq(s.ok('lin.lines', {}, s.T.huda).map((l) => [l.number, l.monthlyFee, l.holderType, l.payer]), [['99000001', 12500, 'none', 'company']]);
  truthy(s.fail('lin.line.save', { number: '96599000001' }, s.T.sara).message.includes('مسجل'), 'the same number with the country code is a duplicate');
  truthy(s.fail('lin.line.save', { number: '1234567' }, s.T.sara).message.includes('8 أرقام'));
  truthy(s.fail('lin.line.save', { number: '99000002', payer: 'holder', payMethod: 'direct', holderType: 'none' }, s.T.sara).message.includes('موظف'));
  truthy(s.fail('lin.line.save', { number: '99000002', payer: 'party', payMethod: 'direct' }, s.T.sara).message.includes('الجهة'));
  truthy(s.fail('lin.line.save', { number: '99000002', payer: 'holder', holderType: 'employee', holderId: s.emp.ahmad.id }, s.T.sara).message.includes('طريقة الدفع'));
  truthy(s.fail('lin.line.save', { number: '99000002', holderType: 'other' }, s.T.sara).message.includes('اسم الاستخدام'));
  truthy(s.fail('lin.line.save', { number: '99000002', holderSince: '2026-12-01' }, s.T.sara).message.includes('المستقبل'));
});

test('lines: transfers keep history, and each bill keeps whoever had the line at the end of its month', () => {
  const s = setup();
  const pid = s.party();
  const id = s.add({ holderType: 'employee', holderId: s.emp.ahmad.id, payer: 'holder', payMethod: 'recover' });
  truthy(s.fail('lin.line.transfer', { id, holderType: 'employee', holderId: s.emp.ahmad.id, date: '2026-10-10' }, s.T.sara).message.includes('أصلاً'));
  truthy(s.fail('lin.line.transfer', { id, holderType: 'none', date: '2026-08-01' }, s.T.sara).message.includes('قبل'));
  truthy(s.fail('lin.line.transfer', { id, holderType: 'none', date: '2026-12-01' }, s.T.sara).message.includes('المستقبل'));
  s.ok('lin.line.transfer', { id, holderType: 'employee', holderId: s.emp.huda.id, date: '2026-10-20', note: 'تغيّر المسؤول', payer: 'party', partyId: pid, payMethod: 'direct' }, s.T.sara);
  const v = s.view(id);
  eq(v.moves.map((m) => [m.holderName, m.fromDate, m.toDate, m.payer, m.payMethod]), [
    ['هدى', '2026-10-20', '', 'party', 'direct'], ['أحمد', '2026-09-01', '2026-10-20', 'holder', 'recover']
  ]);
  eq([v.line.holderName, v.line.holderSince, v.line.payerName], ['هدى', '2026-10-20', 'جمعية إحياء التراث']);
  // سبتمبر كان مع أحمد، وأكتوبر (نُقل خلاله) على من معه آخر الشهر
  s.bill(id, '2026-09', '20');
  const oct = s.bill(id, '2026-10', '21.500');
  eq(s.view(id).bills.map((b) => [b.month, b.holderName, b.payer, b.amount]), [['2026-10', 'هدى', 'party', 21500], ['2026-09', 'أحمد', 'holder', 20000]]);
  // المسؤول يعيد فاتورة أكتوبر إلى فترة أحمد
  s.ok('lin.bill.save', { id: oct, moveId: s.view(id).moves[1].id, amount: '21.500' }, s.T.sara);
  eq(s.view(id).bills[0].holderName, 'أحمد');
  truthy(s.fail('lin.bill.save', { lineId: id, month: '2026-10', amount: '1' }, s.T.sara).message.includes('مسجلة'));
  truthy(s.fail('lin.bill.save', { lineId: id, month: '2026-12', amount: '1' }, s.T.sara).message.includes('لم يأتِ'));
  // نقل لاحق لا يغيّر الفواتير السابقة
  s.ok('lin.line.transfer', { id, holderType: 'other', holderName: 'الاستقبال', date: '2026-11-01' }, s.T.sara);
  eq(s.view(id).bills.map((b) => b.holderName), ['أحمد', 'أحمد']);
  // كل موظف يرى خطه وفواتيره فقط
  const mine = s.ok('lin.mine', {}, s.T.ahmad);
  eq([mine.lines.length, mine.bills.map((b) => b.month)], [0, ['2026-10', '2026-09']]);
  eq(s.ok('lin.mine', {}, s.T.huda).bills, []);
  eq(s.ok('lin.mine', {}, s.A), { employee: false, lines: [], bills: [] });
  eq(s.fail('lin.line', { id }, s.T.ahmad).code, 'FORBIDDEN');
});

// ملف زين مصطنع: سطر عنوان قبل رؤوس الأعمدة، ورقم حساب ثابت، ورقم مكرر، وسطر إجمالي
const FILE = [
  ['Zain Corporate Bill', '', '', ''],
  ['Account No', 'Mobile Number', 'Plan', 'Total Amount'],
  ['10000001', '96599000001', 'Red 12', '12.500'],
  ['10000001', '99000002', 'Red 20', 'KD 20.000'],
  ['10000001', '99000002', 'Roaming', '3.250'],
  ['10000001', '99000003', 'Data', '7'],
  ['10000001', '99000004', 'Data', 'n/a'],
  ['', 'الإجمالي', '', '42.750']
];

test('lines: importing the monthly Zain file detects columns, adds unknown numbers and protects settled bills', () => {
  const s = setup();
  const a = s.add({ number: '99000001', holderType: 'employee', holderId: s.emp.ahmad.id });
  s.add({ number: '99000002', holderType: 'department', holderId: s.dept.id });
  s.add({ number: '99000009' });
  eq(s.fail('lin.import.preview', { month: '2026-10', rows: FILE }, s.T.huda).code, 'FORBIDDEN');
  const pv = s.ok('lin.import.preview', { month: '2026-10', rows: FILE }, s.T.sara);
  eq([pv.numberCol, pv.amountCol, pv.rows, pv.invalid, pv.total], [1, 3, 5, 1, 42750]);
  eq(pv.columns.map((x) => x.label), ['Account No', 'Mobile Number', 'Plan', 'Total Amount']);
  eq(pv.matched.map((m) => [m.number, m.amount, m.rows, m.holderName]), [['99000001', 12500, 1, 'أحمد'], ['99000002', 23250, 2, 'التصميم']]);
  eq(pv.unmatched.map((m) => [m.number, m.amount]), [['99000003', 7000]]);
  eq(pv.missing.map((m) => m.number), ['99000009']);
  eq(s.ok('lin.bills', { month: '2026-10' }, s.T.sara).bills, [], 'preview stores nothing');

  const r = s.ok('lin.import.commit', { month: '2026-10', rows: FILE, add: ['99000003'], fileName: 'zain-oct.xlsx' }, s.T.sara);
  eq([r.added, r.updated, r.newLines, r.total, r.unmatched], [3, 0, 1, 42750, []]);
  const oct = s.ok('lin.bills', { month: '2026-10' }, s.T.sara);
  eq(oct.bills.map((b) => [b.number, b.amount, b.holderName, b.state]), [
    ['99000001', 12500, 'أحمد', 'unpaid'], ['99000002', 23250, 'التصميم', 'unpaid'], ['99000003', 7000, '', 'unpaid']
  ]);
  eq(oct.missing.map((l) => l.number), ['99000009']);

  // إعادة الاستيراد بمبالغ مختلفة: المسددة لا تتغير وغيرها يُحدَّث
  s.mark([oct.bills[0].id], 'paid');
  const changed = FILE.map((row) => row.slice());
  changed[2][3] = '99';
  changed[5][3] = '8.100';
  const again = s.ok('lin.import.commit', { month: '2026-10', rows: changed }, s.T.sara);
  eq([again.added, again.updated, again.kept], [0, 1, ['99000001']]);
  eq(s.ok('lin.bills', { month: '2026-10' }, s.T.sara).bills.map((b) => b.amount), [12500, 23250, 8100]);
  eq(s.view(a).bills.length, 1);

  // اختيار العمودين يدوياً، وملف بلا عمود مبلغ معروف
  const plain = [['99000001', '5.000'], ['99000002', '6.000']];
  eq(s.ok('lin.import.preview', { month: '2026-11', rows: plain }, s.T.sara).amountCol, 1);
  const none = s.ok('lin.import.preview', { month: '2026-11', rows: [['99000001', 'x']] }, s.T.sara);
  eq([none.amountCol, none.matched], [-1, []]);
  truthy(s.fail('lin.import.commit', { month: '2026-11', rows: [['99000001', 'x']] }, s.T.sara).message.includes('عمود المبلغ'));
  truthy(s.fail('lin.import.preview', { month: '2026-11', rows: [['a', 'b']] }, s.T.sara).message.includes('أرقام هواتف'));
  truthy(s.fail('lin.import.preview', { month: '2026-12', rows: plain }, s.T.sara).message.includes('لم يأتِ'));
});

test('lines: paid and recovered marks, locking, undo and clearing a month', () => {
  const s = setup();
  const own = s.add({ number: '99000001', holderType: 'employee', holderId: s.emp.ahmad.id, payer: 'holder', payMethod: 'recover' });
  const co = s.add({ number: '99000002' });
  const b1 = s.bill(own, '2026-10', '15');
  const b2 = s.bill(co, '2026-10', '30');
  eq(s.fail('lin.bills.mark', { ids: [b1], what: 'paid', date: '2026-11-10', method: 'salary' }, s.T.sara).code, 'BAD_REQUEST');
  truthy(s.fail('lin.bills.mark', { ids: [b1], what: 'paid', date: '2026-11-30', method: 'cash' }, s.T.sara).message.includes('المستقبل'));
  eq(s.fail('lin.bills.mark', { ids: [b1], what: 'paid', date: '2026-11-10', method: 'cash' }, s.T.huda).code, 'FORBIDDEN');
  eq(s.mark([b1, b2], 'paid'), { changed: 2, skipped: 0 });
  const states = () => s.ok('lin.bills', { month: '2026-10' }, s.T.sara).bills.map((b) => b.state);
  eq(states(), ['to_recover', 'done']);
  // التحصيل لا يخص فاتورة الشركة
  eq(s.mark([b1, b2], 'recovered', { method: 'salary' }), { changed: 1, skipped: 1 });
  eq(states(), ['done', 'done']);
  truthy(s.fail('lin.bill.save', { id: b2, amount: '31' }, s.T.sara).message.includes('ألغِ التعليم'));
  s.ok('lin.bill.save', { id: b2, amount: '30', note: 'ملاحظة' }, s.T.sara);
  truthy(s.fail('lin.bill.remove', { id: b2 }, s.T.sara).message.includes('ألغِ التعليم'));
  truthy(s.fail('lin.line.remove', { id: co }, s.T.sara).message.includes('فواتير'));
  eq(s.ok('lin.month.clear', { month: '2026-10' }, s.T.sara), { removed: 0 });
  s.mark([b2], 'paid', { undo: true });
  eq(states(), ['done', 'unpaid']);
  eq(s.ok('lin.month.clear', { month: '2026-10' }, s.T.sara), { removed: 1 });
  eq(states(), ['done']);
  // تغيير من يدفع على الخط لا يمس الفاتورة المسجلة
  s.ok('lin.line.save', { id: own, number: '99000001', payer: 'company' }, s.T.sara);
  eq(s.view(own).bills[0].payer, 'holder');
  const spare = s.add({ number: '99000005' });
  eq(s.ok('lin.line.remove', { id: spare }, s.T.sara), true);
});

test('lines: dashboard totals, who still owes, and alerts', () => {
  const s = setup();
  const pid = s.party();
  const own = s.add({ number: '99000001', holderType: 'employee', holderId: s.emp.ahmad.id, payer: 'holder', payMethod: 'recover', monthlyFee: '10' });
  const org = s.add({ number: '99000002', holderType: 'other', holderName: 'الاستقبال', payer: 'party', partyId: pid, payMethod: 'recover', commitmentEnd: '2026-12-31' });
  const co = s.add({ number: '99000003', monthlyFee: '20', commitmentEnd: '2027-06-01' });
  s.bill(own, '2026-09', '10');
  s.bill(own, '2026-10', '18');
  s.bill(org, '2026-10', '25');
  const c3 = s.bill(co, '2026-10', '21');
  s.mark([c3], 'paid');
  const d = s.ok('lin.dashboard', {}, s.T.huda);
  eq(d.month, '2026-10');
  eq([d.totals.all, d.totals.company, d.totals.holder, d.totals.party, d.previous], [64000, 21000, 18000, 25000, 10000]);
  eq(d.unpaid, { count: 3, amount: 53000 });
  eq(d.toRecover, { count: 3, amount: 53000 });
  eq(d.debtors.map((x) => [x.name, x.kind, x.amount, x.months]), [
    ['أحمد', 'holder', 28000, ['2026-09', '2026-10']], ['جمعية إحياء التراث', 'party', 25000, ['2026-10']]
  ]);
  eq(d.trend.map((t) => [t.month, t.all]).slice(-2), [['2026-09', 10000], ['2026-10', 64000]]);
  eq(d.alerts.unassigned.map((l) => l.number), ['99000003']);
  eq(d.alerts.ending.map((l) => l.number), ['99000002']);
  eq(d.alerts.high.map((b) => [b.number, b.amount]), [['99000001', 18000]]);
  eq(s.ok('lin.lookups', {}, s.T.sara).parties.map((p) => [p.name, p.lines, p.due]), [['جمعية إحياء التراث', 1, 25000]]);
  truthy(s.fail('lin.party.remove', { id: pid }, s.T.sara).message.includes('مستخدمة'));
  // جهة موقوفة لا تُختار لخط جديد، ويبقى خطها الحالي قابلاً للتعديل
  s.ok('lin.party.save', { id: pid, name: 'جمعية إحياء التراث', active: false }, s.T.sara);
  truthy(s.fail('lin.line.save', { number: '99000007', payer: 'party', partyId: pid, payMethod: 'direct' }, s.T.sara).message.includes('موقوفة'));
  s.ok('lin.line.save', { id: org, number: '99000002', payer: 'party', partyId: pid, payMethod: 'direct' }, s.T.sara);
  eq(s.ok('lin.settings.save', { contractNo: '٧٧٠', accountNo: '10000001' }, s.T.sara), { contractNo: '770', accountNo: '10000001' });
});

test('lines: the new holder is notified, and leaving is blocked while they hold a line or owe a bill', () => {
  const s = setup();
  const id = s.add({ number: '99000001', holderType: 'employee', holderId: s.emp.ahmad.id, payer: 'holder', payMethod: 'recover' });
  const titles = (t) => s.ok('notify.list', {}, t).items.filter((n) => n.module === 'lines').map((n) => [n.title, n.detail]);
  eq(titles(s.T.ahmad), [['سُلّم إليك خط هاتف', '99000001']]);
  const b = s.bill(id, '2026-10', '15');
  const emp = { ...s.emp.ahmad, status: 'terminated' };
  let err = s.fail('hr.employee.save', emp, s.A);
  eq(err.code, 'OFFBOARD_BLOCKED');
  truthy(err.message.includes('99000001') && err.message.includes('15.000'), err.message);
  s.ok('lin.line.transfer', { id, holderType: 'employee', holderId: s.emp.huda.id, date: '2026-11-15' }, s.T.sara);
  eq(titles(s.T.ahmad).map((x) => x[0]).sort(), ['سُلّم إليك خط هاتف', 'نُقل خط هاتف كان معك'].sort());
  err = s.fail('hr.employee.save', emp, s.A);
  truthy(!err.message.includes('معه خط') && err.message.includes('15.000'), err.message);
  s.mark([b], 'recovered', { method: 'salary' });
  eq(s.ok('hr.employee.save', emp, s.A).status, 'terminated');
  truthy(s.fail('lin.line.transfer', { id, holderType: 'employee', holderId: s.emp.ahmad.id, date: '2026-11-15' }, s.T.sara).message.includes('انتهت خدمته'));
});

test('lines: cancelling a line takes it off its holder', () => {
  const s = setup();
  const id = s.add({ number: '99000001', holderType: 'employee', holderId: s.emp.ahmad.id, payer: 'holder', payMethod: 'direct' });
  s.ok('lin.line.save', { id, number: '99000001', status: 'cancelled' }, s.T.sara);
  const v = s.view(id);
  eq([v.line.status, v.line.holderType, v.line.payer], ['cancelled', 'none', 'company']);
  eq(v.moves.map((m) => [m.holderType, m.toDate, m.payer]), [['none', '', 'company'], ['employee', '2026-11-15', 'holder']]);
  truthy(s.fail('lin.line.transfer', { id, holderType: 'employee', holderId: s.emp.ahmad.id, date: '2026-11-15' }, s.T.sara).message.includes('ملغى'));
  eq(s.ok('lin.mine', {}, s.T.ahmad).lines, []);
});

// سطور فاتورة PDF مصطنعة كما يرسلها المتصفح: خلايا كل سطر من اليسار، والعربي بأشكال العرض أحياناً
const lineRow = (n, total, fresh, paid, previous) => ['ﺩ.ﻙ', total, fresh, ...paid, previous, 'ﻣﺘﺼﻞ', 'ﺻﻮﺕ / ﺍﻟﻤﻔﻮﺗﺮﺓ', n, '1'];
const ZAIN_PDF = [
  ['1234567', 'ﺭﻗﻢ ﺍﻟﻌﻘﺪ:'],
  ['info@example.invalid', '2026/10/01', 'ﻓﺘﺮﺓ ﺍﻟﻔﺎﺗﻮﺭﺓ ﻣﻦ:'],
  ['2026/10/31', 'ﺇﻟﻰ:'],
  ['ﺩ.ﻙ', '40.000', '2026/09/30', 'ﺍﻟﻔﺎﺗﻮﺭﺓ ﺍﻟﺴﺎﺑﻘﺔ ﺣﺘﻰ ﺗﺎﺭﻳﺦ:'],
  ['ﺩ.ﻙ', '1,009.500', 'ﻝ ﻓﺘﺮﺓ ﺍﻟﻔﺎﺗﻮﺭﺓ :', 'ﻼ', 'ﺍﻟﻤﺒﺎﻟﻎ ﺍﻟﻤﺴﺘﺤﻘﺔ ﺧ'],
  ['ﺇﺟﻤﺎﻟﻲ ﺍﻟﻔﺎﺗﻮﺭﺓ', 'ﺍﻟﻔﺎﺗﻮﺭﺓ ﺍﻟﺠﺪﻳﺪﺓ', 'ﺍﻟﻤﺒﺎﻟﻎ ﺍﻟﻤﺪﻓﻮﻋﺔ', 'ﺍﻟﻔﺎﺗﻮﺭﺓ ﺍﻟﺴﺎﺑﻘﺔ', 'ﺍﻟﺨﻂ'],
  lineRow('99000001', '3.000', '1.500', ['0.000'], '1.500'),
  lineRow('99000002', '5.000', '5.000', ['-', '10.000'], '10.000'),
  lineRow('99000003', '1,030.000', '1,000.000', ['0.000'], '30.000'),
  lineRow('99000004', '9.000', '2.000', ['0.000'], '1.000'),
  lineRow('99000005', '0.000', '-1.000', ['0.000'], '1.000')
];

test('lines: the Zain PDF bill gives the month, the new charge per line, and warns on differences', () => {
  const s = setup();
  s.add({ number: '99000001', holderType: 'employee', holderId: s.emp.ahmad.id });
  const pv = s.ok('lin.import.preview', { format: 'zain-pdf', month: '', rows: ZAIN_PDF }, s.T.sara);
  eq(pv.month, '2026-10', 'the month comes from the bill period');
  eq(pv.matched.map((m) => [m.number, m.amount, m.holderName]), [['99000001', 1500, 'أحمد']]);
  eq(pv.unmatched.map((m) => [m.number, m.amount]), [['99000002', 5000], ['99000003', 1000000], ['99000004', 2000]], 'the new charge, not the total');
  eq([pv.rows, pv.invalid], [5, 1], 'a credit is not recorded as a bill');
  eq(pv.pdf, { contractMismatch: false, month: '2026-10', contractNo: '1234567', periodTotal: 1009500, linesTotal: 1007500, unbalanced: ['99000004'] });
  s.ok('lin.settings.save', { contractNo: '7654321' }, s.T.sara);
  eq(s.ok('lin.import.preview', { format: 'zain-pdf', rows: ZAIN_PDF }, s.T.sara).pdf.contractMismatch, true);
  const r = s.ok('lin.import.commit', { format: 'zain-pdf', rows: ZAIN_PDF, add: ['99000002'], fileName: 'bill.pdf' }, s.T.sara);
  eq([r.month, r.added, r.newLines, r.total], ['2026-10', 2, 1, 6500]);
  eq(s.ok('lin.bills', { month: '2026-10' }, s.T.sara).bills.map((b) => [b.number, b.amount]), [['99000001', 1500], ['99000002', 5000]]);
  truthy(s.fail('lin.import.preview', { format: 'zain-pdf', rows: [['ﺻﻔﺤﺔ', '1']] }, s.T.sara).message.includes('جدول خطوط'));
  const noPeriod = ZAIN_PDF.slice(5);
  truthy(s.fail('lin.import.preview', { format: 'zain-pdf', rows: noPeriod }, s.T.sara).message.includes('شهر'));
  eq(s.ok('lin.import.preview', { format: 'zain-pdf', month: '2026-09', rows: noPeriod }, s.T.sara).month, '2026-09');
});

// ملف خطوط مصطنع بورقتين: الثانية فيها طريقة الدفع
const REGISTER = [
  { name: 'Sheet1', rows: [['#', 'line #', 'المستلم'], ['1', '99000001', 'فهد']] },
  {
    name: 'طرق الدفع',
    rows: [
      ['#', 'type', 'line #', 'Package', 'SIM Serial', 'المستلم', 'الجهة', 'طريقة الدفع'],
      ['1', 'New', '99000001', '1.5', '899650000000000001', 'د سالم', 'المعرض', 'شخصي'],
      ['2', 'New', '99000002', '3', '899650000000000002', 'فهد', 'كي ام كي', 'kmk'],
      ['3', 'New', '99000003', '5', 'تم تحويله 1-2026', 'عبدالرحمن', 'المخزن الجانبي', 'صندوق الأنشطة'],
      ['4', 'New', '99000004', '10', '', 'فلان', '', 'شخصي'],
      ['5', '', '99000005', '1.5', '', '', '', ''],
      ['6', 'New', '99000006', '1.5', '', 'أحمد', '', 'شخصي'],
      ['7', 'New', '99000007', '1.5', '', 'أحمد', '', 'شخصي'],
      ['8', 'New', '99000001', '3', '', 'فهد', '', '']
    ]
  }
];

test('lines: importing the lines register assigns holders, keeps non-employees in the module, and leaves assigned lines alone', () => {
  const s = setup();
  const hire = (fullName) => s.ok('hr.employee.save', { fullName, jobTitle: 'موظف', shiftId: s.shift.id, hireDate: '2026-01-01' }, s.A);
  const salem = hire('سالم العلي');
  const fahad = hire('فهد حسن');
  hire('فهد سالم');
  const rahman = hire('عبد الرحمن ناصر');
  s.add({ number: '99000006', holderType: 'employee', holderId: s.emp.huda.id });
  s.ok('lin.import.commit', { month: '2026-10', rows: [['99000007', '4.000']], add: ['99000007'] }, s.T.sara);
  const late = s.ok('lin.lines', {}, s.T.sara).find((l) => l.number === '99000007').id;
  s.bill(late, '2026-09', '3');

  eq(s.fail('lin.register.preview', { sheets: REGISTER }, s.T.huda).code, 'FORBIDDEN');
  const pv = s.ok('lin.register.preview', { sheets: REGISTER }, s.T.sara);
  eq([pv.sheet, pv.date, pv.duplicates], ['طرق الدفع', '2026-10-01', ['99000001']]);
  eq(pv.sheets.map((x) => [x.name, x.count]), [['Sheet1', 1], ['طرق الدفع', 8]]);
  eq([pv.cols.number, pv.cols.fee, pv.cols.sim, pv.cols.holder, pv.cols.usage, pv.cols.pay], [2, 3, 4, 5, 6, 7]);
  eq(pv.items.map((x) => x.state), ['new', 'new', 'new', 'new', 'new', 'keep', 'assign']);
  const suggested = Object.fromEntries(pv.holders.map((h) => [h.key, [h.suggest.holderType, h.suggest.holderName]]));
  eq(suggested, {
    'د سالم': ['employee', 'سالم العلي'], 'فهد': ['person', 'فهد'], 'عبدالرحمن': ['employee', 'عبد الرحمن ناصر'],
    'فلان': ['person', 'فلان'], 'أحمد': ['employee', 'أحمد']
  });
  // اسم يشبه أكثر من موظف لا يُنسب لأحدهم، وتُعرض أسماؤهم للمراجعة
  eq(pv.holders.find((h) => h.key === 'فهد').similar.sort(), ['فهد حسن', 'فهد سالم']);
  eq(pv.holders.find((h) => h.key === 'فلان').similar, []);
  eq(pv.payments.map((x) => [x.key, x.count, x.suggest.payer, x.suggest.payMethod]), [
    ['شخصي', 3, 'holder', 'recover'], ['kmk', 1, 'company', ''], ['صندوق الأنشطة', 1, 'party', 'recover'], ['', 1, 'company', '']
  ]);
  eq(s.ok('lin.lines', {}, s.T.sara).length, 2, 'preview stores nothing');

  // اختيار خاطئ لا يكتب شيئاً
  const bad = { sheets: REGISTER, payments: { 'kmk': { payer: 'party', partyName: 'x', payMethod: '' } } };
  truthy(s.fail('lin.register.commit', bad, s.T.sara).message.includes('طريقة الدفع'));
  truthy(s.fail('lin.register.commit', { sheets: REGISTER, date: '2026-12-01' }, s.T.sara).message.includes('المستقبل'));
  eq(s.ok('lin.lines', {}, s.T.sara).length, 2);

  const holders = Object.fromEntries(pv.holders.map((h) => [h.key, h.suggest]));
  holders['فهد'] = { holderType: 'employee', holderId: fahad.id };
  const r = s.ok('lin.register.commit', { sheets: REGISTER, holders, fileName: 'lines.xlsx' }, s.T.sara);
  eq([r.added, r.assigned, r.bills, r.kept, r.parties, r.people], [5, 1, 1, ['99000006'], ['صندوق الأنشطة'], ['فلان']]);
  const lines = s.ok('lin.lines', {}, s.T.sara);
  eq(lines.map((l) => [l.number, l.holderName, l.payer, l.payMethod, l.payerName, l.monthlyFee, l.holderSince]), [
    ['99000001', 'سالم العلي', 'holder', 'recover', 'سالم العلي', 1500, '2026-10-01'],
    ['99000002', 'فهد حسن', 'company', '', 'الشركة', 3000, '2026-10-01'],
    ['99000003', 'عبد الرحمن ناصر', 'party', 'recover', 'صندوق الأنشطة', 5000, '2026-10-01'],
    ['99000004', 'فلان', 'holder', 'recover', 'فلان', 10000, '2026-10-01'],
    ['99000005', '', 'company', '', 'الشركة', 1500, '2026-10-01'],
    ['99000006', 'هدى', 'company', '', 'الشركة', 0, '2026-09-01'],
    ['99000007', 'أحمد', 'holder', 'recover', 'أحمد', 1500, '2026-10-01']
  ]);
  eq(lines.slice(0, 3).map((l) => [l.simNo, l.notes]), [
    ['899650000000000001', 'الجهة: المعرض'], ['899650000000000002', 'الجهة: كي ام كي'], ['', 'الجهة: المخزن الجانبي · تم تحويله 1-2026']
  ]);
  eq([salem.id, rahman.id], [lines[0].holderId, lines[2].holderId]);
  eq([lines[3].holderType, lines[3].holderTypeLabel, lines[4].holderType, lines[4].holderTypeLabel], ['person', 'من خارج الموظفين', 'none', 'بلا مستلم']);
  eq(s.ok('lin.lookups', {}, s.T.sara).people.map((p) => [p.name, p.lines]), [['فلان', 1]]);
  eq(s.ok('lin.lookups', {}, s.T.sara).employees.some((e) => e.name === 'فلان'), false, 'nobody is added to HR');
  // فاتورة أكتوبر التي سبقت معرفة صاحبها نُسبت إليه، وما قبل تاريخ التسليم بقي
  eq(s.view(late).bills.map((b) => [b.month, b.holderName, b.payer, b.payMethod]), [['2026-10', 'أحمد', 'holder', 'recover'], ['2026-09', '', 'company', '']]);
  eq(s.view(late).moves.map((m) => [m.holderName, m.fromDate, m.toDate]), [['أحمد', '2026-10-01', '']]);
  eq(s.ok('lin.mine', {}, s.T.ahmad).lines.map((l) => l.number), ['99000007']);
  eq(s.ok('notify.list', {}, s.T.ahmad).items.filter((n) => n.module === 'lines'), [], 'loading the register notifies nobody');

  // إعادة الاستيراد لا تغير شيئاً
  const again = s.ok('lin.register.commit', { sheets: REGISTER }, s.T.sara);
  eq([again.added, again.assigned, again.bills, again.kept.length], [0, 0, 0, 7]);
  eq(again.people, []);
  // المستلم المسجل يُقترح باسمه في المرة التالية ولا يُسجَّل مرتين
  const more = [{ name: 'a', rows: [['line #', 'المستلم'], ['99000008', 'فلان']] }];
  const known = s.ok('lin.register.preview', { sheets: more }, s.T.sara).holders[0].suggest;
  eq([known.holderType, !!known.holderId], ['person', true]);
  eq(s.ok('lin.register.commit', { sheets: more }, s.T.sara).people, []);
  eq(s.ok('lin.lookups', {}, s.T.sara).people.map((p) => [p.name, p.lines]), [['فلان', 2]]);
});

test('lines: a recipient from outside HR is recorded in the lines module only', () => {
  const s = setup();
  const staff = () => s.ok('lin.lookups', {}, s.T.sara).employees.length;
  const people = () => s.ok('lin.lookups', {}, s.T.sara).people;
  const before = staff();
  // رفض الحفظ لا يترك سجلاً
  truthy(s.fail('lin.line.save', { number: '99000001', holderType: 'person', holderName: 'أبو ناصر', payer: 'holder' }, s.T.sara).message.includes('طريقة الدفع'));
  truthy(s.fail('lin.line.save', { number: '99000001', holderType: 'person', payer: 'company' }, s.T.sara).message.includes('اسم مستلم الخط'));
  eq(people(), []);
  const a = s.add({ number: '99000001', holderType: 'person', holderName: 'أبو ناصر', payer: 'holder', payMethod: 'recover' });
  const b = s.add({ number: '99000002' });
  s.ok('lin.line.transfer', { id: b, holderType: 'person', holderName: 'ابو  ناصر', date: '2026-10-01' }, s.T.sara);
  eq(people().map((p) => [p.name, p.lines]), [['أبو ناصر', 2]], 'the same name is the same person');
  const pid = people()[0].id;
  truthy(s.fail('lin.line.transfer', { id: a, holderType: 'person', holderId: pid, date: '2026-11-01' }, s.T.sara).message.includes('أصلاً'));
  truthy(s.fail('lin.line.transfer', { id: a, holderType: 'person', holderName: 'أبو ناصر', date: '2026-11-01' }, s.T.sara).message.includes('أصلاً'));
  eq(staff(), before, 'HR is untouched');

  s.bill(a, '2026-10', '12');
  eq(s.view(a).bills.map((x) => [x.holderName, x.payer, x.payerName]), [['أبو ناصر', 'holder', 'أبو ناصر']]);
  eq(s.ok('lin.dashboard', {}, s.T.sara).debtors.map((x) => [x.name, x.kind, x.amount]), [['أبو ناصر', 'holder', 12000]]);
  eq(people()[0].due, 12000);

  eq(s.fail('lin.person.save', { name: 'x' }, s.T.huda).code, 'FORBIDDEN');
  truthy(s.fail('lin.person.save', { name: 'ابو ناصر' }, s.T.sara).message.includes('مسجل'));
  s.ok('lin.person.save', { id: pid, name: 'أبو ناصر العلي', phone: '99000099' }, s.T.sara);
  eq([s.view(a).line.holderName, s.view(a).bills[0].payerName], ['أبو ناصر العلي', 'أبو ناصر العلي']);
  truthy(s.fail('lin.person.remove', { id: pid }, s.T.sara).message.includes('فلا يُحذف'));
  const spare = s.ok('lin.person.save', { name: 'مستلم احتياطي' }, s.T.sara).id;
  eq(s.ok('lin.person.remove', { id: spare }, s.T.sara), true);
  // صار موظفاً: يُنقل خطه إلى ملفه ويبقى ما قبل النقل باسمه
  s.ok('lin.line.transfer', { id: a, holderType: 'employee', holderId: s.emp.ahmad.id, date: '2026-11-01' }, s.T.sara);
  eq(s.view(a).bills[0].holderName, 'أبو ناصر العلي');
});

test('lines: recording the recipient of a number later dates it back and claims its ownerless bills', () => {
  const s = setup();
  s.ok('lin.import.commit', { month: '2026-10', rows: [['99000007', '4.000']], add: ['99000007'] }, s.T.sara);
  const id = s.ok('lin.lines', {}, s.T.sara)[0].id;
  s.bill(id, '2026-08', '2');
  s.bill(id, '2026-09', '3');
  const nov = s.bill(id, '2026-11', '5');
  s.mark([nov], 'paid');
  eq([s.view(id).line.unrecorded, s.view(id).line.holderSince], [true, '2026-10-01']);
  // تاريخ الاستلام الفعلي أقدم من إضافة الخط إلى النظام
  const r = s.ok('lin.line.transfer', { id, holderType: 'employee', holderId: s.emp.ahmad.id, date: '2026-09-05', payer: 'holder', payMethod: 'recover' }, s.T.sara);
  eq(r.bills, 2);
  const v = s.view(id);
  eq([v.line.unrecorded, v.line.holderName, v.line.holderSince], [false, 'أحمد', '2026-09-05']);
  eq(v.moves.map((m) => [m.holderName, m.fromDate, m.toDate, m.payer]), [['أحمد', '2026-09-05', '', 'holder']]);
  eq(v.bills.map((b) => [b.month, b.holderName, b.payer]), [
    ['2026-11', '', 'company'], ['2026-10', 'أحمد', 'holder'], ['2026-09', 'أحمد', 'holder'], ['2026-08', '', 'company']
  ]);
  truthy(s.ok('notify.list', {}, s.T.ahmad).items.some((n) => n.title === 'سُلّم إليك خط هاتف'));
  // ما بعد أول تسجيل نقل عادي
  truthy(s.fail('lin.line.transfer', { id, holderType: 'none', date: '2026-09-01' }, s.T.sara).message.includes('قبل'));
  s.ok('lin.line.transfer', { id, holderType: 'none', date: '2026-11-01' }, s.T.sara);
  eq(s.view(id).line.unrecorded, false);
  eq(s.view(id).moves.length, 2);
});

test('lines: register columns can be changed, and a stopped party is refused before anything is written', () => {
  const s = setup();
  const pid = s.ok('lin.party.save', { name: 'صندوق الأنشطة' }, s.T.sara).id;
  s.ok('lin.party.save', { id: pid, name: 'صندوق الأنشطة', active: false }, s.T.sara);
  truthy(s.fail('lin.register.commit', { sheets: REGISTER }, s.T.sara).message.includes('موقوفة'));
  eq(s.ok('lin.lines', {}, s.T.sara), []);
  const first = s.ok('lin.register.preview', { sheets: REGISTER, sheet: 'Sheet1' }, s.T.sara);
  eq([first.sheet, first.items.length, first.cols.holder, first.cols.pay], ['Sheet1', 1, 2, -1]);
  const none = s.ok('lin.register.preview', { sheets: REGISTER, sheet: 'طرق الدفع', cols: { number: 2, holder: '', pay: '' }, date: '2026-11-01' }, s.T.sara);
  eq([none.date, none.holders, none.payments.map((x) => x.key)], ['2026-11-01', [], ['']]);
  eq([none.cols.holder, none.cols.pay, none.cols.fee], [-1, -1, 3]);
  truthy(s.fail('lin.register.preview', { sheets: [{ name: 'a', rows: [['x']] }] }, s.T.sara).message.includes('أرقام هواتف'));
});

test('lines: a partner line is paid by the company and deducted from the monthly allowance', () => {
  const s = setup();
  const pid = s.party();
  truthy(s.fail('lin.line.save', { number: '99000001', payer: 'party', partyId: pid, payMethod: 'allowance' }, s.T.sara).message.includes('المخصص'));
  const id = s.add({ number: '99000001', holderType: 'person', holderName: 'شريك تجريبي', payer: 'holder', payMethod: 'allowance' });
  const b = s.bill(id, '2026-10', '12');
  eq(s.view(id).line.payMethodLabel, 'الشركة تدفع وتخصم من المخصص');
  truthy(s.fail('lin.bills.mark', { ids: [b], what: 'paid', date: '2026-11-10', method: 'allowance' }, s.T.sara).message.includes('للتحصيل'));
  s.mark([b], 'paid');
  // سُددت لزين ولم تُخصم بعد
  eq([s.view(id).bills[0].state, s.view(id).bills[0].needsRecovery], ['to_recover', true]);
  const d = s.ok('lin.dashboard', {}, s.T.sara);
  eq([d.toRecover.amount, d.debtors.map((x) => [x.name, x.amount, x.allowance])], [12000, [['شريك تجريبي', 12000, 12000]]]);
  eq(s.ok('lin.lookups', {}, s.T.sara).people[0].due, 12000);
  eq(s.mark([b], 'recovered', { method: 'allowance' }), { changed: 1, skipped: 0 });
  eq([s.view(id).bills[0].state, s.view(id).bills[0].recoveredMethodLabel], ['done', 'خصم من المخصص الشهري']);
});

test('lines: «المخصصات» in the register means the holder, deducted from the allowance', () => {
  const s = setup();
  const sheets = [{ name: 'a', rows: [['line #', 'المستلم', 'طريقة الدفع'], ['99000001', 'شريك تجريبي', 'المخصصات'], ['99000002', '', 'المخصصات']] }];
  eq(s.ok('lin.register.preview', { sheets }, s.T.sara).payments[0].suggest, { payer: 'holder', partyName: '', payMethod: 'allowance' });
  const wrong = { sheets, payments: { 'المخصصات': { payer: 'party', partyName: 'x', payMethod: 'allowance' } } };
  truthy(s.fail('lin.register.commit', wrong, s.T.sara).message.includes('المخصص'));
  s.ok('lin.register.commit', { sheets }, s.T.sara);
  eq(s.ok('lin.lines', {}, s.T.sara).map((l) => [l.number, l.holderName, l.payer, l.payMethod]), [
    ['99000001', 'شريك تجريبي', 'holder', 'allowance'], ['99000002', '', 'company', '']
  ]);
  // استخدام باسم حر لا مخصص له: جهة تُسترد منها
  const other = [{ name: 'a', rows: [['line #', 'المستلم', 'طريقة الدفع'], ['99000003', 'المقر', 'المخصصات']] }];
  s.ok('lin.register.commit', { sheets: other, holders: { 'المقر': { holderType: 'other', holderName: 'المقر' } } }, s.T.sara);
  eq(s.ok('lin.lines', {}, s.T.sara).slice(-1).map((l) => [l.payer, l.payMethod, l.payerName]), [['party', 'recover', 'المقر']]);
});


test('lines: undoing the register removes only what it added and nobody has touched since', () => {
  const s = setup();
  // قبل الملف: جهة سجلها المسؤول، وخط بلا مستلم أضافه بيده
  s.ok('lin.party.save', { name: 'صندوق الأنشطة' }, s.T.sara);
  s.add({ number: '99000002' });
  s.clock.advance(10 * 60 * 1000);
  s.ok('lin.register.commit', { sheets: REGISTER }, s.T.sara);
  const line = (n) => s.ok('lin.lines', {}, s.T.sara).find((l) => l.number === n);
  s.clock.advance(60 * 1000);
  s.ok('lin.line.transfer', { id: line('99000006').id, holderType: 'employee', holderId: s.emp.huda.id, payer: 'company', date: '2026-11-01' }, s.T.sara);
  s.bill(line('99000007').id, '2026-10', '3');

  eq(s.fail('lin.register.undo.preview', {}, s.T.huda).code, 'FORBIDDEN');
  eq(s.fail('lin.register.undo', { expect: 4 }, s.T.huda).code, 'FORBIDDEN');
  const pv = s.ok('lin.register.undo.preview', {}, s.T.sara);
  eq(pv.lines.map((l) => l.number), ['99000001', '99000003', '99000004', '99000005']);
  // خط كان قبل الملف، وخط نُقل، وخط له فاتورة
  eq(pv.kept.map((l) => l.number), ['99000002', '99000006', '99000007']);
  // «فهد» ما زال على الخط السابق للملف، و«صندوق الأنشطة» سجله المسؤول قبله
  eq([pv.people.sort(), pv.parties], [['د سالم', 'عبدالرحمن', 'فلان'].sort(), []]);
  eq(s.ok('lin.lines', {}, s.T.sara).length, 7, 'preview removes nothing');

  truthy(s.fail('lin.register.undo', { expect: 3 }, s.T.sara).message.includes('المعاينة'));
  truthy(s.fail('lin.register.undo', {}, s.T.sara).message.includes('المعاينة'));
  eq(s.ok('lin.lines', {}, s.T.sara).length, 7);

  s.ok('lin.register.undo', { expect: 4 }, s.T.sara);
  eq(s.ok('lin.lines', {}, s.T.sara).map((l) => l.number), ['99000002', '99000006', '99000007']);
  const left = s.ok('lin.lookups', {}, s.T.sara);
  eq([left.people.map((p) => p.name).sort(), left.parties.map((p) => p.name)], [['فهد'], ['صندوق الأنشطة']]);
  truthy(s.fail('lin.register.undo', { expect: 0 }, s.T.sara).message.includes('لا خطوط'));
  const log = s.ok('audit.list', { module: 'lines' }, s.A);
  truthy(JSON.stringify(log).includes('register.undo'));

  // وبعد التراجع يُستورد الملف من جديد
  const again = s.ok('lin.register.commit', { sheets: REGISTER }, s.T.sara);
  eq([again.added, again.assigned], [4, 0]);
});

test('lines: undoing a register on an empty module leaves no lines, recipients or parties behind', () => {
  const s = setup();
  s.ok('lin.register.commit', { sheets: REGISTER }, s.T.sara);
  const pv = s.ok('lin.register.undo.preview', {}, s.T.sara);
  eq([pv.lines.length, pv.kept.length, pv.parties], [7, 0, ['صندوق الأنشطة']]);
  s.ok('lin.register.undo', { expect: 7 }, s.T.sara);
  const left = s.ok('lin.lookups', {}, s.T.sara);
  eq([s.ok('lin.lines', {}, s.T.sara), left.people, left.parties], [[], [], []]);
});
