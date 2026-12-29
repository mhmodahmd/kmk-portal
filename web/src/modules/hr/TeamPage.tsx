import { tr } from '../../lib/i18n';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { HrTeam } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { Avatar, Badge, Card, CardHeader, EmptyState, ErrorBox, Loader } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { ReviewLink } from '../../ui/Review';
import { LeaveRow, OtDialog, OtRow } from './shared';

export default function TeamPage() {
  const q = useApi<HrTeam>('hr.team');
  const [otOpen, setOtOpen] = useState(false);
  if (q.isError) return <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <Loader />;
  const { members, leaves, overtime } = q.data;
  const pendingLeaves = leaves.filter((l) => l.status === 'pending_manager');
  const pendingOt = overtime.filter((o) => o.status === 'pending');
  return (
    <div className="flex flex-col gap-4">
      {(pendingLeaves.length > 0 || pendingOt.length > 0) && (
        <Card padded={false}>
          <CardHeader title={tr("بانتظار قرارك")} action={<Badge tone="warn">{pendingLeaves.length + pendingOt.length}</Badge>} />
          {pendingLeaves.map((l) => <LeaveRow key={l.id} l={l} showName actions={<ReviewLink kind="hr.leave" id={l.id} />} />)}
          {pendingOt.map((o) => <OtRow key={o.id} o={o} showName actions={<ReviewLink kind="hr.ot" id={o.id} />} />)}
        </Card>
      )}

      <Card padded={false}>
        <CardHeader title={tr("أعضاء الفريق ({0})", members.length)} action={<Button size="sm" icon="plus" onClick={() => setOtOpen(true)}>{tr("تسجيل إضافي")}</Button>} />
        {!members.length ? <EmptyState title={tr("لا أعضاء في فريقك")} /> : (
          <div className="grid grid-cols-1 gap-px border-t border-line bg-line sm:grid-cols-2">
            {members.map((m) => (
              <Link key={m.id} to={`/attendance/report/${m.id}`} className="flex items-center gap-3 bg-surface px-5 py-3.5 text-fg no-underline hover:bg-chip/40">
                <Avatar name={m.fullName} size={36} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{m.fullName}</span>
                  <span className="truncate text-[13px] text-muted">{m.jobTitle || '—'}{m.shiftName ? ' · ' + m.shiftName : ''}</span>
                </span>
                {m.status !== 'active' && <Badge>{m.statusLabel}</Badge>}
              </Link>
            ))}
          </div>
        )}
      </Card>

      <Card padded={false}>
        <CardHeader title={tr("إجازات الفريق")} />
        {!leaves.length ? <EmptyState title={tr("لا إجازات")} /> : leaves.slice(0, 30).map((l) => <LeaveRow key={l.id} l={l} showName />)}
      </Card>
      <Card padded={false}>
        <CardHeader title={tr("العمل الإضافي للفريق")} />
        {!overtime.length ? <EmptyState title={tr("لا طلبات")} /> : overtime.slice(0, 30).map((o) => <OtRow key={o.id} o={o} showName />)}
      </Card>
      <OtDialog open={otOpen} onClose={() => setOtOpen(false)} employees={members.filter((m) => m.status !== 'terminated')} />
    </div>
  );
}
