import { useRef, useState } from 'react';
import { tr } from '../../lib/i18n';
import { api } from '../../lib/api';
import { dmy } from '../../lib/format';
import { errorText, useAction, useApi } from '../../lib/useApi';
import { readSheets } from '../../lib/xlsx';
import { Badge, ErrorBox, Loader } from '../../ui/Display';
import { Button, IconAction } from '../../ui/Button';
import { DataTable } from '../../ui/Controls';
import { Select, TextInput, Textarea } from '../../ui/Field';
import { Dialog } from '../../ui/Overlay';
import { Icon } from '../../ui/Icon';
import { cx } from '../../ui/cx';
import { TASK_KEYS } from './shared';
import type { ImportChoice, ImportField, ImportPreview, ImportStatus, PlanLookups, PlanTemplate } from './types';

type Sheet = { name: string; rows: string[][] };
const FILES = '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';
const KEYS = [...TASK_KEYS, 'tsk.lookups', 'tsk.plan.template.list'];

const ErrorLine = ({ text }: { text: string }) => (text ? <div role="alert" className="rounded-lg bg-bad-bg px-3 py-2.5 text-bad">{text}</div> : null);

/** حقول الخطة المشتركة بين الاستيراد والقالب: الاسم والمشروع والمدير والتاريخان والأعضاء */
type PlanForm = { name: string; projectId: string; managerId: string; startDate: string; endDate: string; memberIds: string[] };
const EMPTY: PlanForm = { name: '', projectId: '', managerId: '', startDate: '', endDate: '', memberIds: [] };

