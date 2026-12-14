/** اختبارات خاصة بالخادم المحلي: node local/test.mjs (والمشتركة: node server/test/run.mjs --sqlite) */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createClock } from '../server/test/gas-emulator.js';
import { backup, expired, restore } from './backup.mjs';
import { boot } from '../server/test/harness.mjs';
import { seedCompany } from '../server/test/seed.js';
import { pull } from './pull.mjs';
import { newKeyText, parseKey } from './crypto.mjs';
import { createHealth } from './health.mjs';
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
const filesIn = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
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

// ───────── النسخ الاحتياطي ─────────
test('النسخة المشفّرة تُسترجع كاملة بالمفتاح، ولا تُفتح بغيره، والتلف يُكتشف', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kmk-'));
  try {
    const db = join(dir, 'kmk.sqlite'), files = join(dir, 'files'), tmp = join(dir, 'tmp'), to = join(dir, 'box', 'KMK');
    mkdirSync(join(dir, 'box'));
    const keyText = newKeyText(), key = parseKey(keyText);
    const rt = createRuntime({ file: db, filesDir: files });
    assert.ok(req(rt, 'auth.setup', ADMIN).ok);
    const id = rt.job(() => rt.drive.DriveApp.getRootFolder().createFile(rt.gas.globals.Utilities.newBlob(Buffer.from('سرّي جداً'), 'text/plain', 'a.txt')).getId());
    const run = (extra = {}) => backup({ db, files, tmp, key, dirs: [to], ...extra });
    const first = run();
    assert.deepEqual([first.results[0].ok, first.results[0].newFiles], [true, 1], first.results[0].error);
    assert.equal(run({ now: new Date(Date.now() + 1000) }).results[0].newFiles, 0, 'الملف لا يُنسخ مرتين');
    const box = join(to, 'files', id.slice(0, 2), id + '.kmkfile');
    assert.ok(!readFileSync(box).includes(Buffer.from('سرّي')));

    const r = restore({ from: to, to: join(dir, 'back'), key });
    assert.deepEqual([r.files, r.missing], [1, []]);
    const again = createRuntime({ file: join(dir, 'back', 'kmk.sqlite'), filesDir: join(dir, 'back', 'files') });
    assert.ok(req(again, 'auth.login', { username: 'admin', password: 'admin1234' }).ok);
    assert.equal(again.drive.read(id).toString(), 'سرّي جداً');
    again.close();

    assert.throws(() => restore({ from: to, to: join(dir, 'x1'), key: parseKey(newKeyText()) }), /wrong key/);
    assert.throws(() => parseKey(keyText.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'))), /not correct/);
    assert.throws(() => restore({ from: to, to: join(dir, 'back'), key }), /empty/);
    const bad = readFileSync(box); bad[20] ^= 1; writeFileSync(box, bad);
    assert.throws(() => restore({ from: to, to: join(dir, 'x2'), key }), /damaged/);
    assert.match(run({ now: new Date(Date.now() + 2000) }).results[0].error, /damaged/, 'الفحص بعد النسخ يكشف التلف');

    // مكان غير موجود (قرص مفصول) يفشل وحده ولا يمنع الآخر
    const two = run({ dirs: [join(dir, 'unplugged', 'KMK'), join(dir, 'box', 'KMK2')], now: new Date(Date.now() + 3000) });
    assert.deepEqual(two.results.map((x) => x.ok), [false, true]);
    // ملف مفقود من الجهاز: النسخة تنجح مع تنبيه
    rmSync(join(files, id.slice(0, 2), id));
    const lost = run({ dirs: [join(dir, 'box', 'KMK3')] }).results[0];
    assert.equal(lost.ok, true);
    assert.match(lost.error, /missing/);
    rt.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('النسخ القديمة: تبقى 30 يوماً، وواحدة لكل شهر لسنة', () => {
  const names = [];
  for (let d = Date.parse('2025-06-01'); d <= Date.parse('2026-12-14'); d += 86400000) names.push(`kmk-${new Date(d).toISOString().slice(0, 10)}_030000.kmkdb`);
  const gone = new Set(expired(names, '2026-12-14')), kept = names.filter((n) => !gone.has(n)).map((n) => n.slice(4, 14));
  assert.equal(kept.filter((d) => d > '2026-11-14').length, 30);
  assert.deepEqual(kept.filter((d) => d <= '2026-11-14'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31']);
});

test('التنبيه: فشل النسخ يصل مدير النظام مرة في اليوم، ويسكت بعد نجاحه', () => {
  const clock = createClock();
  clock.set('2026-12-14T05:00:00Z');
  const rt = createRuntime({ clock }), now = () => clock.Date.now();
  assert.ok(req(rt, 'auth.setup', ADMIN).ok);
  const health = createHealth({ rt, dir: tmpdir(), backupDirs: ['Z:\\x'], now, free: () => 50 * 1024 ** 3 });
  createJobs({ rt, health, now });
  const good = { dir: 'Z:\\x', ok: true, error: '' }, bad = { dir: 'Z:\\x', ok: false, error: 'no drive' };
  assert.equal(health.backupDue(), true, 'أول مرة');
  health.record('n1', [good]);
  assert.equal(health.backupDue(), false);
  assert.equal(health.alert(), 0);
  clock.advance(19 * 3600_000); // 3 فجراً
  assert.equal(health.backupDue(), true);
  health.record('', [bad]);
  assert.equal(health.backupDue(), false, 'يُعاد بعد ساعة');
  clock.advance(8 * 3600_000);
  assert.equal(health.backupDue(), true);
  assert.equal(health.alert(), 1);
  assert.equal(health.alert(), 0, 'مرة في اليوم');
  const token = req(rt, 'auth.login', { username: 'admin', password: 'admin1234' }).data.token;
  assert.ok(req(rt, 'notify.list', {}, token).data.items.some((x) => x.title === 'النسخة الاحتياطية متوقفة'));
  health.record('n2', [good]);
  clock.advance(12 * 3600_000);
  assert.equal(health.alert(), 0);
  rt.close();
});

// ───────── النقل من البوابة الرسمية ─────────
test('النقل: نسخة مطابقة من Sheets وDrive، والتغيير أثناءه يُلتقط، والإعادة لا تنزّل الملفات مرتين', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kmk-'));
  let rt;
  try {
    const src = boot(); // محاكي Google
    const json = (v) => JSON.parse(JSON.stringify(v));
    await seedCompany(async (a, p, t) => json(src.ok(a, p, t)));
    const A = src.ok('auth.login', { username: 'admin', password: 'admin1234' }).token;
    const l = src.ok('cor.save', { direction: 'in', subject: 'كتاب «أول»', party: 'جهة', date: '2026-11-15' }, A), letterId = l.id || l.letter.id;
    const DOC = Buffer.from('%PDF-1.4 ملف ' + 'x'.repeat(50)).toString('base64');
    const f = src.ok('cor.file.upload', { letterId, fileName: 'a.pdf', mimeType: 'application/pdf', data: DOC }, A);
    src.gas.state.props.SUB_DATA_KEY = 'k'.repeat(40);
    src.srv.openExport();

    let files = 0, touched = false;
    const call = async (a, p) => {
      if (a === 'system.export.file') {
        files++;
        if (!touched) { touched = true; src.ok('cor.file.upload', { letterId, fileName: 'b.pdf', mimeType: 'application/pdf', data: DOC }, A); } // مستخدم يعمل أثناء النقل
      }
      return json(src.ok(a, p, A));
    };
    const open = () => createRuntime({ file: join(dir, 'kmk.sqlite'), filesDir: join(dir, 'files') });
    rt = open();
    const r = await pull({ call, rt });
    assert.deepEqual([r.ok, r.differ, r.files.total, r.files.copied, r.files.unavailable], [true, [], 2, 2, []]);
    assert.ok(r.records > 50);
    const login = req(rt, 'auth.login', { username: 'sara', password: 'pass12345' });
    assert.ok(login.ok, 'كلمات المرور تعمل كما هي');
    const T = req(rt, 'auth.login', { username: 'admin', password: 'admin1234' }).data.token;
    assert.equal(req(rt, 'cor.file.content', { id: f.id }, T).data?.data, DOC);
    assert.equal(rt.gas.globals.PropertiesService.getScriptProperties().getProperty('SUB_DATA_KEY'), 'k'.repeat(40));
    rt.close();

    files = 0;
    rt = open();
    const again = await pull({ call, rt });
    assert.deepEqual([again.ok, files], [true, 0], 'إعادة التشغيل تعيد المطابقة بلا تنزيل');
    rt.close();

    // ملف تلف على القرص يُكتشف ويُنزَّل من جديد
    const some = filesIn(join(dir, 'files'))[0];
    writeFileSync(some, 'broken');
    rt = open();
    const fixed = await pull({ call, rt });
    assert.deepEqual([fixed.ok, files], [true, 1]);
    rt.close();

    // لا يكتب فوق بيانات بوابة أخرى
    const other = createRuntime();
    assert.ok(req(other, 'auth.setup', ADMIN).ok);
    await assert.rejects(() => pull({ call, rt: other }), /another portal/);
    other.close();
  } finally { try { rt.close(); } catch { /* أُغلق */ } rmSync(dir, { recursive: true, force: true }); }
});
