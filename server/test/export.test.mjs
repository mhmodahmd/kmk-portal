import { eq, test, truthy } from './harness.mjs';
import { company, at, SUN } from './phase1.test.mjs';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('export: closed until the owner opens it from the editor, admin only, and it closes by itself', () => {
  const c = company(at(SUN, '07:00'));
  eq(c.fail('system.export.start', {}, c.A).code, 'EXPORT_CLOSED');
  c.srv.openExport();
  ['start', 'summary', 'rows', 'file'].forEach((a) => eq(c.fail('system.export.' + a, { db: 'core', table: 'Users' }, c.T.sara).code, 'FORBIDDEN'));
  const s = c.ok('system.export.start', {}, c.A);
  truthy(s.dbs.includes('core') && s.dbs.includes('hr'));
  eq(Object.keys(s.props).filter((k) => !['DEVICE_SECRET', 'PLT_BUYER_SECRET', 'SUB_DATA_KEY', 'WEB_ORIGINS'].includes(k)), []);
  truthy(JSON.stringify(c.ok('audit.list', { module: 'system' }, c.A)).includes('data.export'));
  c.srv.closeExport();
  eq(c.fail('system.export.summary', { db: 'core' }, c.A).code, 'EXPORT_CLOSED');
  c.srv.openExport();
  c.clock.advance(3 * 3600000 + 1000);
  eq(c.fail('system.export.summary', { db: 'core' }, c.A).code, 'EXPORT_CLOSED');
});

test('export: summaries match the rows; files only through the record that points to them', () => {
  const c = company(at(SUN, '07:00'));
  const l = c.ok('cor.save', { direction: 'in', subject: 'كتاب', party: 'جهة', date: SUN }, c.A);
  const id = l.id || l.letter.id;
  const f = c.ok('cor.file.upload', { letterId: id, fileName: 'a.png', mimeType: 'image/png', data: PNG }, c.A);
  c.srv.openExport();
  const sum = c.ok('system.export.summary', { db: 'hr' }, c.A), page = c.ok('system.export.rows', { db: 'core', table: 'Employees' }, c.A);
  truthy(sum);
  eq(page.total, page.rows.length);
  eq(page.hash, c.ok('system.export.summary', { db: 'core' }, c.A).Employees.hash);
  const x = c.ok('system.export.file', { db: 'correspondence', table: 'LetterFiles', id: f.id, col: 'driveFileId' }, c.A);
  eq([x.data, x.mimeType], [PNG, 'image/png']);
  eq(c.fail('system.export.file', { db: 'correspondence', table: 'LetterFiles', id: f.id, col: 'fileName' }, c.A).code, 'NOT_FOUND');
  eq(c.fail('system.export.file', { db: 'correspondence', table: 'Letters', id, col: 'mainFileId' }, c.A).code, 'NOT_FOUND');
  eq(c.fail('system.export.rows', { db: 'core', table: 'constructor' }, c.A).code, 'NOT_FOUND');
  eq(c.fail('system.export.rows', { db: 'x', table: 'y' }, c.A).code, 'NOT_FOUND');
});

test('freeze: after the move nothing is written or mailed here; only the admin can sign in and export', () => {
  const c = company(at(SUN, '07:00'));
  const rows = () => JSON.stringify(['Users', 'AuditLog', 'Settings'].map((t) => c.srv.Db.all('core', t)));
  const sara = c.T.sara, A = c.A;
  c.srv.freezePortal();
  const before = rows();
  for (const [a, p, t] of [['home.dashboard', {}, sara], ['att.punch', {}, sara], ['hr.dept.save', { name: 'جديد' }, A], ['auth.login', { username: 'sara', password: 'x' }, ''],
    ['auth.resume', { deviceToken: 'x' }, ''], ['batch', { calls: [{ action: 'hr.dept.save', payload: { name: 'ب' } }] }, A]]) eq(c.fail(a, p, t).code, 'UPDATE_REQUIRED', a);
  eq([c.srv.processMailQueue(), c.srv.dailyMaintenance(), c.srv.subscriberReminders()], [0, {}, 0]);
  eq(rows(), before, 'nothing changed');
  truthy(c.ok('auth.login', { username: 'admin', password: 'admin1234' }).token);
  truthy(c.ok('system.export.start', {}, c.A).dbs.length, 'freezing opens the export');
  c.srv.unfreezePortal();
  eq(c.fail('system.export.start', {}, c.A).code, 'EXPORT_CLOSED');
  truthy(c.ok('home.dashboard', {}, sara));
});