function PlanFields({ L, f, set, members = true }: { L: PlanLookups; f: PlanForm; set: <K extends keyof PlanForm>(k: K, v: PlanForm[K]) => void; members?: boolean }) {
  const managerId = f.managerId || L.me;
  return (
    <div className="flex flex-col gap-3">
      <TextInput label={tr("اسم الخطة")} required maxLength={160} value={f.name} onChange={(e) => set('name', e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label={tr("المشروع")} value={f.projectId} onChange={(e) => set('projectId', e.target.value)}
          options={[{ value: '', label: tr("بلا مشروع") }, ...L.projects.map((p) => ({ value: p.id, label: p.name }))]} />
        <Select label={tr("مدير الخطة")} value={managerId} onChange={(e) => set('managerId', e.target.value)} options={L.users.map((u) => ({ value: u.id, label: u.name }))} />
        <TextInput label={tr("من تاريخ")} type="date" ltr value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
        <TextInput label={tr("إلى تاريخ")} type="date" ltr value={f.endDate} onChange={(e) => set('endDate', e.target.value)} hint={tr("التاريخان يفتحان المتابعة الأسبوعية")} />
      </div>
      {members && (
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
        </fieldset>
      )}
    </div>
  );
}

const usePlanForm = () => {
  const [f, setF] = useState<PlanForm>(EMPTY);
  const set = <K extends keyof PlanForm>(k: K, v: PlanForm[K]) => setF((x) => ({ ...x, [k]: v }));
  return [f, set, setF] as const;
};

const STATUS_LABEL: Record<ImportStatus, string> = { todo: tr("جديدة"), doing: tr("قيد العمل"), done: tr("منجزة") };

/** استيراد خطة من Excel: اختيار الملف ← الأعمدة والأشخاص ← معاينة ← إنشاء الخطة */
export function PlanImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const lk = useApi<PlanLookups>('tsk.plan.lookups');
  const [file, setFile] = useState<{ name: string; sheets: Sheet[] } | null>(null);
  const [choice, setChoice] = useState<{ sheet?: string; cols?: Partial<Record<ImportField, number>> }>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [people, setPeople] = useState<Record<string, ImportChoice>>({});
  const [f, set, setF] = usePlanForm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const commit = useAction<Record<string, unknown>, { id: string; tasks: number }>('tsk.plan.import.commit', {
    invalidate: KEYS, silentError: true, success: (r) => tr("أُنشئت الخطة. المهام: {0}", r.tasks), onSuccess: (r) => { onClose(); onDone(r.id); }
  });

  const run = async (sheets: Sheet[], next: typeof choice) => {
    const mine = ++seq.current;
    setChoice(next); setError(''); setBusy(true);
    try {
      const r = await api<ImportPreview>('tsk.plan.import.preview', { sheets, ...next });
      if (mine === seq.current) setPreview(r);
    } catch (e) {
      if (mine === seq.current) { setPreview(null); setError(errorText(e)); }
    } finally { if (mine === seq.current) setBusy(false); }
  };
  const pick = async (x: File | undefined) => {
    if (!x) return;
    setPreview(null); setPeople({}); setError('');
    try {
      const sheets = await readSheets(x);
      setFile({ name: x.name, sheets });
      setF((v) => ({ ...v, name: v.name || x.name.replace(/\.[^.]+$/, '') }));
      await run(sheets, {});
    } catch {
      setError(tr("تعذّرت قراءة الملف. ارفع ملف Excel (.xlsx) أو CSV."));
    }
  };
  const column = (key: ImportField, value: string) => {
    if (file && preview) run(file.sheets, { sheet: preview.sheet, cols: { ...preview.cols, [key]: Number(value) } });
  };

  const L = lk.data;
  const choiceOf = (key: string): ImportChoice => people[key] || preview?.people.find((p) => p.key === key)?.suggest || { type: 'external', id: '' };
  const valueOf = (c: ImportChoice) => (c.type === 'user' ? 'u:' + c.id : c.type);
  const fromValue = (v: string): ImportChoice => (v.startsWith('u:') ? { type: 'user', id: v.slice(2) } : { type: v === 'skip' ? 'skip' : 'external', id: '' });
  const nameOf = (key: string) => {
    const c = choiceOf(key);
    return c.type === 'user' ? L?.users.find((u) => u.id === c.id)?.name || key : c.type === 'skip' ? '' : key;
  };
  const columnOptions = (preview?.columns || []).map((c) => ({ value: String(c.index), label: `${c.label || tr("العمود {0}", c.index + 1)}${c.sample ? ' — ' + c.sample : ''}` }));
  const fields: { key: ImportField; label: string; need?: boolean }[] = [
    { key: 'title', label: tr("عمود المهمة"), need: true }, { key: 'section', label: tr("عمود المحور") }, { key: 'people', label: tr("عمود المسؤول أو المكلف") },
    { key: 'status', label: tr("عمود الحالة") }, { key: 'details', label: tr("عمود التفاصيل") }, { key: 'due', label: tr("عمود الموعد") }
  ];
  const ready = !!preview && !!L && preview.tasks.length > 0 && !!f.name.trim() && !busy;
  return (
    <Dialog open wide onClose={onClose} title={tr("استيراد خطة من Excel")}
      footer={<>
        <Button variant="primary" className="flex-1" disabled={!ready} loading={commit.isPending}
          onClick={() => {
            setError('');
            commit.mutate({
              sheets: file!.sheets, sheet: preview!.sheet, cols: preview!.cols, ...f, managerId: f.managerId || L!.me,
              people: Object.fromEntries(preview!.people.map((p) => [p.key, choiceOf(p.key)]))
            }, { onError: (e) => setError(e.message) });
          }}>{tr("إنشاء الخطة")}</Button>
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
      </>}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line-strong p-4">
          <Icon name="file" />
          <span className="min-w-0 flex-1 text-[13px]">{file ? <b>{file.name}</b> : tr("ملف الخطة: محور ومهمة ومسؤول لكل صف (Excel أو CSV)")}</span>
          <Button size="sm" loading={busy} onClick={() => input.current?.click()}>{file ? tr("ملف آخر") : tr("اختيار الملف")}</Button>
          <input ref={input} type="file" accept={FILES} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        {(error || lk.isError) && <ErrorBox message={error || errorText(lk.error)} />}
        {preview && file && (
          L ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {preview.sheets.length > 1 && (
                  <Select label={tr("الورقة")} value={preview.sheet} onChange={(e) => run(file.sheets, { sheet: e.target.value })}
                    options={preview.sheets.map((s) => ({ value: s.name, label: s.name }))} />
                )}
                {fields.map((x) => (
                  <Select key={x.key} label={x.label} value={String(preview.cols[x.key])} onChange={(e) => column(x.key, e.target.value)}
                    options={x.need ? [{ value: '-1', label: tr("اختر العمود") }, ...columnOptions] : [{ value: '-1', label: tr("لا يوجد") }, ...columnOptions]} />
                ))}
              </div>
              <p className="m-0 rounded-lg bg-chip px-3 py-2 text-[13px]">
                {tr("مهام: {0} · محاور: {1} · أشخاص: {2}", preview.tasks.length, preview.sections.length, preview.people.length)}
                {preview.unreadDates > 0 && <span className="ms-2 text-warn">{tr("مواعيد لم تُقرأ: {0}", preview.unreadDates)}</span>}
              </p>
              <PlanFields L={L} f={f} set={set} />
              {preview.people.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="m-0 text-[14px] font-semibold">{tr("الأشخاص في الملف ({0})", preview.people.length)}</h3>
                  <p className="m-0 text-[12px] text-muted">{tr("من طابق اسمه مستخدماً يصير عضواً ومسؤولاً عن مهامه، والبقية أعضاء خارجيون. راجع الأسماء.")}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {preview.people.map((p) => (
                      <Select key={p.key} label={tr("{0} (المهام: {1})", p.key, p.count)} value={valueOf(choiceOf(p.key))}
                        hint={p.similar.length > 0 && choiceOf(p.key).type === 'external' ? tr("يشبه: {0}. اختره إن كان هو.", p.similar.join('، ')) : undefined}
                        onChange={(e) => setPeople((m) => ({ ...m, [p.key]: fromValue(e.target.value) }))}
                        options={[{ value: 'external', label: tr("عضو خارجي") }, { value: 'skip', label: tr("تجاهل") }, ...L.users.map((u) => ({ value: 'u:' + u.id, label: u.name }))]} />
                    ))}
                  </div>
                </section>
              )}
              <section className="flex flex-col gap-1">
                <h3 className="m-0 text-[14px] font-semibold">{tr("المهام في الملف ({0})", preview.tasks.length)}</h3>
                <p className="m-0 text-[12px] text-muted">{tr("أعمدة الأسابيع في الملف لا تُستورد؛ تُعبّأ في المتابعة الأسبوعية بعد الإنشاء.")}</p>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-line">
                  <DataTable minWidth={560} head={[tr("المحور"), tr("المهمة"), tr("المنفّذون"), tr("الموعد"), tr("الحالة")]}>
                    {preview.tasks.map((t) => (
                      <tr key={t.row}>
                        <td className="text-[13px]">{t.section || '—'}</td>
                        <td className="text-[13px] font-medium">{t.title}</td>
                        <td className="text-[13px]">{t.people.map(nameOf).filter(Boolean).join('، ') || '—'}</td>
                        <td className="num whitespace-nowrap text-[13px]">{t.due ? dmy(t.due) : '—'}</td>
                        <td><Badge tone={t.status === 'done' ? 'ok' : t.status === 'doing' ? 'info' : 'neutral'}>{STATUS_LABEL[t.status]}</Badge></td>
                      </tr>
                    ))}
                  </DataTable>
                </div>
              </section>
            </>
          ) : <Loader />
        )}
      </div>
    </Dialog>
  );
}

