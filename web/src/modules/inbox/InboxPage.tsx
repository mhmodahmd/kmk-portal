import { tr } from '../../lib/i18n';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import type { InboxItem, Review } from '../../lib/types';
import { relativeTime } from '../../lib/format';
import { useApi } from '../../lib/useApi';
import { Avatar, Badge, Card, EmptyState, ErrorBox, Loader, Skeleton } from '../../ui/Display';
import { Icon } from '../../ui/Icon';
import { cx } from '../../ui/cx';
import { ReviewPanel } from './ReviewPanel';

/** القائمة والطلب جنباً إلى جنب من هذا العرض، وتحته كل منهما صفحة */
const WIDE = '(min-width: 1280px)';
const useWide = () => useSyncExternalStore((cb) => { const m = window.matchMedia(WIDE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => window.matchMedia(WIDE).matches);

/** صندوق الموافقات (/inbox) وصفحة القرار (/inbox/:kind/:id) */
export default function InboxPage() {
  const { kind = '', id = '' } = useParams();
  const wide = useWide();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['inbox.list'], queryFn: () => api<InboxItem[]>('inbox.list'), staleTime: 15_000 });
  const [filter, setFilter] = useState('all');
  const items = q.data || [];
  const modules = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((x) => m.set(x.moduleLabel, (m.get(x.moduleLabel) || 0) + 1));
    return [...m.entries()];
  }, [items]);
  const live = modules.some(([k]) => k === filter) ? filter : 'all';
  const visible = items.filter((x) => live === 'all' || x.moduleLabel === live);
  const opened = kind && id ? { kind, id } : null;
  const sel = opened || (wide && visible[0] ? { kind: visible[0].kind, id: visible[0].refId } : null);
  const done = () => nav('/inbox', { replace: true });

  if (opened && !wide) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        <BackToInbox />
        <Decision key={kind + id} kind={kind} id={id} onDone={done} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[22px] font-bold sm:text-[24px]">{tr("صندوق الموافقات")}</h1>
        <span className="text-muted">{tr("كل ما ينتظر قرارك من كل الوحدات في مكان واحد")}</span>
      </div>
      {q.isError && <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />}

      {items.length > 0 && modules.length > 1 && (
        <div role="tablist" aria-label={tr("تصفية حسب النوع")} className="flex flex-wrap gap-2">
          {[['all', tr("الكل"), items.length] as const, ...modules.map(([k, n]) => [k, k, n] as const)].map(([key, label, count]) => (
            <button key={key} type="button" role="tab" aria-selected={live === key} onClick={() => { setFilter(key); if (opened) done(); }}
              className={cx('inline-flex h-11 items-center gap-2 rounded-full px-3.5 font-medium cursor-pointer sm:h-9', live === key ? 'bg-fg text-bg' : 'border border-line bg-surface')}>
              {label}<span className={cx('rounded-full px-1.5 text-[12px] font-semibold', live === key ? 'bg-bg text-fg' : 'bg-chip text-muted')}>{count}</span>
            </button>
          ))}
        </div>
      )}

      {q.isPending ? (
        <Card className="flex flex-col gap-4">{[0, 1, 2].map((i) => <div key={i} className="flex items-center gap-3"><Skeleton className="h-9 w-9 rounded-full" /><Skeleton className="h-4 flex-1" /></div>)}</Card>
      ) : items.length === 0 && !opened ? (
        !q.isError && <Card><EmptyState title={tr("لا شيء ينتظر قرارك")} body={tr("تصل هنا طلبات الإجازات والعمل الإضافي وتصحيح البصمة والعهد والسندات والمستندات ومراجعة المهام.")} /></Card>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
          <Card padded={false} className="min-w-0 overflow-hidden xl:sticky xl:top-20">
            <nav aria-label={tr("الطلبات")} className="flex flex-col xl:max-h-[calc(100vh-7rem)] xl:overflow-y-auto">
              {visible.map((x) => {
                const on = !!sel && sel.kind === x.kind && sel.id === x.refId;
                return (
                  <Link key={x.id} to={'/inbox/' + x.kind + '/' + x.refId} aria-current={on ? 'true' : undefined}
                    className={cx('flex w-full items-center gap-3 border-t border-line px-4 py-3.5 text-fg no-underline first:border-t-0', on ? 'bg-accent-soft shadow-[inset_-3px_0_0_var(--c-accent)]' : 'hover:bg-chip/50')}>
                    <Avatar name={x.who} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="break-words font-semibold leading-snug">{x.title}</span>
                      <span className="text-[13px] text-muted">{x.who} · {relativeTime(x.createdAt)}</span>
                      <span className="mt-0.5 flex flex-wrap gap-1.5"><Badge>{x.moduleLabel}</Badge>{x.overdue && <Badge tone="bad">{tr("متأخرة")}</Badge>}</span>
                    </span>
                    <Icon name="chevron" size={18} className="shrink-0 text-muted" />
                  </Link>
                );
              })}
              {visible.length === 0 && <span className="px-4 py-5 text-muted">{tr("لا شيء ينتظر قرارك")}</span>}
            </nav>
          </Card>
          {sel && <Decision key={sel.kind + sel.id} kind={sel.kind} id={sel.id} onDone={done} />}
        </div>
      )}
    </div>
  );
}

function BackToInbox() {
  return <Link to="/inbox" className="inline-flex min-h-11 items-center gap-1.5 self-start font-semibold text-accent-fg no-underline"><Icon name="chevron" size={18} className="rotate-180" />{tr("صندوق الموافقات")}</Link>;
}

/** يُقرأ من جديد في كل فتح: قد يكون غيره قرّر، أو تغيّر الرصيد */
function Decision({ kind, id, onDone }: { kind: string; id: string; onDone: () => void }) {
  const q = useApi<Review>('inbox.get', { kind, id }, { gcTime: 0 });
  if (q.isError) {
    const gone = q.error instanceof ApiError && q.error.code === 'NOT_WAITING';
    return gone ? <Card><EmptyState title={q.error.message} body={tr("ربما قُرّر فيه، أو ألغاه صاحبه، أو انتقل إلى شخص آخر.")} action={<Link to="/inbox" className="font-semibold text-accent-fg no-underline">{tr("صندوق الموافقات")}</Link>} /></Card>
      : <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  }
  if (!q.data) return <Loader />;
  return <ReviewPanel r={q.data} onDone={onDone} />;
}
