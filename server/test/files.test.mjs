import { eq, test, truthy } from './harness.mjs';
import { company, at, SUN } from './phase1.test.mjs';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n').toString('base64');

function setup() {
  const c = company(at(SUN, '07:00'));
  const users = c.ok('users.list', {}, c.A).users;
  const id = (u) => users.find((x) => x.username === u).id;
  c.ok('users.setRoles', { id: id('huda'), roles: { custody: 'accountant' } }, c.A);
  c.ok('users.setRoles', { id: id('ahmad'), roles: { custody: 'holder' } }, c.A);
  const cu = c.ok('cus.open', { employeeId: c.emp.ahmad.id, amount: '100' }, c.T.huda);
  return { ...c, cu };
}

test('attachments on Drive: upload, view, block when closed, delete', () => {
  const c = setup();
  eq(c.ok('cus.lookups', {}, c.T.ahmad).drive, true);
  // سند الصرف الموقّع ورقياً يُرفع ملفاً فتنتقل العهدة إلى «جاري الصرف»
  eq(c.fail('cus.signed.upload', { kind: 'voucher', id: c.cu.openVoucherId, fileName: 'x.exe', mimeType: 'application/x-msdownload', data: Buffer.from('MZ program, not a picture').toString('base64') }, c.T.huda).message.includes('غير مسموح'), true);
  c.ok('cus.signed.upload', { kind: 'voucher', id: c.cu.openVoucherId, fileName: 'pv.png', mimeType: 'image/png', data: PNG }, c.T.huda);
  const d = c.ok('cus.get', { id: c.cu.id }, c.T.ahmad);
  eq([d.custody.stage, d.vouchers[0].hasSignedFile], ['disbursing', true]);
  eq(c.ok('cus.signed.content', { kind: 'voucher', id: c.cu.openVoucherId }, c.T.ahmad).data, PNG);
  c.ok('cus.confirmReceipt', { id: c.cu.id }, c.T.ahmad);

  const saved = c.ok('cus.expense.save', { custodyId: c.cu.id, date: SUN, amount: '12', description: 'ورق', category: 'أدوات ومعدات مكتبية' }, c.T.ahmad);
  truthy(saved.expenseId, 'saving returns the item id so the dialog can upload its attachments');
  const e = c.ok('cus.get', { id: c.cu.id }, c.T.ahmad).expenses[0];
  const a = c.ok('cus.attachment.upload', { expenseId: e.id, fileName: 'فاتورة.png', mimeType: 'image/png', data: 'data:image/png;base64,' + PNG }, c.T.ahmad);
  eq(a.fileName, c.cu.id + '_1_فاتورة.png');
  eq(c.ok('cus.attachment.content', { id: a.id }, c.T.huda).data, PNG);
  eq(c.fail('cus.attachment.content', { id: a.id }, c.T.sara).code, 'FORBIDDEN', 'no custody role');

  // البند صار له مرفق، فيُقبل طلب الإقفال بلا سبب
  c.ok('cus.requestClose', { id: c.cu.id }, c.T.ahmad);
  eq(c.fail('cus.attachment.upload', { expenseId: e.id, fileName: 'b.png', mimeType: 'image/png', data: PNG }, c.T.ahmad).message.includes('الاعتماد'), true);
  c.ok('cus.approve', { id: c.cu.id, settlementMethod: 'carry' }, c.T.huda);
  c.ok('cus.signed.upload', { kind: 'statement', id: c.cu.id, fileName: 'st.pdf', mimeType: 'application/pdf', data: PDF }, c.T.huda);
  const closed = c.ok('cus.get', { id: c.cu.id }, c.T.ahmad).custody;
  eq([closed.status, closed.hasCloseSignedFile], ['closed', true]);
  truthy(c.ok('audit.list', {}, c.A).rows.some((r) => r.action === 'attachment.upload'));
});

