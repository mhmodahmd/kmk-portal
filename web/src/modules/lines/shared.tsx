import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useAuth } from '../../app/auth';
import { useAction, useApi } from '../../lib/useApi';
import { dmy, monthLabel } from '../../lib/format';
import { Badge, ErrorBox, Loader, PageHeader } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { TabNav } from '../../ui/Controls';
import { Select, TextInput, Textarea } from '../../ui/Field';
import { Dialog } from '../../ui/Overlay';
import { kwd, toInput } from '../custody/shared';
import type { BillState, BillView, HolderType, LineData, LineStatus, LineView, LinLookups, PayMethod, Payer } from './types';

export const LIN_KEYS = ['lin.lookups', 'lin.mine', 'lin.dashboard', 'lin.lines', 'lin.line', 'lin.bills', 'lin.arrears'];

export const useLinLookups = () => useApi<LinLookups>('lin.lookups', {}, { staleTime: 60_000 });

export function useLinRole() {
  const { user, roles } = useAuth();
  const admin = !!user?.isSuperAdmin;
  return { canView: admin || roles.lines === 'viewer' || roles.lines === 'manager', manager: admin || roles.lines === 'manager' };
}

export function LinLayout() {
  const { canView, manager } = useLinRole();
  const items = [
    { to: '/lines', label: tr("نظرة عامة"), end: true },
    { to: '/lines/list', label: tr("الخطوط") },
    { to: '/lines/bills', label: tr("الفواتير الشهرية") },
    { to: '/lines/arrears', label: tr("المتأخرات") },
    { to: '/lines/me', label: tr("خطّي") },
    ...(manager ? [{ to: '/lines/settings', label: tr("الإعدادات") }] : [])
  ];
  return (
    <div className="flex flex-col gap-4">
      <PageHeader eyebrow={tr("المالية")} title={tr("خطوط الهاتف")}
        subtitle={canView ? tr("خطوط الشركة لدى زين: مع من كل خط، ونقله، وفواتيره الشهرية ومن يدفعها") : tr("خطك المسجل باسم الشركة وفواتيره")} />
      {canView && <TabNav label={tr("أقسام خطوط الهاتف")} items={items} />}
      <Outlet />
    </div>
  );
}

const STATE_TONE: Record<BillState, 'warn' | 'info' | 'ok'> = { unpaid: 'warn', to_recover: 'info', done: 'ok' };
export const StateBadge = ({ b }: { b: BillView }) => <Badge tone={STATE_TONE[b.state]}>{b.stateLabel}</Badge>;

const STATUS_TONE: Record<LineStatus, 'ok' | 'warn' | 'neutral'> = { active: 'ok', suspended: 'warn', cancelled: 'neutral' };
export const LineStatusBadge = ({ l }: { l: LineView }) => <Badge tone={STATUS_TONE[l.status]}>{l.statusLabel}</Badge>;

/** مبلغ على الخط لزين: الموجب متأخرات، والسالب رصيد للشركة عند زين */
export const Owed = ({ fils }: { fils: number }) => (fils < 0
  ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className="num ltr font-semibold text-ok">{kwd(-fils)}</span><Badge tone="ok">{tr("رصيد")}</Badge></span>
  : <span className={'num ltr inline-block whitespace-nowrap font-semibold' + (fils > 0 ? ' text-warn' : '')}>{kwd(fils)}</span>);

export const Phone = ({ n }: { n: string }) => <span className="num ltr inline-block font-semibold">{n}</span>;

export const holderText = (h: { holderType: HolderType; holderName: string }) => (h.holderType === 'none' ? tr("بلا مستلم") : h.holderName);

/** «الشركة» أو «أحمد · الشركة تدفع ثم تسترد» */
export const payText = (x: { payerName: string; payMethodLabel: string }) => (x.payMethodLabel ? `${x.payerName} · ${x.payMethodLabel}` : x.payerName);

