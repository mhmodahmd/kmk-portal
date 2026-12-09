import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useApi } from '../../lib/useApi';
import { dmy } from '../../lib/format';
import { Button } from '../../ui/Button';
import { Badge, Card, EmptyState, ErrorBox, Loader } from '../../ui/Display';
import { PlanDialog } from './PlanDialogs';
import { PlanImportDialog, TemplateUseDialog } from './PlanImportDialogs';
import type { PlanHead } from './types';

/** خطط العمل التي أنا عضو فيها (مدير المهام يرى الكل) */
export default function PlansPage() {
  const q = useApi<{ plans: PlanHead[]; canCreate: boolean }>('tsk.plan.list');
  const nav = useNavigate();
  const [dialog, setDialog] = useState<'' | 'new' | 'import' | 'template'>('');
  if (q.isError) return <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <Loader />;
  const { plans, canCreate } = q.data;
  const create = canCreate ? <Button variant="primary" icon="plus" onClick={() => setDialog('new')}>{tr("خطة جديدة")}</Button> : undefined;
  const tools = canCreate ? (
    <>
      <Button icon="file" onClick={() => setDialog('import')}>{tr("من ملف Excel")}</Button>
      <Button icon="copy" onClick={() => setDialog('template')}>{tr("من قالب")}</Button>
      {create}
    </>
  ) : undefined;
  return (
    <div className="flex flex-col gap-3">
      {plans.length > 0 && tools && <div className="flex flex-wrap justify-end gap-2">{tools}</div>}
      {!plans.length ? (
        <Card><EmptyState title={tr("لا خطط عمل بعد")} action={tools && <div className="flex flex-wrap justify-center gap-2">{tools}</div>}
          body={canCreate ? tr("اجمع مهام مشروع أو مسابقة أو حفل في خطة واحدة بمحاورها وفريقها.") : tr("تظهر هنا الخطط التي تُضاف إلى فريقها.")} /></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <Link key={p.id} to={'/tasks/plans/' + p.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4 text-fg no-underline hover:border-line-strong">
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0 font-bold leading-snug">{p.name}</span>
                {p.archived && <Badge>{tr("مؤرشفة")}</Badge>}
              </span>
              <span className="flex flex-col gap-0.5 text-[12px] text-muted">
                {p.projectName && <span>{p.projectName}</span>}
                <span>{tr("مدير الخطة: {0}", p.managerName)}</span>
                {p.startDate && p.endDate && <span className="num">{dmy(p.startDate)} – {dmy(p.endDate)}</span>}
              </span>
              <span className="mt-auto flex flex-col gap-1">
                <span className="flex items-center justify-between gap-2 text-[13px]">
                  <span>{tr("أُنجز {0} من {1}", p.stats.done, p.stats.total)}</span>
                  {p.stats.overdue > 0 && <span className="font-semibold text-bad">{tr("متأخرة: {0}", p.stats.overdue)}</span>}
                  <b className="num">{p.stats.progress}%</b>
                </span>
                <span className="h-2 overflow-hidden rounded-full bg-chip"><span className="block h-full rounded-full bg-accent" style={{ width: p.stats.progress + '%' }} /></span>
              </span>
            </Link>
          ))}
        </div>
      )}
      {dialog === 'new' && <PlanDialog onClose={() => setDialog('')} onSaved={(id) => nav('/tasks/plans/' + id)} />}
      {dialog === 'import' && <PlanImportDialog onClose={() => setDialog('')} onDone={(id) => nav('/tasks/plans/' + id)} />}
      {dialog === 'template' && <TemplateUseDialog onClose={() => setDialog('')} onDone={(id) => nav('/tasks/plans/' + id)} />}
    </div>
  );
}
