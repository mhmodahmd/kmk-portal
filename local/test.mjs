/** اختبارات خاصة بالخادم المحلي: node local/test.mjs (والمشتركة: node server/test/run.mjs --sqlite) */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createRuntime } from './runtime.mjs';

const ADMIN = { username: 'admin', fullName: 'مدير النظام', password: 'admin1234', companyName: 'شركة' };
const req = (rt, action, payload = {}, token = '') => rt.handle({ action, payload, token, v: '9.9.9' });

test('البيانات تبقى بعد إعادة التشغيل، والأعمدة الجديدة تُضاف دون فقد', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kmk-'));
  const file = join(dir, 'a.sqlite');
  try {
    let rt = createRuntime({ file });
    const setup = req(rt, 'auth.setup', ADMIN);
    assert.ok(setup.ok);
    rt.store.sql.exec('ALTER TABLE "core.Users" DROP COLUMN "phone"'); // قاعدة من إصدار أقدم
    rt.close();
    rt = createRuntime({ file });
    assert.equal(req(rt, 'system.status').data.needsSetup, false);
    assert.ok(req(rt, 'auth.login', { username: 'admin', password: 'admin1234' }).ok);
    assert.equal(rt.srv.Db.all('core', 'Users')[0].phone, '');
    rt.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('الخطأ غير المتوقع يلغي كل ما كتبه الطلب، وخطأ المستخدم لا يلغيه', () => {
  const rt = createRuntime();
  const token = req(rt, 'auth.setup', ADMIN).data.token;
  const { Db, Hr } = rt.srv;
  const before = Db.all('hr', 'Shifts').length;
  const audit = Hr.routes_;
  Hr.routes_ = () => ({
    ...audit.call(Hr),
    'x.crash': { fn() { Db.insert('hr', 'Shifts', { name: 'س' }); Db.nextSerial('T-1'); throw new Error('boom'); } },
    'x.user': { fn() { Db.insert('hr', 'Shifts', { name: 'ص' }); throw rt.srv.appError('رسالة'); } }
  });
  assert.equal(req(rt, 'x.crash', {}, token).error.code, 'INTERNAL');
  assert.equal(Db.all('hr', 'Shifts').length, before);
  assert.equal(Db.nextSerial('T-1'), 'T-1-0001');
  assert.equal(req(rt, 'x.user', {}, token).error.code, 'BAD_REQUEST');
  assert.equal(Db.all('hr', 'Shifts').length, before + 1);
  rt.close();
});

test('قفل الحساب يعمل رغم المعاملات (المحاولات الخاطئة تُحفظ)', () => {
  const rt = createRuntime();
  req(rt, 'auth.setup', ADMIN);
  for (let i = 0; i < 5; i++) assert.equal(req(rt, 'auth.login', { username: 'admin', password: 'wrong-pass' }).ok, false);
  assert.equal(req(rt, 'auth.login', { username: 'admin', password: 'admin1234' }).ok, false);
  rt.close();
});