test('files: the type comes from the content (magic bytes); only real images and PDFs pass', () => {
  const c = setup();
  const up = (fileName, mimeType, data) => c.call('cus.signed.upload', { kind: 'voucher', id: c.cu.openVoucherId, fileName, mimeType, data }, c.T.huda);
  const JUNK = Buffer.from('MZ   this is not an image at all').toString('base64');
  eq(up('a.png', 'image/png', JUNK).error.message, 'محتوى الملف لا يطابق نوعه المعلن (PNG).');
  eq(up('a.pdf', 'application/pdf', JUNK).error.message, 'محتوى الملف لا يطابق نوعه المعلن (PDF).');
  truthy(up('a.exe', 'application/x-msdownload', JUNK).error.message.includes('غير مسموح'));
  truthy(up('a.pdf', 'application/pdf', PDF).ok, 'a real PDF is accepted');
  // ما ترسله الجوالات: نوع غير قياسي، أو بلا نوع، أو امتداد لا يطابق المحتوى
  truthy(up('IMG_1.jpg', 'image/jpg', PNG).ok, 'image/jpg alias');
  truthy(up('IMG_2.jpg', '', PNG).ok, 'no declared type');
  truthy(up('IMG_3.jpg', 'image/jpeg', PNG).ok, 'a PNG named .jpg');
  truthy(up('scan.pdf', 'application/octet-stream', PDF).ok, 'a PDF declared as octet-stream');
  const LEAD = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF, 0x0A]), Buffer.from(PDF, 'base64')]).toString('base64');
  truthy(up('scan2.pdf', 'application/pdf', LEAD).ok, 'a PDF with bytes before its header');
  const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(16)]).toString('base64');
  truthy(up('v.heic', 'image/heic', MP4).error.message.includes('لا يطابق'), 'an MP4 is not a HEIC photo');
  const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(16)]).toString('base64');
  truthy(up('p.heic', '', HEIC).ok, 'a HEIC photo without a declared type');
});

test('files: a custody migrated with a folder of the old system (shared read-only) still takes attachments', () => {
  const c = setup();
  c.ok('cus.markSigned', { kind: 'voucher', id: c.cu.openVoucherId }, c.T.huda);
  c.ok('cus.confirmReceipt', { id: c.cu.id }, c.T.ahmad);
  // مجلد في حساب النظام السابق: يُفتح للقراءة، والكتابة فيه ممنوعة
  const old = c.gas.globals.DriveApp.createFolder('NTH-2025-010 — من النظام السابق');
  old._setReadOnly(true);
  c.srv.Db.update('custody', 'Custodies', c.cu.id, { driveFolderId: old.getId() });
  const saved = c.ok('cus.expense.save', { custodyId: c.cu.id, date: SUN, amount: '31.456', description: 'اشتراك كلود', category: 'أدوات ومعدات مكتبية' }, c.T.ahmad);
  const r = c.call('cus.attachment.upload', { expenseId: saved.expenseId, fileName: 'كلود 11.pdf', mimeType: 'application/pdf', data: PDF }, c.T.ahmad);
  truthy(r.ok, 'uploaded: ' + JSON.stringify(r.error || ''));
  const now = c.srv.Db.get('custody', 'Custodies', c.cu.id).driveFolderId;
  truthy(now && now !== old.getId(), 'moved to a folder inside the portal');
  // المرة التالية تستخدم المجلد الجديد نفسه
  c.ok('cus.attachment.upload', { expenseId: saved.expenseId, fileName: 'ثانية.pdf', mimeType: 'application/pdf', data: PDF }, c.T.ahmad);
  eq(c.srv.Db.get('custody', 'Custodies', c.cu.id).driveFolderId, now);
});