/** يقرأ لوحة القوائم قبل رسم النموذج */
export function WithLookups({ children }: { children: (L: LinLookups) => React.ReactNode }) {
  const q = useLinLookups();
  if (q.isError) return <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <Loader />;
  return <>{children(q.data)}</>;
}

interface HolderValue { holderType: HolderType; holderId: string; holderName: string }
interface PayValue { payer: Payer; partyId: string; payMethod: PayMethod }

/** «صاحب الخط يدفع» لشخص: موظف أو مستلم من خارج الموظفين */
const canPay = (holderType: HolderType) => holderType === 'employee' || holderType === 'person';
const fitPay = (pay: PayValue, holderType: HolderType): PayValue => (pay.payer === 'holder' && !canPay(holderType) ? { payer: 'company', partyId: '', payMethod: '' } : pay);
/** طرق الدفع المتاحة: الخصم من المخصص لصاحب الخط وحده */
export const methodsFor = (L: LinLookups, payer: Payer) => L.payMethods.filter((x) => x.id !== 'allowance' || payer === 'holder').map((x) => ({ value: x.id, label: x.label }));
export const fitMethod = (method: PayMethod, payer: Payer): PayMethod => (method === 'allowance' && payer !== 'holder' ? 'recover' : method);

function HolderFields({ L, value, onChange, withNone = true }: { L: LinLookups; value: HolderValue; onChange: (v: HolderValue) => void; withNone?: boolean }) {
  const pick = (list: { value: string; label: string }[]) => [{ value: '', label: tr("اختر") }, ...list];
  return (
    <>
      <Select label={tr("مع من الخط")} value={value.holderType} onChange={(e) => onChange({ holderType: e.target.value as HolderType, holderId: '', holderName: '' })}
        options={L.holderTypes.filter((x) => withNone || x.id !== 'none').map((x) => ({ value: x.id, label: x.label }))} />
      {value.holderType === 'employee' && (
        <Select label={tr("الموظف")} required value={value.holderId} onChange={(e) => onChange({ ...value, holderId: e.target.value })}
          options={pick(L.employees.map((x) => ({ value: x.id, label: x.department ? `${x.name} · ${x.department}` : x.name })))} />
      )}
      {value.holderType === 'person' && L.people.length > 0 && (
        <Select label={tr("مستلم الخط")} value={value.holderId} onChange={(e) => onChange({ ...value, holderId: e.target.value, holderName: '' })}
          options={[{ value: '', label: tr("مستلم جديد") }, ...L.people.map((x) => ({ value: x.id, label: x.name }))]} />
      )}
      {value.holderType === 'person' && !value.holderId && (
        <TextInput label={tr("اسم مستلم الخط")} required maxLength={60} hint={tr("يُسجَّل في وحدة الخطوط وحدها.")} value={value.holderName} onChange={(e) => onChange({ ...value, holderName: e.target.value })} />
      )}
      {value.holderType === 'department' && (
        <Select label={tr("القسم")} required value={value.holderId} onChange={(e) => onChange({ ...value, holderId: e.target.value })}
          options={pick(L.departments.map((x) => ({ value: x.id, label: x.name })))} />
      )}
      {value.holderType === 'other' && (
        <TextInput label={tr("اسم الاستخدام")} required maxLength={60} placeholder={tr("مثل: الاستقبال، راوتر المقر")} value={value.holderName} onChange={(e) => onChange({ ...value, holderName: e.target.value })} />
      )}
    </>
  );
}

