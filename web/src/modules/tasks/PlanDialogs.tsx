import { useState } from 'react';
import { tr } from '../../lib/i18n';
import { useAction, useApi } from '../../lib/useApi';
import { Button, IconAction } from '../../ui/Button';
import { Checkbox, Select, TextInput, Textarea } from '../../ui/Field';
import { Dialog } from '../../ui/Overlay';
import { Loader } from '../../ui/Display';
import { cx } from '../../ui/cx';
import { TASK_KEYS } from './shared';
import type { PlanDetail, PlanExternal, PlanHead, PlanLookups } from './types';

const KEYS = [...TASK_KEYS, 'tsk.lookups'];
const ErrorLine = ({ text }: { text: string }) => (text ? <div role="alert" className="rounded-lg bg-bad-bg px-3 py-2.5 text-bad">{text}</div> : null);

/** إنشاء خطة أو تعديلها */
export function PlanDialog({ plan, canRemove, onClose, onSaved, onRemoved }: { plan?: PlanHead; canRemove?: boolean; onClose: () => void; onSaved?: (id: string) => void; onRemoved?: () => void }) {
  const lk = useApi<PlanLookups>('tsk.plan.lookups');
  const [f, setF] = useState({
    name: plan?.name || '', description: plan?.description || '', projectId: plan?.projectId || '', startDate: plan?.startDate || '', endDate: plan?.endDate || '',
    managerId: plan?.managerId || '', memberIds: plan?.memberIds || [] as string[], review: !!plan?.review, archived: !!plan?.archived
  });
  const [error, setError] = useState('');
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = useAction<Record<string, unknown>, { id: string }>('tsk.plan.save', {
    invalidate: KEYS, silentError: true, success: tr("حُفظت الخطة"), onSuccess: (r) => { onClose(); onSaved?.(r.id); }
  });
  const remove = useAction<{ id: string }>('tsk.plan.remove', { invalidate: ['tsk.plan.list', 'tsk.lookups'], success: tr("حُذفت الخطة"), onSuccess: () => { onClose(); onRemoved?.(); } });
  const L = lk.data;
  const managerId = f.managerId || L?.me || '';
  const projects = L?.projects || [];
  // مشروع الخطة الحالي قد يكون أُغلق فلا يظهر في القائمة
  const projectOptions = [{ value: '', label: tr("بلا مشروع") }, ...projects.map((p) => ({ value: p.id, label: p.name })),
    ...(plan?.projectId && !projects.some((p) => p.id === plan.projectId) ? [{ value: plan.projectId, label: plan.projectName }] : [])];
  return (
    <Dialog open onClose={onClose} wide title={plan ? tr("تعديل الخطة") : tr("خطة عمل جديدة")}
      onSubmit={() => { setError(''); save.mutate({ ...f, managerId, id: plan?.id }, { onError: (e) => setError(e.message) }); }}
      footer={<>
        <Button type="submit" variant="primary" className="flex-1" loading={save.isPending} disabled={!L}>{plan ? tr("حفظ") : tr("إنشاء الخطة")}</Button>
        {plan && canRemove && <Button variant="danger-outline" loading={remove.isPending} onClick={() => remove.mutate({ id: plan.id })}>{tr("حذف الخطة")}</Button>}
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
      </>}>
      {lk.isError ? <ErrorLine text={(lk.error as Error).message} /> : !L ? <Loader /> : (
        <div className="flex flex-col gap-3">
          <TextInput label={tr("اسم الخطة")} required maxLength={160} autoFocus value={f.name} onChange={(e) => set('name', e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label={tr("المشروع")} value={f.projectId} onChange={(e) => set('projectId', e.target.value)} options={projectOptions} />
            <Select label={tr("مدير الخطة")} value={managerId} disabled={!L.canSetManager} onChange={(e) => set('managerId', e.target.value)}
              options={L.users.map((u) => ({ value: u.id, label: u.name }))} />
            <TextInput label={tr("من تاريخ")} type="date" ltr value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
            <TextInput label={tr("إلى تاريخ")} type="date" ltr value={f.endDate} onChange={(e) => set('endDate', e.target.value)} hint={tr("التاريخان يفتحان المتابعة الأسبوعية")} />
          </div>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1.5 text-[13px] font-medium">{tr("أعضاء الخطة من مستخدمي النظام")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {L.users.filter((u) => u.id !== managerId).map((u) => {
                const on = f.memberIds.includes(u.id);
                return (
                  <button key={u.id} type="button" aria-pressed={on} onClick={() => set('memberIds', on ? f.memberIds.filter((x) => x !== u.id) : [...f.memberIds, u.id])}
                    className={cx('h-8 rounded-full px-3 text-[13px] cursor-pointer', on ? 'bg-fg text-bg' : 'border border-line bg-surface')}>{u.name}</button>
                );
              })}
            </div>
            <span className="text-[12px] text-muted">{tr("يرى الأعضاء الخطة وكل مهامها.")}</span>
          </fieldset>
          <Textarea label={tr("الوصف (اختياري)")} maxLength={2000} value={f.description} onChange={(e) => set('description', e.target.value)} className="[&_textarea]:min-h-[64px]" />
          <Checkbox label={tr("اعتماد الإنجاز")} description={tr("عند تفعيله: المهمة المنجزة تنتظر مراجعة مدير الخطة.")} checked={f.review} onChange={(v) => set('review', v)} />
          {plan && <Checkbox label={tr("مؤرشفة")} description={tr("تبقى للاطلاع ولا تُضاف إليها مهام.")} checked={f.archived} onChange={(v) => set('archived', v)} />}
          <ErrorLine text={error} />
        </div>
      )}
    </Dialog>
  );
}