test('files: voucher attachments — the requester attaches the invoice, the chain approver opens it without a custody role', () => {
  const c = setup();
  const users = c.ok('users.list', {}, c.A).users;
  const sara = users.find((x) => x.username === 'sara').id;
  // مدير الشركة سارة بلا دور في العهد، وسلسلة السندات تمر بها
  c.ok('settings.update', { company: { name: 'كي ام كي', managerUserId: sara } }, c.A);
  const tpl = c.ok('wf.template.save', { module: 'system', name: 'السندات', steps: [{ name: 'مدير الشركة', kind: 'approve', assignee: { type: 'company_manager' } }] }, c.A).find((t) => t.name === 'السندات');
  c.ok('wf.binding.save', { requestType: 'cus.voucher', templateId: tpl.id }, c.A);

  const v = c.ok('cus.voucher.request', { type: 'payment', partyName: 'مكتبة الشرق', amount: '25', reason: 'قرطاسية', paymentMethod: 'cash' }, c.T.ahmad);
  const up = (tok, voucherId, fileName = 'فاتورة.pdf') => c.call('cus.voucher.attachment.upload', { voucherId, fileName, mimeType: 'application/pdf', data: PDF }, tok);
  const a = up(c.T.ahmad, v.id);
  truthy(a.ok, 'the requester attaches: ' + JSON.stringify(a.error || ''));
  const second = up(c.T.ahmad, v.id, 'عرض سعر.pdf').data;
  let row = c.ok('cus.voucher.list', {}, c.T.ahmad).find((x) => x.id === v.id);
  eq([row.attachments.length, row.canAttach], [2, true]);
  c.ok('cus.attachment.delete', { id: second.id }, c.T.ahmad);
  eq(c.ok('cus.voucher.list', {}, c.T.huda).find((x) => x.id === v.id).attachments.length, 1, 'the accountant sees it');
  eq(c.ok('cus.attachment.content', { id: a.data.id }, c.T.huda).data, PDF);

  // المحاسب يعتمد فيبدأ السند سلسلته، وسارة تفتح الفاتورة من صفحة السلسلة
  c.ok('cus.voucher.approve', { id: v.id }, c.T.huda);
  const inst = c.ok('cus.voucher.list', {}, c.T.huda).find((x) => x.id === v.id).chain.wf.instanceId;
  const page = c.ok('wf.get', { instanceId: inst }, c.T.sara);
  eq(page.entity.files.map((f) => f.fileName), [a.data.fileName]);
  eq(c.ok('wf.file', { instanceId: inst, id: a.data.id }, c.T.sara).data, PDF);
  eq(c.fail('cus.attachment.content', { id: a.data.id }, c.T.sara).code, 'FORBIDDEN', 'not through the custody module');
  eq(c.fail('wf.file', { instanceId: inst, id: 'nope' }, c.T.sara).code, 'NOT_FOUND');

  // الملغي لا تُضاف له مرفقات
  const v2 = c.ok('cus.voucher.request', { type: 'receipt', partyName: 'عميل', amount: '5', reason: 'استرداد', paymentMethod: 'cash' }, c.T.ahmad);
  c.ok('cus.voucher.cancel', { id: v2.id }, c.T.ahmad);
  truthy(up(c.T.ahmad, v2.id).error.message.includes('ملغي'));
});

test('vouchers: a receipt the requester pays himself carries his name and his signature as the payer', () => {
  const c = setup();
  const SIG = 'data:image/png;base64,' + PNG;
  c.ok('cus.signature.save', { data: SIG }, c.T.ahmad);
  const v = c.ok('cus.voucher.request', { type: 'receipt', payerIsMe: true, partyName: 'أي اسم', amount: '7.5', reason: 'رد سلفة', paymentMethod: 'cash' }, c.T.ahmad);
  eq([v.partyName, v.payerIsRequester, v.status], [c.emp.ahmad.fullName, true, 'requested'], 'his own name, still waiting for the accountant');
  c.ok('cus.voucher.approve', { id: v.id }, c.T.huda);
  const doc = c.ok('cus.voucher.get', { id: v.id }, c.T.ahmad);
  eq(doc.signs.map((s) => s.label), ['الدافع', 'المحاسب', 'المدير'], 'no separate requester box');
  eq(doc.signs[0].image, SIG);
  // سند الصرف لا يتأثر بالخيار
  const p = c.ok('cus.voucher.request', { type: 'payment', payerIsMe: true, partyName: 'مكتبة', amount: '3', reason: 'ورق', paymentMethod: 'cash' }, c.T.ahmad);
  eq([p.partyName, p.payerIsRequester], ['مكتبة', false]);
});