/** خطة جديدة من قالب، وحذف القوالب */
export function TemplateUseDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const lk = useApi<PlanLookups>('tsk.plan.lookups');
  const list = useApi<{ templates: PlanTemplate[] }>('tsk.plan.template.list');
  const [pick, setPick] = useState('');
  const [f, set] = usePlanForm();
  const [error, setError] = useState('');
  const use = useAction<Record<string, unknown>, { id: string; tasks: number }>('tsk.plan.template.use', {
    invalidate: KEYS, silentError: true, success: (r) => tr("أُنشئت الخطة. المهام: {0}", r.tasks), onSuccess: (r) => { onClose(); onDone(r.id); }
  });
  const remove = useAction<{ id: string }>('tsk.plan.template.remove', { invalidate: ['tsk.plan.template.list'], success: tr("حُذف القالب"), onSuccess: () => setPick('') });
  const L = lk.data, templates = list.data?.templates || [];
  const chosen = templates.find((t) => t.id === pick);
  const loadError = lk.isError ? errorText(lk.error) : list.isError ? errorText(list.error) : '';
  return (
    <Dialog open wide onClose={onClose} title={tr("خطة من قالب")}
      onSubmit={() => {
        if (!chosen) return;
        setError('');
        use.mutate({ templateId: chosen.id, ...f, managerId: f.managerId || L?.me }, { onError: (e) => setError(e.message) });
      }}
      footer={<>
        <Button type="submit" variant="primary" className="flex-1" disabled={!chosen || !L || !f.name.trim()} loading={use.isPending}>{tr("إنشاء الخطة")}</Button>
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
      </>}>
      {loadError ? <ErrorLine text={loadError} /> : !L || !list.data ? <Loader /> : !templates.length ? (
        <p className="m-0 text-muted">{tr("لا قوالب بعد. افتح خطة واضغط «حفظ كقالب» لتصير بنيتها قالباً.")}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {templates.map((t) => (
              <li key={t.id} className={cx('flex items-center gap-2 rounded-lg border p-3', t.id === pick ? 'border-accent bg-accent-soft/40' : 'border-line')}>
                <button type="button" aria-pressed={t.id === pick} onClick={() => { setPick(t.id); set('name', f.name || t.name); }} className="min-w-0 flex-1 cursor-pointer bg-transparent p-0 text-start text-fg">
                  <span className="block font-semibold">{t.name}</span>
                  <span className="block text-[12px] text-muted">{tr("المهام: {0} · المحاور: {1} · الأعضاء الخارجيون: {2}", t.tasks, t.sections, t.people)}{t.createdByName ? ' · ' + t.createdByName : ''}</span>
                  {t.description && <span className="block text-[12px] text-muted">{t.description}</span>}
                </button>
                <IconAction icon="trash" danger label={tr("حذف القالب")} disabled={remove.isPending} onClick={() => remove.mutate({ id: t.id })} />
              </li>
            ))}
          </ul>
          {chosen && (
            <>
              <PlanFields L={L} f={f} set={set} />
              <p className="m-0 text-[12px] text-muted">{tr("تُنشأ المهام جديدة ومسؤولها مدير الخطة، ومواعيدها من بداية الخطة. أسندها بعد ذلك لأعضائها.")}</p>
            </>
          )}
          <ErrorLine text={error} />
        </div>
      )}
    </Dialog>
  );
}