/** المحاور: إضافة وإعادة تسمية وترتيب وحذف */
export function SectionsDialog({ data, onClose }: { data: PlanDetail; onClose: () => void }) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const save = useAction<Record<string, unknown>>('tsk.plan.section.save', { invalidate: ['tsk.plan.get'] });
  const remove = useAction<{ id: string }>('tsk.plan.section.remove', { invalidate: ['tsk.plan.get'], success: tr("حُذف المحور، وبقيت مهامه بلا محور") });
  const rename = () => editing && save.mutate({ id: editing.id, name: editing.name }, { onSuccess: () => setEditing(null) });
  return (
    <Dialog open onClose={onClose} title={tr("محاور الخطة")}
      onSubmit={() => { if (name.trim()) save.mutate({ planId: data.plan.id, name: name.trim() }, { onSuccess: () => setName('') }); }}
      footer={<Button variant="ghost" onClick={onClose}>{tr("إغلاق")}</Button>}>
      <div className="flex flex-col gap-3">
        <div className="flex items-end gap-2">
          <TextInput label={tr("محور جديد")} className="flex-1" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" icon="plus" loading={save.isPending}>{tr("إضافة")}</Button>
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {data.sections.map((s, i) => (
            <li key={s.id} className="flex items-center gap-1 border-t border-line py-1.5 first:border-t-0">
              {editing?.id === s.id ? (
                <>
                  <input aria-label={tr("اسم المحور")} autoFocus maxLength={120} value={editing.name} onChange={(e) => setEditing({ id: s.id, name: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); rename(); } }}
                    className="h-9 w-0 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 outline-none focus:border-accent" />
                  <IconAction icon="check" label={tr("حفظ")} onClick={rename} />
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1">{s.name} <span className="text-[12px] text-muted num">({s.total})</span></span>
                  <IconAction icon="chevronDown" rotate label={tr("لأعلى")} disabled={i === 0 || save.isPending} onClick={() => save.mutate({ id: s.id, move: -1 })} />
                  <IconAction icon="chevronDown" label={tr("لأسفل")} disabled={i === data.sections.length - 1 || save.isPending} onClick={() => save.mutate({ id: s.id, move: 1 })} />
                  <IconAction icon="edit" label={tr("إعادة تسمية")} onClick={() => setEditing({ id: s.id, name: s.name })} />
                  <IconAction icon="trash" danger label={tr("حذف المحور")} onClick={() => remove.mutate({ id: s.id })} />
                </>
              )}
            </li>
          ))}
        </ul>
        {!data.sections.length && <p className="m-0 text-[13px] text-muted">{tr("لا محاور بعد. مثال: الدعوات، الشهادات والدروع، التسويق.")}</p>}
      </div>
    </Dialog>
  );
}

/** المنفّذون من خارج النظام: اسم وجوال وجهة */
export function PeopleDialog({ data, onClose }: { data: PlanDetail; onClose: () => void }) {
  const empty = { id: '', name: '', jobTitle: '', phone: '', org: '' };
  const [f, setF] = useState<PlanExternal>(empty);
  const [error, setError] = useState('');
  const save = useAction<Record<string, unknown>>('tsk.plan.person.save', { invalidate: ['tsk.plan.get'], silentError: true, success: tr("حُفظ العضو") });
  const remove = useAction<{ id: string }>('tsk.plan.person.remove', { invalidate: ['tsk.plan.get'], success: tr("أُزيل من الخطة ومن مهامها") });
  return (
    <Dialog open onClose={onClose} title={tr("الأعضاء الخارجيون")}
      onSubmit={() => {
        setError('');
        save.mutate({ planId: data.plan.id, id: f.id || undefined, name: f.name, jobTitle: f.jobTitle, phone: f.phone, org: f.org }, { onSuccess: () => setF(empty), onError: (e) => setError(e.message) });
      }}
      footer={<Button variant="ghost" onClick={onClose}>{tr("إغلاق")}</Button>}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[13px] text-muted">{tr("أعضاء يعملون في الخطة وليس لهم حساب في النظام. يحدّث مهامهم المسؤول عنها.")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label={tr("الاسم")} required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <TextInput label={tr("الصفة (اختياري)")} maxLength={80} value={f.jobTitle} onChange={(e) => setF({ ...f, jobTitle: e.target.value })} />
          <TextInput label={tr("الجوال (اختياري)")} ltr inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          <TextInput label={tr("الجهة (اختياري)")} maxLength={120} value={f.org} onChange={(e) => setF({ ...f, org: e.target.value })} />
        </div>
        <ErrorLine text={error} />
        <div className="flex gap-2">
          <Button type="submit" icon={f.id ? 'check' : 'plus'} loading={save.isPending}>{f.id ? tr("حفظ التعديل") : tr("إضافة")}</Button>
          {f.id && <Button variant="ghost" onClick={() => setF(empty)}>{tr("تراجع")}</Button>}
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {data.externals.map((x) => (
            <li key={x.id} className="flex items-center gap-1 border-t border-line py-1.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{x.name}</span>
                {(x.jobTitle || x.org || x.phone) && <span className="text-[12px] text-muted">{[x.jobTitle, x.org].filter(Boolean).join(' · ')}{(x.jobTitle || x.org) && x.phone ? ' · ' : ''}<span className="ltr">{x.phone}</span></span>}
              </span>
              <IconAction icon="edit" label={tr("تعديل")} onClick={() => setF(x)} />
              <IconAction icon="trash" danger label={tr("إزالة")} onClick={() => remove.mutate({ id: x.id })} />
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
