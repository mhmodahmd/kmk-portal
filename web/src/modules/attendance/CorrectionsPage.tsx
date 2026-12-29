import { tr } from '../../lib/i18n';
import { RequestSteps } from '../../ui/Timeline';
import { useState } from 'react';
import type { Correction } from '../../lib/types';
import { dmy, relativeTime } from '../../lib/format';
import { useAction, useApi } from '../../lib/useApi';
import { Avatar, Badge, Card, CardHeader, EmptyState, ErrorBox, ListRow, Skeleton } from '../../ui/Display';
import { Segmented } from '../../ui/Controls';
import { Button } from '../../ui/Button';
import { ReviewLink } from '../../ui/Review';
import { CORR_TONE, CorrectionDialog, useAttendanceScope } from './shared';

function times(c: Correction) {
  return [c.inTime && tr("الحضور {0}", c.inTime), c.outTime && tr("الانصراف {0}", c.outTime)].filter(Boolean).join(' · ');
}

export default function CorrectionsPage() {
  const { canSeeTeam } = useAttendanceScope();
  const [creating, setCreating] = useState(false);
  const mine = useApi<Correction[]>('att.correction.mine');
  const cancel = useAction('att.correction.cancel', { invalidate: ['att.correction.mine', 'att.today'], success: tr("أُلغي الطلب") });

  return (
    <div className="flex flex-col gap-5">
      {canSeeTeam && <TeamCorrections />}
      <Card padded={false}>
        <CardHeader title={tr("طلباتي")} action={<Button size="sm" variant="primary" icon="plus" onClick={() => setCreating(true)}>{tr("طلب تصحيح")}</Button>} />
        {mine.isError && <div className="px-5 pb-4"><ErrorBox message={(mine.error as Error).message} /></div>}
        {mine.isPending ? <div className="p-5"><Skeleton className="h-10" /></div> : !mine.data?.length ? (
          <EmptyState title={tr("لا طلبات تصحيح")} body={tr("إذا نسيت البصمة أو سُجّل وقت خطأ، اطلب تصحيحه هنا خلال 31 يوماً.")} />
        ) : mine.data.map((c) => (
          <ListRow key={c.id}
            title={<>{c.kindLabel} · <span className="font-normal text-muted">{c.dayName} {dmy(c.date)}</span></>}
            sub={<>{times(c)}{c.reason ? ' · ' + c.reason : ''}</>}
            note={<RequestSteps wf={c.wf} steps={c.steps} />}
            badge={<Badge tone={CORR_TONE[c.status]}>{c.statusLabel}</Badge>}
            actions={(c.status === 'pending' || c.status === 'in_chain' || c.status === 'returned') && <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate({ id: c.id })}>{tr("إلغاء الطلب")}</Button>} />
        ))}
      </Card>
      <CorrectionDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function TeamCorrections() {
  const [status, setStatus] = useState<'pending' | 'all'>('pending');
  const q = useApi<Correction[]>('att.correction.list', { status });
  return (
    <Card padded={false}>
      <CardHeader title={tr("طلبات الموظفين")} action={<Segmented label={tr("الحالة")} value={status} onChange={setStatus} options={[{ value: 'pending', label: tr("بانتظار القرار") }, { value: 'all', label: tr("الكل") }]} />} />
      {q.isPending ? <div className="p-5"><Skeleton className="h-10" /></div> : !q.data?.length ? (
        <EmptyState title={status === 'pending' ? tr("لا طلبات بانتظار قرارك") : tr("لا طلبات")} />
      ) : q.data.map((c) => (
        <ListRow key={c.id} leading={<Avatar name={c.name} size={34} />}
          title={<>{c.name} · <span className="font-normal">{c.kindLabel}</span></>}
          sub={<>{c.dayName} {dmy(c.date)} · {times(c)} · {relativeTime(c.createdAt)}</>}
          note={<RequestSteps wf={c.wf} steps={c.steps} />}
          badge={<Badge tone={CORR_TONE[c.status]}>{c.statusLabel}</Badge>}
          actions={c.status === 'pending' && <ReviewLink kind="att.correction" id={c.id} />} />
      ))}
    </Card>
  );
}
