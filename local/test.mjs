/** اختبارات خاصة بالخادم المحلي: node local/test.mjs (والمشتركة: node server/test/run.mjs --sqlite) */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createClock } from '../server/test/gas-emulator.js';
import { createJobs } from './jobs.mjs';
import { createMail } from './mail.mjs';
import { buildMessage } from './smtp.mjs';
import { createTestRuntime as createRuntime } from './testing.mjs';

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

// ───────── الملفات ─────────
const filesOf = (dir) => readdirSync(dir, { recursive: true }).filter((n) => /[0-9a-f]{32}$/.test(n)).length;

test('الملفات على القرص: طلب أُلغي لا يترك ملفاً، والسلة تُفرَّغ بعد 30 يوماً', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kmk-'));
  const clock = createClock();
  try {
    const rt = createRuntime({ filesDir: dir, clock });
    const root = () => rt.drive.DriveApp.getRootFolder();
    const blob = () => rt.gas.globals.Utilities.newBlob(Buffer.from('مرحبا'), 'text/plain', 'a.txt');
    assert.throws(() => rt.job(() => { root().createFile(blob()); throw new Error('boom'); }));
    assert.equal(filesOf(dir), 0);
    const f = rt.job(() => root().createFile(blob()));
    assert.equal(f.getBlob().getDataAsString(), 'مرحبا');
    f.setTrashed(true);
    assert.equal(rt.drive.purge(), 0);
    assert.equal(filesOf(dir), 1);
    clock.advance(31 * 86400000);
    assert.equal(rt.drive.purge(), 1);
    assert.equal(filesOf(dir), 0);
    rt.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ───────── البريد ─────────
/** خادم SMTP وهمي. reply(line) تعيد رداً بديلاً أو undefined */
async function fakeSmtp(reply = () => undefined) {
  const got = [];
  const srv = net.createServer((s) => {
    let data = null, buf = '';
    s.on('error', () => {});
    s.write('220 ready\r\n');
    s.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\r\n')) >= 0;) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (data !== null) {
          if (line !== '.') { data += line + '\n'; continue; }
          got.push(data); data = null;
          const r = reply('.');
          if (r === 'drop') { s.destroy(); return; }
          s.write(r || '250 ok\r\n');
          continue;
        }
        const r = reply(line);
        if (r) { s.write(r); continue; }
        if (line === 'DATA') { data = ''; s.write('354 go\r\n'); } else if (line.startsWith('EHLO')) s.write('250-fake\r\n250 AUTH PLAIN\r\n');
        else if (line.startsWith('AUTH')) s.write('235 ok\r\n'); else if (line === 'QUIT') s.end('221 bye\r\n'); else s.write('250 ok\r\n');
      }
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { got, account: { host: '127.0.0.1', port: srv.address().port, secure: false, user: 'kmk@example.com', pass: 'x' }, close: () => srv.close() };
}
const withMail = (account, opts = {}) => createRuntime({ mail: (store, now) => createMail({ store, account, now, log() {}, ...opts }), ...opts.rt });
const MSG = { to: 'sara@example.com', name: 'كي ام كي', subject: 'تذكير بموعد تجديد الاشتراك السنوي لمركز الفروانية لتحفيظ القرآن', body: '.سطر يبدأ بنقطة', htmlBody: '<p>مرحبا</p>' };

test('البريد: يُرسل بالعربية سليماً، ثم يُمسح العنوان والنص من القاعدة', async () => {
  const s = await fakeSmtp(), rt = withMail(s.account);
  rt.mail.MailApp.sendEmail(MSG);
  assert.equal(await rt.mail.flush(), 1);
  const raw = s.got[0];
  const subject = [...raw.match(/Subject: ([\s\S]*?)\nDate/)[1].matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((m) => Buffer.from(m[1], 'base64').toString()).join('');
  assert.equal(subject, MSG.subject);
  assert.match(raw, /To: <sara@example.com>/);
  assert.ok(raw.includes(Buffer.from(MSG.body).toString('base64')));
  assert.deepEqual({ ...rt.store.stmt('SELECT state, msg FROM _outbox').get() }, { state: 'sent', msg: '' });
  rt.close(); s.close();
});

test('البريد: النسخة التجريبية ترسل إلى صاحب الحساب فقط', async () => {
  const s = await fakeSmtp(), rt = withMail(s.account, { trial: true });
  rt.mail.MailApp.sendEmail(MSG);
  await rt.mail.flush();
  assert.match(s.got[0], /To: <kmk@example.com>/);
  assert.ok(!s.got[0].includes('sara@'));
  rt.close(); s.close();
});

test('البريد: العطل المؤقت يُعاد، والرفض النهائي وما لا نعرف هل وصل لا يُكرَّر، ولا حقن ترويسات', async () => {
  const clock = createClock();
  let mode = '451 later\r\n';
  const s = await fakeSmtp((l) => (l === '.' ? (mode === 'drop' ? 'drop' : undefined) : l.startsWith('RCPT') && mode !== 'drop' ? mode : undefined));
  const rt = withMail(s.account, { rt: { clock } });
  const state = () => rt.store.stmt('SELECT state, tries FROM _outbox ORDER BY id DESC').get();
  rt.mail.MailApp.sendEmail(MSG);
  assert.equal(await rt.mail.flush(), 0);
  assert.deepEqual({ ...state() }, { state: 'wait', tries: 1 });
  mode = undefined;
  assert.equal(await rt.mail.flush(), 0, 'قبل موعد الإعادة');
  clock.advance(2 * 60000);
  assert.equal(await rt.mail.flush(), 1);
  mode = '550 no such user\r\n';
  rt.mail.MailApp.sendEmail(MSG); await rt.mail.flush();
  assert.equal(state().state, 'failed');
  mode = 'drop';
  rt.mail.MailApp.sendEmail(MSG); await rt.mail.flush();
  assert.equal(state().state, 'failed');
  const before = s.got.length;
  rt.mail.MailApp.sendEmail({ ...MSG, to: 'a@b.com>\r\nRCPT TO:<x@y.com' }); await rt.mail.flush();
  assert.equal(state().state, 'failed');
  assert.equal(s.got.length, before);
  assert.ok(!/\nBcc:/i.test(buildMessage({ from: 'a@b.c', to: 'd@e.f', name: 'x\r\nBcc: z@z.z', subject: 's\r\nBcc: z@z.z', body: '' })));
  rt.close(); s.close();
});

test('بلا حساب بريد: البوابة تعمل ولا تصفّ رسائل', () => {
  const rt = withMail(null);
  assert.equal(rt.srv.Notify.mailAvailable_(), false);
  rt.close();
});

// ───────── المهام الزمنية ─────────
test('المهام: كل مهمة في موعدها، وما فات والجهاز مطفأ يُنفَّذ مرة واحدة', () => {
  const clock = createClock();
  clock.set('2026-12-14T23:00:00Z'); // 2 فجراً بتوقيت الكويت
  const rt = createRuntime({ clock });
  const jobs = createJobs({ rt, now: () => clock.Date.now(), log: (m) => assert.fail(m) });
  assert.deepEqual(jobs.tick().sort(), ['processMailQueue', 'subscriberReminders'], 'اليومية تنتظر الثالثة');
  assert.deepEqual(jobs.tick(), []);
  clock.advance(61_000);
  assert.deepEqual(jobs.tick(), ['processMailQueue']);
  clock.advance(60 * 60_000);
  assert.deepEqual(jobs.tick(), ['processMailQueue', 'subscriberReminders', 'dailyMaintenance'], 'الثالثة فجراً');
  clock.advance(3 * 86400_000);
  assert.equal(jobs.tick().filter((n) => n === 'dailyMaintenance').length, 1);
  rt.close();
});
