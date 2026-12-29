import { tr } from '../../lib/i18n';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { AuditRow } from '../../lib/types';
import { dmy, formatDateTime } from '../../lib/format';
import { kwd } from '../custody/shared';
import { Badge, Card, EmptyState, ErrorBox, PageHeader } from '../../ui/Display';
import { DataTable, FilterBar, Pager, TableSkeleton } from '../../ui/Controls';
import { useViewState } from '../../lib/viewState';
import { useDebounced } from '../../lib/useDebounced';

/** كل إجراءات Audit.log في الخادم بأسمائها المقروءة */
const ACTIONS: Record<string, string> = {
  // النواة
  'system.setup': tr("إعداد البوابة"), 'user.create': tr("إنشاء مستخدم"), 'user.update': tr("تعديل مستخدم"), 'user.setRoles': tr("تعديل صلاحيات"),
  'user.resetPassword': tr("كلمة مرور مؤقتة"), 'user.changePassword': tr("تغيير كلمة المرور"), 'user.unlock': tr("فك قفل حساب"), 'user.locked': tr("قفل حساب بعد محاولات خاطئة"),
  'settings.update': tr("تعديل الإعدادات"), 'passkey.register': tr("تفعيل الدخول بالبصمة"), 'passkey.revoke': tr("إزالة جهاز البصمة"),
  // الحضور
  'correction.request': tr("طلب تصحيح بصمة"), 'correction.approve': tr("اعتماد تصحيح بصمة"), 'correction.reject': tr("رفض تصحيح بصمة"),
  'record.create': tr("تسجيل حضور يدوي"), 'record.update': tr("تعديل تسجيل حضور"), 'record.delete': tr("حذف تسجيل حضور"), 'device.reset': tr("إعادة ضبط جهاز بصمة"), 'branch.geo': tr("تحديد موقع فرع"),
  // الموارد البشرية
  'employee.create': tr("إضافة موظف"), 'employee.update': tr("تعديل ملف موظف"), 'employee.account.create': tr("إنشاء حساب لموظف"), 'employee.account.link': tr("ربط موظف بحساب"), 'employee.account.unlink': tr("فك ربط موظف"),
  'departments.create': tr("إضافة قسم"), 'departments.update': tr("تعديل قسم"), 'branches.create': tr("إضافة فرع"), 'branches.update': tr("تعديل فرع"),
  'shifts.create': tr("إضافة وردية"), 'shifts.update': tr("تعديل وردية"), 'leavetypes.create': tr("إضافة نوع إجازة"), 'leavetypes.update': tr("تعديل نوع إجازة"),
  'leave.request': tr("طلب إجازة"), 'leave.create': tr("تسجيل إجازة"), 'leave.approve': tr("اعتماد إجازة"), 'leave.reject': tr("رفض إجازة"), 'leave.cancel': tr("إلغاء طلب إجازة"), 'leave.adminCancel': tr("إلغاء إجازة معتمدة"), 'leave.remove': tr("حذف طلب إجازة نهائياً"), 'leave.adjust': tr("تسوية رصيد إجازة"),
  'ot.request': tr("طلب عمل إضافي"), 'ot.add': tr("تسجيل عمل إضافي"), 'ot.approve': tr("اعتماد عمل إضافي"), 'ot.reject': tr("رفض عمل إضافي"), 'ot.cancel': tr("إلغاء عمل إضافي"),
  'holiday.save': tr("حفظ عطلة"), 'holiday.delete': tr("حذف عطلة"),
  // العهد
  'custody.open': tr("فتح عهدة"), 'custody.receive': tr("تأكيد استلام عهدة"), 'custody.requestClose': tr("طلب إقفال عهدة"), 'custody.approve': tr("اعتماد إقفال عهدة"), 'custody.reject': tr("رفض إقفال عهدة"), 'custody.delete': tr("حذف عهدة"),
  'expense.add': tr("إضافة بند"), 'expense.update': tr("تعديل بند"), 'expense.correct': tr("تصحيح بند"), 'expense.delete': tr("حذف بند"), 'expense.note': tr("ملاحظة على بند"),
  'signature.save': tr("حفظ التوقيع"), 'signature.delete': tr("حذف التوقيع"), 'sign.manager': tr("توقيع المدير عبر الرابط"), 'sign.managerReject': tr("رفض المدير عبر الرابط"),
  'attachment.upload': tr("إرفاق ملف"), 'attachment.delete': tr("حذف مرفق"),
  'request.create': tr("طلب عهدة"), 'request.reject': tr("رفض طلب عهدة"), 'request.cancel': tr("إلغاء طلب عهدة"),
  'voucher.request': tr("طلب سند"), 'voucher.create': tr("إصدار سند"), 'voucher.approve': tr("اعتماد سند"), 'voucher.reject': tr("رفض طلب سند"), 'voucher.cancel': tr("إلغاء سند"),
  'voucher.signed': tr("توقيع الإدارة على سند"), 'voucher.signedUpload': tr("رفع سند موقّع"), 'statement.signed': tr("توقيع الإدارة على كشف"), 'statement.signedUpload': tr("رفع كشف موقّع"),
  'sign.send': tr("إرسال رابط توقيع"), 'list.save': tr("حفظ قائمة"),
  // المهام
  'task.create': tr("إنشاء مهمة"), 'task.update': tr("تعديل مهمة"), 'task.status': tr("تغيير حالة مهمة"), 'task.comment': tr("تعليق على مهمة"), 'task.delete': tr("حذف مهمة"), 'file.upload': tr("إرفاق ملف بمهمة"),
  // العملاء
  'client.create': tr("إنشاء عميل"), 'client.update': tr("تعديل عميل"), 'client.stage': tr("نقل مرحلة عميل"), 'client.delete': tr("حذف عميل"),
  'project.create': tr("إنشاء مشروع"), 'project.update': tr("تعديل مشروع"), 'project.delete': tr("حذف مشروع"),
  'payment.collect': tr("تحصيل دفعة"), 'payment.schedule': tr("جدولة دفعة"), 'payment.update': tr("تعديل دفعة"), 'payment.delete': tr("حذف دفعة"),
  'activity.create': tr("تسجيل نشاط"), 'activity.update': tr("تعديل نشاط"), 'proposal.create': tr("إنشاء عرض سعر"), 'proposal.update': tr("تعديل عرض سعر"),
  'proposal.accepted': tr("قبول عرض سعر"), 'proposal.rejected': tr("رفض عرض سعر"), 'proposal.negotiation': tr("عرض سعر قيد التفاوض"), 'proposal.draft': tr("عرض سعر مسودة"), 'proposal.delete': tr("حذف عرض سعر"),
  // المراسلات
  'letter.create': tr("تسجيل خطاب"), 'letter.update': tr("تعديل خطاب"), 'letter.status': tr("تغيير حالة خطاب"), 'letter.forward': tr("إحالة خطاب"), 'letter.delete': tr("حذف خطاب"),
  'letter.file.upload': tr("إرفاق ملف بخطاب"), 'letter.file.delete': tr("حذف مرفق خطاب"), 'category.save': tr("حفظ تصنيف مراسلات"), 'letter.version': tr("إصدار جديد لمستند"), 'letter.open': tr("فتح مستند سري جداً"), 'type.create': tr("إضافة نوع مستند"), 'type.update': tr("تعديل نوع مستند"),
  // المنصات
  'import': tr("استيراد ملف بوابة الدفع"), 'month.clear': tr("تفريغ شهر مبيعات"), 'month.approve': tr("اعتماد شهر مبيعات"), 'month.reopen': tr("إعادة فتح شهر مبيعات"),
  'fees.update': tr("تعديل عمولات البوابة"), 'package.create': tr("إضافة باقة"), 'package.update': tr("تعديل باقة"), 'package.remove': tr("حذف باقة"), 'platform.update': tr("تعديل منصة"),
  'center.create': tr("إضافة مركز"), 'center.update': tr("تعديل مركز"), 'center.remove': tr("حذف مركز"),
  'campaign.create': tr("إضافة مسابقة أو تحدٍّ"), 'campaign.update': tr("تعديل مسابقة أو تحدٍّ"), 'campaign.remove': tr("حذف مسابقة أو تحدٍّ"),
  // المشتركون
  'contacts.import': tr("تحديث بيانات تواصل المشتركين"), 'reveal': tr("إظهار تواصل مشترك"), 'note': tr("ملاحظة على مشترك"), 'optout': tr("إيقاف رسائل مشترك"), 'optin': tr("إعادة تفعيل رسائل مشترك"),
  'assign': tr("إسناد مشتركين"), 'forget': tr("حذف بيانات مشترك بطلبه"), 'export': tr("تنزيل قائمة مشتركين"), 'retention.forget': tr("مسح تواصل بعد مدة الاحتفاظ"),
  // خطوط الهاتف
  'line.create': tr("إضافة خط هاتف"), 'line.update': tr("تعديل خط هاتف"), 'line.transfer': tr("نقل خط هاتف"), 'line.delete': tr("حذف خط هاتف"),
  'bill.create': tr("إضافة فاتورة خط"), 'bill.update': tr("تعديل فاتورة خط"), 'bill.delete': tr("حذف فاتورة خط"), 'bills.import': tr("استيراد فاتورة زين"), 'register.import': tr("استيراد ملف الخطوط"), 'register.undo': tr("التراجع عن استيراد ملف الخطوط"), 'bills.clear': tr("حذف فواتير شهر"),
  'bills.paid': tr("سداد فواتير إلى زين"), 'bills.recovered': tr("تحصيل فواتير خطوط"), 'bills.unmark': tr("إلغاء تعليم فواتير"), 'bills.settle': tr("تعليم فواتير حسب رصيد زين"),
  'statement.save': tr("إدخال متأخرات خط"), 'statement.delete': tr("حذف متأخرات خط"),
  'person.save': tr("حفظ مستلم من خارج الموظفين"), 'person.delete': tr("حذف مستلم من خارج الموظفين"),
  'party.save': tr("حفظ جهة دافعة"), 'party.delete': tr("حذف جهة دافعة"), 'lines.settings': tr("تعديل بيانات عقد زين"),
  // النظام
  'backup.run': tr("نسخة احتياطية يدوية"), 'data.export': tr("تصدير نسخة كاملة إلى الخادم المحلي"), 'migration.legacyAttendance': tr("نقل بيانات الحضور السابق"), 'migration.legacyCustody': tr("نقل بيانات العهد السابق"), 'migration.legacyCrm': tr("نقل بيانات العملاء السابق")
};

