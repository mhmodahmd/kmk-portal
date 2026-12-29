import { Fragment, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { IS_EN, tr } from '../../lib/i18n';
import { api, ApiError } from '../../lib/api';
import { useAction, useApi } from '../../lib/useApi';
import { dmy } from '../../lib/format';
import { Button } from '../../ui/Button';
import { Badge, Card, EmptyState, ErrorBox, Loader, PageHeader } from '../../ui/Display';
import { DataTable, FilterBar, Segmented, useStoredView } from '../../ui/Controls';
import { Bars, Kpi } from '../../ui/Dashboard';
import { Dialog, useToast } from '../../ui/Overlay';
import { cx } from '../../ui/cx';
import { downloadCsv } from '../attendance/shared';
import { StatusBadge, TASK_KEYS, TaskDialog } from './shared';
import { PeopleDialog, PlanDialog, SectionsDialog } from './PlanDialogs';
import { SaveTemplateDialog } from './PlanImportDialogs';
import type { PlanDetail, SlotState, TaskStatus, TaskView } from './types';
import { Menu } from '../../ui/Menu';
import { useCrumb } from '../../lib/useCrumb';
import { useViewState } from '../../lib/viewState';

type View = 'table' | 'weeks';
type Filter = 'all' | 'open' | 'overdue' | 'done';

const SLOT_LABEL: Record<SlotState | 'late', string> = { planned: tr("مخطط"), doing: tr("جارٍ"), done: tr("تم"), late: tr("متأخر") };
const SLOT_CLASS: Record<SlotState | 'late', string> = { planned: 'bg-chip text-fg', doing: 'bg-accent-soft text-accent-fg', done: 'bg-ok-bg text-ok', late: 'bg-bad-bg text-bad' };
/** ترتيب النقر على خانة الأسبوع */
const NEXT_SLOT: Record<string, SlotState | ''> = { '': 'planned', planned: 'doing', doing: 'done', done: '' };

/** رأس عمود التسلسل: «م» في الإنجليزية محجوزة لـ PM */
const SERIAL = IS_EN ? '#' : tr("م");
const performersText = (t: TaskView) => t.performers.map((p) => p.name).join('، ');
const dayMonth = (d: string) => dmy(d).slice(0, 5);

export default function PlanPage() {
  const { id = '' } = useParams();
  const q = useApi<PlanDetail>('tsk.plan.get', { id });
  const nav = useNavigate();
  const [view, setView] = useStoredView<View>('kmk.plan.view', ['table', 'weeks'], 'table');
  const [person, setPerson] = useViewState('plan.' + id + '.person', '');
  const [filter, setFilter] = useViewState<Filter>('plan.' + id + '.filter', 'all');
  const [search, setSearch] = useViewState('plan.' + id + '.q', '');
  const [dialog, setDialog] = useState<'' | 'task' | 'sections' | 'people' | 'plan' | 'template'>('');
  const [statusOf, setStatusOf] = useState<TaskView | null>(null);

  useCrumb(q.data?.plan.name);
  if (q.isError) return <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <Loader />;
  const data = q.data;
  const { plan, sections, can, weeks } = data;
  const s = search.trim().toLowerCase();
  const rows = data.tasks.filter((t) => {
    if (t.status === 'cancelled') return false;
    if (person && !t.performers.some((p) => p.id === person) && t.assigneeId !== person) return false;
    if (filter === 'open' && t.status === 'done') return false;
    if (filter === 'overdue' && !t.overdue) return false;
    if (filter === 'done' && t.status !== 'done') return false;
    return !s || [t.title, t.number, t.description, t.sectionName, t.assigneeName, performersText(t)].join(' ').toLowerCase().includes(s);
  });
  const sectionNames = sections.map((x) => x.id);
  const groups = [...sections.map((x) => ({ id: x.id, name: x.name, total: x.total, done: x.done })), { id: '', name: tr("بلا محور"), total: 0, done: 0 }]
    .map((g) => ({ ...g, rows: rows.filter((t) => (g.id ? t.sectionId === g.id : !sectionNames.includes(t.sectionId))) }))
    .filter((g) => g.rows.length);
  // الرقم المتسلسل «م» بترتيب العرض كما في الجدول الأصلي
  const serial = new Map(groups.flatMap((g) => g.rows).map((t, i) => [t.id, i + 1]));
  const weekly = view === 'weeks' && weeks.length > 0;
  const slotOf = new Map(data.slots.map((x) => [x.taskId + '|' + x.week, x]));

  const exportCsv = () => {
    const ordered = groups.flatMap((g) => g.rows);
    const base = (t: TaskView) => [serial.get(t.id) || 0, t.sectionName, t.title];
    if (weekly) {
      downloadCsv(plan.name + '.csv', [
        [SERIAL, tr("المحور"), tr("المهمة"), tr("المنفّذون"), ...weeks.map((w) => dayMonth(w.from) + ' – ' + dayMonth(w.to))],
        ...ordered.map((t) => [...base(t), performersText(t), ...weeks.map((w) => { const x = slotOf.get(t.id + '|' + w.key); return x ? SLOT_LABEL[x.late ? 'late' : x.state] : ''; })])
      ]);
    } else {
      downloadCsv(plan.name + '.csv', [
        [SERIAL, tr("المحور"), tr("المهمة"), tr("التفاصيل"), tr("المنفّذون"), tr("المسؤول"), tr("الموعد"), tr("الحالة")],
        ...ordered.map((t) => [...base(t), t.description, performersText(t), t.assigneeName, t.dueDate ? dmy(t.dueDate) : '', t.statusLabel])
      ]);
    }
  };

  const subtitle = [plan.projectName, plan.startDate && plan.endDate ? dmy(plan.startDate) + ' – ' + dmy(plan.endDate) : '', tr("مدير الخطة: {0}", plan.managerName)].filter(Boolean).join(' · ');
  const performers = data.people.filter((p) => p.total > 0);

  return (
    <div className="flex flex-col gap-4">
      {/* الجدول الأسبوعي عريض: يُطبع بالعرض */}
      {weekly && <style>{'@media print { @page { size: A4 landscape; } }'}</style>}
      <PageHeader title={plan.name} subtitle={subtitle}
        actions={<div className="no-print flex flex-wrap gap-2">
          {can.manage && !plan.archived && <Button variant="primary" icon="plus" onClick={() => setDialog('task')}>{tr("مهمة جديدة")}</Button>}
          {can.manage && <Button icon="list" onClick={() => setDialog('sections')}>{tr("المحاور")}</Button>}
          <Menu label={tr("إجراءات الخطة")} width={240} items={[
            can.manage && { label: tr("تعديل الخطة"), icon: 'edit', onClick: () => setDialog('plan') },
            can.manage && { label: tr("الأعضاء الخارجيون"), icon: 'users', onClick: () => setDialog('people') },
            can.manage && { label: tr("حفظ كقالب"), icon: 'copy', onClick: () => setDialog('template') },
            { label: tr("طباعة"), icon: 'printer', divider: true, disabled: !rows.length, onClick: () => window.print() },
            { label: tr("تصدير Excel"), icon: 'download', disabled: !rows.length, onClick: exportCsv }
          ]} />
        </div>} />
      {plan.archived && <div className="rounded-lg bg-warn-bg px-3 py-2.5 text-warn">{tr("الخطة مؤرشفة.")}</div>}
      {plan.description && <p className="m-0 whitespace-pre-wrap text-muted">{plan.description}</p>}

      <div className="no-print grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={tr("نسبة الإنجاز")} value={plan.stats.progress + '%'} icon="check" tone="ok" foot={tr("أُنجز {0} من {1}", plan.stats.done, plan.stats.total)} />
        <Kpi label={tr("قيد العمل")} value={plan.stats.doing} icon="clock" />
        <Kpi label={tr("متأخرة")} value={plan.stats.overdue} icon="alert" tone={plan.stats.overdue ? 'bad' : 'info'} strong />
        <Kpi label={tr("لم تبدأ")} value={plan.stats.total - plan.stats.done - plan.stats.doing} icon="tasks" />
      </div>
      {(sections.length > 0 || performers.length > 0) && (
        <details className="no-print rounded-xl border border-line bg-surface">
          <summary className="cursor-pointer px-5 py-3.5 font-semibold">{tr("الإنجاز حسب المحور والمنفّذ")}</summary>
          <div className="grid gap-5 px-5 pb-5 md:grid-cols-2">
            <Bars max={100} rows={sections.filter((x) => x.total).map((x) => ({ key: x.id, label: x.name, value: Math.round(x.done * 100 / x.total), display: x.done + '/' + x.total, tone: x.done === x.total ? 'ok' : 'accent' }))} />
            <Bars max={100} empty={tr("لا منفّذين على المهام بعد")} rows={performers.map((p) => ({
              key: p.id, label: p.name, value: Math.round(p.done * 100 / p.total), display: p.done + '/' + p.total,
              sub: p.overdue ? tr("متأخرة: {0}", p.overdue) : undefined, tone: p.overdue ? 'bad' : 'accent'
            }))} />
          </div>
        </details>
      )}

      <FilterBar id="plan-search" search={search} onSearch={setSearch} placeholder={tr("بحث في الخطة")} count={tr("{0} مهمة", rows.length)}
        lead={<Segmented label={tr("طريقة العرض")} value={view} onChange={setView} options={[{ value: 'table', label: tr("جدول المحاور") }, { value: 'weeks', label: tr("المتابعة الأسبوعية") }]} />}
        filters={[
          { key: 'state', label: tr("الحالة"), value: filter, idle: 'all', onChange: (v) => setFilter(v as Filter), options: [{ value: 'all', label: tr("الكل") }, { value: 'open', label: tr("غير المنجزة") }, { value: 'overdue', label: tr("متأخرة") }, { value: 'done', label: tr("المنجزة") }] },
          { key: 'person', label: tr("الشخص"), value: person, onChange: setPerson, options: [{ value: '', label: tr("الكل") }, ...data.people.map((p) => ({ value: p.id, label: p.name }))] }
        ]} />

      {view === 'weeks' && !weeks.length && <Card><EmptyState title={tr("حدّد تاريخي الخطة")} body={tr("المتابعة الأسبوعية تحتاج «من تاريخ» و«إلى تاريخ» من «تعديل الخطة».")} /></Card>}
      {!(view === 'weeks' && !weeks.length) && (
        <Card padded={false} className="print-table">
          {!rows.length ? (
            <EmptyState title={data.tasks.length ? tr("لا مهام بهذه التصفية") : tr("لا مهام في الخطة بعد")}
              body={data.tasks.length || !can.manage ? undefined : tr("ابدأ بإضافة المحاور والمنفّذين الخارجيين، ثم المهام.")} />
          ) : weekly ? (
            <WeekTable data={data} groups={groups} serial={serial} />
          ) : (
            <DataTable minWidth={760} title={1} head={[SERIAL, tr("المهمة"), tr("المنفّذون"), tr("المسؤول"), tr("الموعد"), tr("الحالة")]}>
              {groups.map((g) => (
                <Fragment key={g.id || 'none'}>
                  <tr className="bg-chip">
                    <td colSpan={6} className="font-bold">{g.name}{g.total > 0 && <span className="ms-2 text-[12px] font-normal text-muted num">{g.done}/{g.total}</span>}</td>
                  </tr>
                  {g.rows.map((t) => (
                    <tr key={t.id} className="align-top">
                      <td data-skip className="num text-muted">{serial.get(t.id)}</td>
                      <td className="min-w-[220px]">
                        <Link to={'/tasks/' + t.id} className={cx('font-medium text-fg no-underline hover:underline', t.status === 'done' && 'text-muted')}>{t.title}</Link>
                        {t.description && <div className="whitespace-pre-wrap text-[12px] text-muted">{t.description}</div>}
                      </td>
                      <td>{performersText(t) || '—'}</td>
                      <td className="whitespace-nowrap">{t.assigneeName}</td>
                      <td className={cx('num whitespace-nowrap', t.overdue && 'font-semibold text-bad')}>{t.dueDate ? dmy(t.dueDate) : '—'}</td>
                      <td>
                        {t.canWork ? (
                          <button type="button" onClick={() => setStatusOf(t)} aria-label={tr("تغيير حالة «{0}»", t.title)} className="inline-flex min-h-8 cursor-pointer items-center"><StatusBadge t={t} /></button>
                        ) : <StatusBadge t={t} />}
                        {t.overdue && <span className="ms-1"><Badge tone="bad">{tr("متأخرة")}</Badge></span>}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </DataTable>
          )}
        </Card>
      )}
      {weekly && rows.length > 0 && <p className="no-print m-0 text-[13px] text-muted">{tr("اضغط خانة الأسبوع لتبديلها: مخطط ← جارٍ ← تم ← فارغة. «متأخر»: انتهى الأسبوع ولم تتم.")}</p>}

      {dialog === 'task' && <TaskDialog open onClose={() => setDialog('')} onSaved={() => undefined} initial={{ planId: plan.id, projectId: plan.projectId }} />}
      {dialog === 'sections' && <SectionsDialog data={data} onClose={() => setDialog('')} />}
      {dialog === 'people' && <PeopleDialog data={data} onClose={() => setDialog('')} />}
      {dialog === 'plan' && <PlanDialog plan={plan} canRemove={can.remove} onClose={() => setDialog('')} onRemoved={() => nav('/tasks/plans')} />}
      {dialog === 'template' && <SaveTemplateDialog planId={plan.id} planName={plan.name} onClose={() => setDialog('')} />}
      {statusOf && <StatusDialog t={statusOf} onClose={() => setStatusOf(null)} />}
    </div>
  );
}

/** تغيير الحالة من صف الجدول */
function StatusDialog({ t, onClose }: { t: TaskView; onClose: () => void }) {
  const act = useAction<{ id: string; status: TaskStatus }, TaskView>('tsk.status', {
    invalidate: TASK_KEYS, success: (r) => (r.review ? tr("أُرسلت للمراجعة") : tr("حُدّثت الحالة")), onSuccess: onClose
  });
  const direct = t.canManage || (t.directDone && t.mine);
  // المنجزة المعتمدة والملغاة يعيد فتحها من يديرها (أو مسؤولها في خطة بلا اعتماد)
  const locked = t.status === 'done' && !direct;
  const options: { to: TaskStatus; label: string }[] = [
    { to: 'todo', label: tr("لم تبدأ") }, { to: 'doing', label: tr("قيد العمل") },
    { to: 'done', label: direct ? tr("منجزة") : tr("إنجاز وإرسال للمراجعة") },
    ...(t.canManage ? [{ to: 'cancelled' as TaskStatus, label: tr("إلغاء المهمة") }] : [])
  ];
  return (
    <Dialog open onClose={onClose} title={t.title} footer={<Button variant="ghost" onClick={onClose}>{tr("إغلاق")}</Button>}>
      <div className="flex flex-col gap-2">
        {locked ? <p className="m-0 text-muted">{tr("المهمة منجزة ومعتمدة. يعيد فتحها من أسندها.")}</p> : options.map((o) => (
          <Button key={o.to} variant={o.to === t.status ? 'primary' : 'secondary'} disabled={act.isPending || o.to === t.status}
            loading={act.isPending && act.variables?.status === o.to} onClick={() => act.mutate({ id: t.id, status: o.to })}>{o.label}</Button>
        ))}
      </div>
    </Dialog>
  );
}

/** المتابعة الأسبوعية: سطر لكل مهمة وعمود لكل أسبوع */
function WeekTable({ data, groups, serial }: { data: PlanDetail; groups: { id: string; name: string; rows: TaskView[] }[]; serial: Map<string, number> }) {
  const qc = useQueryClient();
  const toast = useToast();
  // ما نُقر ولم يردّ الخادم عليه بعد: يظهر فوراً وتُعطّل خانته
  const [pending, setPending] = useState<Record<string, SlotState | ''>>({});
  const slotOf = new Map(data.slots.map((x) => [x.taskId + '|' + x.week, x]));
  const click = async (taskId: string, week: string, current: SlotState | '') => {
    const key = taskId + '|' + week, next = NEXT_SLOT[current];
    setPending((p) => ({ ...p, [key]: next }));
    try {
      await api('tsk.plan.slot', { taskId, week, state: next });
      await qc.invalidateQueries({ queryKey: ['tsk.plan.get'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : tr("تعذّر تنفيذ الإجراء."), 'bad');
    } finally {
      setPending((p) => { const n = { ...p }; delete n[key]; return n; });
    }
  };
  return (
    <DataTable minWidth={460 + data.weeks.length * 86}
      head={[SERIAL, tr("المحور"), tr("المهمة"), tr("المنفّذون"), ...data.weeks.map((w) => ({ key: w.key, label: <span className="num">{dayMonth(w.from)} – {dayMonth(w.to)}</span> }))]}>
      {groups.flatMap((g) => g.rows).map((t) => (
        <tr key={t.id}>
          <td data-skip className="num text-muted">{serial.get(t.id)}</td>
          <td>{t.sectionName || '—'}</td>
          <td className="min-w-[180px]"><Link to={'/tasks/' + t.id} className="font-medium text-fg no-underline hover:underline">{t.title}</Link></td>
          <td>{performersText(t) || '—'}</td>
          {data.weeks.map((w) => {
            const key = t.id + '|' + w.key, saved = slotOf.get(key), busy = key in pending;
            const state: SlotState | '' = busy ? pending[key] : saved?.state || '';
            const shown = state && !busy && saved?.late ? 'late' : state;
            const label = shown ? SLOT_LABEL[shown] : '';
            const box = cx('inline-flex h-9 w-full min-w-[64px] items-center justify-center rounded-md text-[12px] font-semibold', shown ? SLOT_CLASS[shown] : 'border border-dashed border-line print:border-0');
            const today = data.today >= w.from && data.today <= w.to;
            return (
              <td key={w.key} className={cx('!px-1.5 text-center', today && 'bg-accent-soft/40')}>
                {t.canWork ? (
                  <button type="button" disabled={busy} onClick={() => click(t.id, w.key, state)} className={cx(box, 'cursor-pointer', busy && 'opacity-60')}
                    aria-label={tr("{0}، أسبوع {1}: {2}", t.title, dayMonth(w.from), label || tr("فارغة"))}>{label}</button>
                ) : <span className={box}>{label}</span>}
              </td>
            );
          })}
        </tr>
      ))}
    </DataTable>
  );
}
