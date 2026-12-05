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
