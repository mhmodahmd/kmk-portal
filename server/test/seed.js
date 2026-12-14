/**
 * بيانات وهمية لشركة صغيرة، لوضع التطوير في المتصفح (mock.ts) والنسخة التجريبية المحلية (local/seed.mjs).
 * المدير: admin / admin1234 · الموظفون: sara, ahmad, huda بكلمة المرور pass12345
 * call(action, payload, token) تعيد البيانات أو ترمي خطأ.
 */
export async function seedCompany(call) {
  const status = await call('system.status');
  if (!status.needsSetup) throw new Error('توجد بيانات مسبقاً.');
  const A = (await call('auth.setup', { username: 'admin', fullName: 'مدير النظام', password: 'admin1234', companyName: 'شركة كي ام كي' })).token;
  const shift = await call('hr.shift.save', { name: 'الدوام الصباحي', start: '08:00', end: '16:00', graceMin: 10, workDays: '0,1,2,3,4' }, A);
  const branch = await call('hr.branch.save', { name: 'المقر الرئيسي', address: 'الكويت', lat: '29.3759', lng: '47.9774', geoRadius: 200 }, A);
  const sara = await call('hr.employee.save', { fullName: 'سارة العلي', jobTitle: 'مديرة التصميم', shiftId: shift.id, branchId: branch.id, hireDate: '2024-02-01', phone: '55512345', residencyExpiry: '2026-12-20' }, A);
  const dept = await call('hr.dept.save', { name: 'التصميم', managerId: sara.id }, A);
  await call('hr.employee.save', { id: sara.id, fullName: sara.fullName, jobTitle: sara.jobTitle, shiftId: shift.id, branchId: branch.id, departmentId: dept.id, hireDate: '2024-02-01', phone: '55512345', residencyExpiry: '2026-12-20' }, A);
  const ahmad = await call('hr.employee.save', { fullName: 'أحمد سالم', jobTitle: 'مصمم جرافيك', shiftId: shift.id, departmentId: dept.id, branchId: branch.id, hireDate: '2025-05-10', passportExpiry: '2027-01-05' }, A);
  const huda = await call('hr.employee.save', { fullName: 'هدى الكندري', jobTitle: 'أخصائية موارد بشرية', shiftId: shift.id, branchId: branch.id, hireDate: '2023-09-01' }, A);
  await call('hr.employee.save', { fullName: 'يوسف ناصر', jobTitle: 'منسق مشاريع', shiftId: shift.id, departmentId: dept.id, branchId: branch.id, hireDate: '2026-03-15' }, A);
  await call('hr.holiday.save', { name: 'العيد الوطني', date: '2027-02-25', dateTo: '2027-02-26' }, A);
  const list = async () => (await call('users.list', {}, A)).users;
  for (const [emp, username] of [[sara, 'sara'], [ahmad, 'ahmad'], [huda, 'huda']]) {
    const r = await call('hr.employee.account', { id: emp.id, action: 'create', username }, A);
    const login = await call('auth.login', { username, password: r.tempPassword });
    await call('auth.changePassword', { current: r.tempPassword, next: 'pass12345' }, login.token);
  }
  const hudaUser = (await list()).find((u) => u.username === 'huda');
  await call('users.setRoles', { id: hudaUser.id, roles: { attendance: 'hr', hr: 'hr', custody: 'accountant' } }, A);
  for (const u of (await list()).filter((x) => x.username === 'sara' || x.username === 'ahmad')) {
    await call('users.setRoles', { id: u.id, roles: { attendance: 'employee', hr: 'employee', custody: 'holder' } }, A);
  }
  return 'تم: admin / admin1234 · sara, ahmad, huda / pass12345';
}