const MODULES: { value: string; label: string }[] = [
  { value: '', label: tr("الكل") }, { value: 'core', label: tr("النواة") }, { value: 'attendance', label: tr("الحضور") }, { value: 'hr', label: tr("الموارد البشرية") },
  { value: 'custody', label: tr("العهد") }, { value: 'tasks', label: tr("المهام") }, { value: 'crm', label: tr("العملاء") }, { value: 'correspondence', label: tr("المراسلات") }, { value: 'platforms', label: tr("المنصات") }, { value: 'subscribers', label: tr("المشتركون") }, { value: 'lines', label: tr("خطوط الهاتف") }, { value: 'system', label: tr("النظام") }
];
const MODULE_LABEL: Record<string, string> = Object.fromEntries(MODULES.filter((m) => m.value).map((m) => [m.value, m.label]));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-|^[0-9a-f-]{20,}$/i;

export default function AuditPage() {
  const [page, setPage] = useViewState('audit.page', 1);
  const [size, setSize] = useViewState('audit.size', 25);
  const [search, setSearch] = useViewState('audit.q', '');
  const [module, setModule] = useViewState('audit.module', '');
  const q = useDebounced(search.trim());
  const res = useQuery({
    queryKey: ['audit.list', page, size, q, module],
    queryFn: () => api<{ total: number; page: number; pageSize: number; rows: AuditRow[] }>('audit.list', { page, pageSize: size, q, module: module || undefined }),
    placeholderData: keepPreviousData
  });
  const pages = res.data ? Math.max(1, Math.ceil(res.data.total / res.data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={tr("سجل العمليات")} subtitle={tr("كل تعديل في البوابة: من، ماذا، ومتى.")} />
      {res.isError && <ErrorBox message={(res.error as Error).message} onRetry={() => res.refetch()} />}
      <FilterBar id="audit-search" search={search} onSearch={(v) => { setSearch(v); setPage(1); }} placeholder={tr("ابحث باسم المستخدم أو الإجراء أو المعرّف")} count={res.data && tr("{0} عملية", res.data.total.toLocaleString('en-US'))}
        filters={[{ key: 'module', label: tr("الوحدة"), value: module, onChange: (v) => { setModule(v); setPage(1); }, options: MODULES }]} />
      <Card padded={false} className={res.isPlaceholderData ? 'opacity-60' : undefined}>
        {res.isPending ? <TableSkeleton cols={5} /> :
          !res.data?.rows.length ? <EmptyState icon="audit" title={q || module ? tr("لا نتائج تطابق التصفية") : tr("لا عمليات بعد")} body={q || module ? undefined : tr("ستظهر هنا كل التعديلات فور حدوثها.")} /> : (
            <DataTable minWidth={760} title={2} head={[tr("الوقت"), tr("المستخدم"), tr("الإجراء"), tr("الوحدة"), tr("التفاصيل")]}
              pager={<Pager page={page} pages={pages} total={res.data.total} size={size} onPage={setPage} onSize={(n) => { setSize(n); setPage(1); }} />}>
              {res.data.rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="num whitespace-nowrap text-[13px] text-muted">{formatDateTime(r.ts)}</td>
                  <td className="font-medium">{r.userName || '—'}</td>
                  {/* المعرّف الداخلي الطويل لا يفيد القارئ: يبقى في التلميح، ويظهر ما له معنى (رقم عهدة أو سند) */}
                  <td title={r.entityId || undefined}>{ACTIONS[r.action] || r.action}{r.entityId && !UUID.test(r.entityId) && <span className="num ms-1.5 text-[12px] text-muted">{r.entityId}</span>}</td>
                  <td><Badge>{MODULE_LABEL[r.module] || r.module}</Badge></td>
                  <td className="max-w-[420px] text-[13px] text-muted">{describe(r.details)}</td>
                </tr>
              ))}
            </DataTable>
          )}
      </Card>
    </div>
  );
}

/** مفاتيح التفاصيل الشائعة بترتيب العرض؛ المبالغ بالفلس تُعرض بالدينار والتواريخ بصيغة يوم/شهر/سنة */
const DETAIL_KEYS = ['number', 'name', 'employee', 'username', 'client', 'project', 'custody', 'task', 'label', 'type', 'kind', 'stage', 'status', 'date', 'amount', 'remaining', 'settlement', 'reason', 'note', 'file', 'copied', 'created'];

function describe(d: unknown): string {
  if (!d || typeof d !== 'object') return '';
  const o = d as Record<string, unknown>;
  const parts: string[] = [];
  for (const k of DETAIL_KEYS) {
    const v = o[k];
    if (v === undefined || v === null || v === '' || v === false) continue;
    if (k === 'amount' || k === 'remaining') parts.push(kwd(Number(v)));
    else if (k === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) parts.push(dmy(String(v)));
    else if (Array.isArray(v)) parts.push(v.join('، '));
    else if (typeof v === 'object') continue;
    else parts.push(String(v));
  }
  const roles = (o.roles || o.changes) as unknown;
  if (Array.isArray(roles) && roles.length) parts.push(roles.join(' · '));
  return parts.join(' — ');
}