/** حفظ بنية الخطة قالباً */
export function SaveTemplateDialog({ planId, planName, onClose }: { planId: string; planName: string; onClose: () => void }) {
  const [name, setName] = useState(planName);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const save = useAction<Record<string, unknown>>('tsk.plan.template.save', {
    invalidate: ['tsk.plan.template.list'], silentError: true, success: tr("حُفظ القالب"), onSuccess: onClose
  });
  return (
    <Dialog open onClose={onClose} title={tr("حفظ كقالب")}
      onSubmit={() => { setError(''); save.mutate({ planId, name, description }, { onError: (e) => setError(e.message) }); }}
      footer={<>
        <Button type="submit" variant="primary" className="flex-1" loading={save.isPending} disabled={!name.trim()}>{tr("حفظ القالب")}</Button>
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
      </>}>
      <div className="flex flex-col gap-3">
        <TextInput label={tr("اسم القالب")} required autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <Textarea label={tr("الوصف (اختياري)")} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} className="[&_textarea]:min-h-[64px]" />
        <p className="m-0 text-[12px] text-muted">{tr("يحفظ المحاور والأعضاء الخارجيين والمهام (بلا الحالات والأسابيع والمستخدمين)، ومواعيدها بالأيام من بداية الخطة.")}</p>
        <ErrorLine text={error} />
      </div>
    </Dialog>
  );
}