function PayFields({ L, holderType, value, onChange }: { L: LinLookups; holderType: HolderType; value: PayValue; onChange: (v: PayValue) => void }) {
  const parties = L.parties.filter((p) => p.active || p.id === value.partyId);
  return (
    <>
      <Select label={tr("من يدفع الفاتورة")} value={value.payer}
        onChange={(e) => { const payer = e.target.value as Payer; onChange({ payer, partyId: '', payMethod: payer === 'company' ? '' : fitMethod(value.payMethod || 'direct', payer) }); }}
        options={L.payers.filter((x) => x.id !== 'holder' || canPay(holderType)).map((x) => ({ value: x.id, label: x.label }))} />
      {value.payer === 'party' && (
        <Select label={tr("الجهة")} required value={value.partyId} onChange={(e) => onChange({ ...value, partyId: e.target.value })}
          hint={parties.length ? undefined : tr("أضف الجهة أولاً من تبويب «الإعدادات».")}
          options={[{ value: '', label: tr("اختر") }, ...parties.map((p) => ({ value: p.id, label: p.name }))]} />
      )}
      {value.payer !== 'company' && (
        <Select label={tr("طريقة الدفع")} value={value.payMethod || 'direct'} onChange={(e) => onChange({ ...value, payMethod: e.target.value as PayMethod })}
          options={methodsFor(L, value.payer)} />
      )}
    </>
  );
}

const Footer = ({ onClose, loading, label }: { onClose: () => void; loading: boolean; label: string }) => (
  <>
    <Button type="submit" variant="primary" className="flex-1" loading={loading}>{label}</Button>
    <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
  </>
);

const Row = ({ children }: { children: React.ReactNode }) => <div className="grid gap-3 sm:grid-cols-2">{children}</div>;

/** إضافة خط أو تعديل بياناته. صاحب الخط يُختار عند الإضافة فقط، وبعدها بالنقل */
export function LineDialog({ L, line, onClose, onSaved }: { L: LinLookups; line: LineView | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const [f, setF] = useState({
    number: line?.number || '', kind: line?.kind || 'mobile', plan: line?.plan || '', monthlyFee: toInput(line?.monthlyFee || 0), simNo: line?.simNo || '',
    status: line?.status || 'active', startDate: line?.startDate || '', commitmentEnd: line?.commitmentEnd || '', notes: line?.notes || '', holderSince: L.today
  });
  const [holder, setHolder] = useState<HolderValue>({ holderType: 'employee', holderId: '', holderName: '' });
  const [pay, setPay] = useState<PayValue>({ payer: line?.payer || 'company', partyId: line?.partyId || '', payMethod: line?.payMethod || '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const holderType = line ? line.holderType : holder.holderType;
  const cancelled = f.status === 'cancelled';
  const save = useAction<Record<string, unknown>, { id: string }>('lin.line.save', {
    invalidate: LIN_KEYS, success: tr("تم الحفظ"), onSuccess: (r) => { onSaved?.(r.id); onClose(); }
  });
  return (
    <Dialog open wide onClose={onClose} title={line ? tr("تعديل الخط {0}", line.number) : tr("خط جديد")}
      onSubmit={() => save.mutate({ id: line?.id, ...f, ...(line ? {} : holder), ...fitPay(pay, holderType) })}
      footer={<Footer onClose={onClose} loading={save.isPending} label={tr("حفظ")} />}>
      <div className="flex flex-col gap-3">
        <Row>
          <TextInput label={tr("رقم الخط")} required ltr inputMode="tel" value={f.number} onChange={set('number')} />
          <Select label={tr("نوع الخط")} value={f.kind} onChange={set('kind')} options={L.kinds.map((x) => ({ value: x.id, label: x.label }))} />
        </Row>
        {!line && !cancelled && (
          <Row>
            <HolderFields L={L} value={holder} onChange={(v) => { setHolder(v); setPay((p) => fitPay(p, v.holderType)); }} />
            <TextInput label={tr("معه منذ")} type="date" required max={L.today} value={f.holderSince} onChange={set('holderSince')} />
          </Row>
        )}
        {!cancelled && <Row><PayFields L={L} holderType={holderType} value={pay} onChange={setPay} /></Row>}
        <Row>
          <TextInput label={tr("الباقة")} maxLength={60} value={f.plan} onChange={set('plan')} />
          <TextInput label={tr("الاشتراك الشهري (د.ك)")} ltr inputMode="decimal" value={f.monthlyFee} onChange={set('monthlyFee')} />
          <TextInput label={tr("رقم الشريحة")} ltr value={f.simNo} onChange={set('simNo')} />
          <Select label={tr("حالة الخط")} value={f.status} onChange={set('status')} options={L.statuses.map((x) => ({ value: x.id, label: x.label }))}
            hint={cancelled && line && line.holderType !== 'none' ? tr("إلغاء الخط يجعله بلا مستلم.") : undefined} />
          <TextInput label={tr("بداية العقد")} type="date" value={f.startDate} onChange={set('startDate')} />
          <TextInput label={tr("نهاية الالتزام")} type="date" value={f.commitmentEnd} onChange={set('commitmentEnd')} />
        </Row>
        <Textarea label={tr("ملاحظات")} maxLength={500} value={f.notes} onChange={set('notes')} />
      </div>
    </Dialog>
  );
}

/** نقل الخط إلى صاحب جديد، أو جعله بلا مستلم، أو تسجيل مستلم خط ليس له مستلم */
export function TransferDialog({ L, line, onClose }: { L: LinLookups; line: LineView; onClose: () => void }) {
  const empty = line.holderType === 'none';
  // لم يُسجَّل له مستلم قط: التاريخ هو تاريخ استلامه الفعلي ولو سبق إضافة الخط
  const first = !!line.unrecorded;
  const [holder, setHolder] = useState<HolderValue>({ holderType: 'employee', holderId: '', holderName: '' });
  const [pay, setPay] = useState<PayValue>({ payer: line.payer, partyId: line.partyId, payMethod: line.payMethod });
  const [date, setDate] = useState(L.today);
  const [note, setNote] = useState('');
  const action = empty ? tr("تسجيل المستلم") : tr("نقل الخط");
  const move = useAction<Record<string, unknown>, { bills: number }>('lin.line.transfer', {
    invalidate: LIN_KEYS, onSuccess: onClose,
    success: (r) => (!empty ? tr("نُقل الخط") : r.bills ? tr("سُجّل المستلم، ونُسبت إليه الفواتير: {0}", r.bills) : tr("سُجّل المستلم"))
  });
  return (
    <Dialog open onClose={onClose} title={empty ? tr("تسجيل مستلم الخط {0}", line.number) : tr("نقل الخط {0}", line.number)}
      onSubmit={() => move.mutate({ id: line.id, ...holder, ...fitPay(pay, holder.holderType), date, note })}
      footer={<Footer onClose={onClose} loading={move.isPending} label={action} />}>
      <div className="flex flex-col gap-3">
        <p className="m-0 rounded-lg bg-chip px-3 py-2 text-[13px]">{tr("الآن: {0}", holderText(line))}</p>
        <HolderFields L={L} withNone={!empty} value={holder} onChange={(v) => { setHolder(v); setPay((p) => fitPay(p, v.holderType)); }} />
        <PayFields L={L} holderType={holder.holderType} value={pay} onChange={setPay} />
        <TextInput label={empty ? tr("تاريخ الاستلام") : tr("تاريخ النقل")} type="date" required min={first ? undefined : line.holderSince || undefined} max={L.today} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextInput label={tr("ملاحظة")} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="m-0 text-[12px] text-muted">
          {first ? tr("اختر تاريخ استلامه الفعلي: فواتير الخط غير المسددة من ذلك الشهر تُنسب إليه.") : tr("الفواتير المسجلة من قبل تبقى على أصحابها.")}
        </p>
      </div>
    </Dialog>
  );
}

/** إضافة فاتورة يدوياً لخط */
export function NewBillDialog({ L, line, onClose }: { L: LinLookups; line: LineView; onClose: () => void }) {
  const [month, setMonth] = useState(L.month);
  const [amount, setAmount] = useState(toInput(line.monthlyFee));
  const [note, setNote] = useState('');
  const [arrears, setArrears] = useState('');
  const [received, setReceived] = useState('');
  const save = useAction('lin.bill.save', { invalidate: LIN_KEYS, success: tr("تم الحفظ"), onSuccess: onClose });
  return (
    <Dialog open onClose={onClose} title={tr("فاتورة للخط {0}", line.number)} onSubmit={() => save.mutate({ lineId: line.id, month, amount, note, arrears, received })}
      footer={<Footer onClose={onClose} loading={save.isPending} label={tr("حفظ")} />}>
      <div className="flex flex-col gap-3">
        <TextInput label={tr("الشهر")} type="month" required max={L.month} value={month} onChange={(e) => setMonth(e.target.value)} />
        <TextInput label={tr("المبلغ (د.ك)")} required ltr inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <TextInput label={tr("ملاحظة")} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label={tr("المتأخرات قبل هذا الشهر (د.ك)")} ltr value={arrears} onChange={(e) => setArrears(e.target.value)} />
          <TextInput label={tr("المدفوع خلال الشهر (د.ك)")} ltr inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} />
        </div>
        <p className="m-0 text-[12px] text-muted">{tr("اختياريان، كما في فاتورة زين. فواتير الخط السابقة التي لا تشملها المتأخرات تُعلَّم «سُددت لزين»، الأقدم أولاً.")}</p>
      </div>
    </Dialog>
  );
}

/** متأخرات خط عند زين وما دُفع عنه في شهر، يدوياً. بلا lineId يُختار الخط من القائمة */
export function StatementDialog({ L, lineId: fixed, month: initial, onClose }: { L: LinLookups; lineId?: string; month?: string; onClose: () => void }) {
  const lines = useApi<LineView[]>('lin.lines', {}, { enabled: !fixed });
  const [lineId, setLineId] = useState(fixed || '');
  const [month, setMonth] = useState(initial && initial <= L.month ? initial : L.month);
  const line = useApi<LineData>('lin.line', { id: lineId }, { enabled: !!lineId });
  const existing = line.data?.statements.find((x) => x.month === month);
  // الحقلان يأخذان ما هو مسجل للخط في الشهر المختار، إلى أن يكتب المستخدم
  const key = line.data ? lineId + ':' + month : '';
  const [draft, setDraft] = useState({ key: '', arrears: '', received: '' });
  const values = draft.key === key ? draft : { key, arrears: existing ? String(existing.arrears / 1000) : '', received: existing?.received ? String(existing.received / 1000) : '' };
  const [confirming, setConfirming] = useState(false);
  const done = (r: { paid: number; unpaid: number }) => [tr("تم الحفظ"), r.paid ? tr("عُلّمت مسددة: {0}", r.paid) : '', r.unpaid ? tr("أُلغي تعليمها: {0}", r.unpaid) : ''].filter(Boolean).join(' · ');
  const save = useAction<Record<string, unknown>, { paid: number; unpaid: number }>('lin.statement.save', { invalidate: LIN_KEYS, success: done, onSuccess: onClose });
  const remove = useAction<Record<string, unknown>, { paid: number; unpaid: number }>('lin.statement.remove', { invalidate: LIN_KEYS, success: tr("حُذفت المتأخرات المسجلة"), onSuccess: onClose });
  const number = line.data?.line.number || '';
  return (
    <Dialog open onClose={onClose} title={number ? tr("متأخرات الخط {0}", number) : tr("إدخال المتأخرات والمدفوع")}
      onSubmit={() => save.mutate({ lineId, month, arrears: values.arrears, received: values.received })}
      footer={<><Button type="submit" variant="primary" className="flex-1" disabled={!key} loading={save.isPending}>{tr("حفظ")}</Button><Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button></>}>
      <div className="flex flex-col gap-3">
        {!fixed && (
          <Select label={tr("الخط")} required value={lineId} onChange={(e) => { setLineId(e.target.value); setConfirming(false); }}
            options={[{ value: '', label: lines.data ? tr("اختر") : tr("جارٍ التحميل") }, ...(lines.data || []).map((l) => ({ value: l.id, label: `${l.number} — ${holderText(l)}` }))]} />
        )}
        <TextInput label={tr("الشهر")} type="month" required max={L.month} value={month} onChange={(e) => { setMonth(e.target.value); setConfirming(false); }} />
        {line.isError && <ErrorBox message={(line.error as Error).message} onRetry={() => line.refetch()} />}
        <TextInput label={tr("المتأخرات قبل هذا الشهر (د.ك)")} required ltr disabled={!key} value={values.arrears}
          hint={tr("ما بقي لزين من فواتير الأشهر السابقة. بالسالب إن كان للشركة رصيد عند زين.")} onChange={(e) => setDraft({ ...values, arrears: e.target.value })} />
        <TextInput label={tr("المدفوع خلال الشهر (د.ك)")} ltr inputMode="decimal" disabled={!key} value={values.received} onChange={(e) => setDraft({ ...values, received: e.target.value })} />
        <p className="m-0 text-[12px] text-muted">{tr("فواتير الخط السابقة التي لا تشملها المتأخرات تُعلَّم «سُددت لزين»، الأقدم أولاً.")}</p>
        {existing && (confirming
          ? <div className="flex flex-wrap items-center gap-2 rounded-lg bg-bad-bg px-3 py-2 text-[13px] text-bad">
              <span className="flex-1">{tr("تُحذف متأخرات {0} المسجلة لهذا الخط، ويُلغى ما عُلّم مسدداً بسببها.", monthLabel(month))}</span>
              <Button size="sm" variant="danger" loading={remove.isPending} onClick={() => remove.mutate({ lineId, month })}>{tr("حذف")}</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>{tr("تراجع")}</Button>
            </div>
          : <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <span className="flex-1">{existing.manual ? tr("مسجلة لهذا الشهر يدوياً.") : tr("مسجلة لهذا الشهر من فاتورة زين.")}</span>
              <Button size="sm" variant="danger-outline" icon="trash" onClick={() => setConfirming(true)}>{tr("حذف المسجل")}</Button>
            </div>)}
      </div>
    </Dialog>
  );
}

/** تعديل فاتورة: المبلغ، ومن كان صاحبها، ومن يدفعها */
export function EditBillDialog({ L, bill, onClose }: { L: LinLookups; bill: BillView; onClose: () => void }) {
  const line = useApi<LineData>('lin.line', { id: bill.lineId });
  const [amount, setAmount] = useState(String(bill.amount / 1000));
  const [note, setNote] = useState(bill.note);
  const [moveId, setMoveId] = useState('');
  const [pay, setPay] = useState<PayValue>({ payer: bill.payer, partyId: bill.partyId, payMethod: bill.payMethod });
  const save = useAction('lin.bill.save', { invalidate: LIN_KEYS, success: tr("تم الحفظ"), onSuccess: onClose });
  const remove = useAction('lin.bill.remove', { invalidate: LIN_KEYS, success: tr("حُذفت الفاتورة"), onSuccess: onClose });
  const [confirming, setConfirming] = useState(false);
  const moves = line.data?.moves || [];
  const chosen = moves.find((m) => m.id === moveId);
  const holderType = chosen ? chosen.holderType : bill.holderType;
  return (
    <Dialog open onClose={onClose} title={tr("فاتورة {0} · {1}", bill.number, monthLabel(bill.month))}
      onSubmit={() => save.mutate({ id: bill.id, amount, note, moveId: moveId || undefined, ...fitPay(pay, holderType) })}
      footer={<Footer onClose={onClose} loading={save.isPending} label={tr("حفظ")} />}>
      <div className="flex flex-col gap-3">
        {bill.locked && <p className="m-0 rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">{tr("الفاتورة مسددة أو محصّلة: تُعدّل الملاحظة فقط. لتعديل غيرها ألغِ التعليم أولاً.")}</p>}
        <TextInput label={tr("المبلغ (د.ك)")} required ltr inputMode="decimal" disabled={bill.locked} value={amount} onChange={(e) => setAmount(e.target.value)} />
        {!bill.locked && (
          <>
            <Select label={tr("صاحب الفاتورة")} value={moveId}
              onChange={(e) => {
                const m = moves.find((x) => x.id === e.target.value);
                setMoveId(e.target.value);
                setPay(m ? { payer: m.payer, partyId: m.partyId, payMethod: m.payMethod } : { payer: bill.payer, partyId: bill.partyId, payMethod: bill.payMethod });
              }}
              options={[{ value: '', label: tr("كما هو: {0}", holderText(bill)) },
                ...moves.map((m) => ({ value: m.id, label: tr("{0} · من {1}", holderText(m), dmy(m.fromDate)) }))]} />
            <PayFields L={L} holderType={holderType} value={pay} onChange={setPay} />
          </>
        )}
        <TextInput label={tr("ملاحظة")} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        {!bill.locked && (confirming
          ? <div className="flex flex-wrap items-center gap-2 rounded-lg bg-bad-bg px-3 py-2 text-[13px] text-bad">
              <span className="flex-1">{tr("تُحذف الفاتورة نهائياً.")}</span>
              <Button size="sm" variant="danger" loading={remove.isPending} onClick={() => remove.mutate({ id: bill.id })}>{tr("حذف")}</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>{tr("تراجع")}</Button>
            </div>
          : <div><Button size="sm" variant="danger-outline" icon="trash" onClick={() => setConfirming(true)}>{tr("حذف الفاتورة")}</Button></div>)}
      </div>
    </Dialog>
  );
}

/** تعليم «سُددت لزين» أو «حُصّلت» لفاتورة أو أكثر */
export function MarkDialog({ L, what, bills, onClose, onDone }: { L: LinLookups; what: 'paid' | 'recovered'; bills: BillView[]; onClose: () => void; onDone?: () => void }) {
  const [date, setDate] = useState(L.today);
  const [method, setMethod] = useState(what === 'paid' ? 'transfer' : bills.every((b) => b.payMethod === 'allowance') ? 'allowance' : 'salary');
  const [ref, setRef] = useState('');
  const mark = useAction<Record<string, unknown>, { changed: number }>('lin.bills.mark', {
    invalidate: LIN_KEYS, success: (r) => tr("حُدّثت الفواتير: {0}", r.changed), onSuccess: () => { onDone?.(); onClose(); }
  });
  const total = bills.reduce((n, b) => n + b.amount, 0);
  const methods = L.markMethods.filter((m) => what === 'recovered' || (m.id !== 'salary' && m.id !== 'allowance'));
  return (
    <Dialog open onClose={onClose} title={what === 'paid' ? tr("تسجيل السداد إلى زين") : tr("تسجيل التحصيل")}
      onSubmit={() => mark.mutate({ ids: bills.map((b) => b.id), what, date, method, ref })}
      footer={<Footer onClose={onClose} loading={mark.isPending} label={tr("حفظ")} />}>
      <div className="flex flex-col gap-3">
        <p className="m-0 rounded-lg bg-chip px-3 py-2 text-[13px]">{tr("عدد الفواتير: {0} · المجموع {1} د.ك", bills.length, (total / 1000).toFixed(3))}</p>
        <TextInput label={tr("التاريخ")} type="date" required max={L.today} value={date} onChange={(e) => setDate(e.target.value)} />
        <Select label={tr("الطريقة")} value={method} onChange={(e) => setMethod(e.target.value)} options={methods.map((m) => ({ value: m.id, label: m.label }))} />
        <TextInput label={tr("المرجع")} maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} />
      </div>
    </Dialog>
  );
}
