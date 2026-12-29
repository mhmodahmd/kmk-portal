import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useApi } from '../../lib/useApi';
import { Badge, Card, EmptyState, ErrorBox, StatTile } from '../../ui/Display';
import { relativeTime } from '../../lib/format';
import { Button } from '../../ui/Button';
import { DataTable, FilterBar, Pager, Segmented, TableSkeleton, useTable, rowClick } from '../../ui/Controls';
import { useViewState } from '../../lib/viewState';
import { Money, OpenCustodyDialog, StatusBadge, dateLabel, kwd } from './shared';
import type { CusHome, CusRequest, CustodyView } from './types';

const custodySortValue = (c: CustodyView, k: string) => (k === 'total' ? c.amount + c.carriedBalance : (c as unknown as Record<string, unknown>)[k]);

/** طلبات لم تُفتح عهدها بعد: في السلسلة أو عند المحاسب أو معادة للتعديل */
const UNOPENED: string[] = ['pending', 'in_chain', 'returned'];

/** من ينتظره الطلب: مرحلة السلسلة الجارية ومسؤولوها، وإلا حالته */
const waitingFor = (r: CusRequest) => (r.status === 'in_chain' && r.wf?.stepName
  ? tr("بانتظار {0}", [r.wf.stepName, r.wf.assigneeNames.join('، ')].filter(Boolean).join(' · '))
  : r.statusLabel);

/** المحاسب: كل العهد وما ينتظر الإجراء */
export default function CustodiesPage() {
  const [status, setStatus] = useViewState<'' | 'requests' | 'open' | 'pending' | 'signing' | 'closed'>('cus.all.status', '');
  const [q, setQ] = useViewState('cus.all.q', '');
  const [opening, setOpening] = useState(false);
  const nav = useNavigate();
  const list = useApi<CustodyView[]>('cus.list', {});
  const home = useApi<CusHome>('cus.home');
  const requests = useApi<CusRequest[]>('cus.request.list', {});
  const unopened = useMemo(() => (requests.data || []).filter((r) => UNOPENED.includes(r.status)), [requests.data]);
  const asked = !status || status === 'requests' ? unopened.filter((r) => !q || r.employeeName.includes(q.trim())) : [];
  const rows = useMemo(() => (list.data || []).filter((c) => (!status || c.status === status) && (!q || (c.id + ' ' + c.periodLabel + ' ' + c.employeeName).includes(q.trim()))), [list.data, status, q]);
  const t = useTable(rows, { name: 'cus.all', sort: { key: 'openDate', dir: 'desc' }, get: custodySortValue });
  if (list.isError) return <ErrorBox message={(list.error as Error).message} onRetry={() => list.refetch()} />;
  const s = home.data?.staff;
  const count = (st: string) => (list.data || []).filter((c) => c.status === st).length;
  return (
    <div className="flex flex-col gap-4">
      {s && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={tr("عهد مفتوحة")} value={s.openCount} foot={tr("رصيدها {0}", kwd(s.openBalance))} icon="wallet" />
          <StatTile label={tr("بانتظار اعتماد الإقفال")} value={s.pendingClose.length} icon="inbox" />
          <StatTile label={tr("بانتظار توقيع الإدارة")} value={s.awaitingOpenSign.length + s.awaitingCloseSign.length} icon="key" />
          <StatTile label={tr("مصروف هذا الشهر")} value={<span className="text-[20px]">{kwd(s.monthSpent)}</span>} icon="finance" />
        </div>
      )}
      <FilterBar id="cus-q" search={q} onSearch={setQ} placeholder={tr("بحث برقم العهدة أو الفترة أو الموظف")}
        lead={<Segmented label={tr("تصفية حسب الحالة")} value={status} onChange={setStatus} options={[
          { value: '', label: tr("الكل"), count: list.data && list.data.length + unopened.length },
          { value: 'requests', label: tr("طلبات لم تُفتح"), count: unopened.length },
          { value: 'open', label: tr("مفتوحة"), count: count('open') },
          { value: 'pending', label: tr("بانتظار الاعتماد"), count: count('pending') },
          { value: 'signing', label: tr("بانتظار توقيع الإدارة"), count: count('signing') },
          { value: 'closed', label: tr("مغلقة"), count: count('closed') }
        ]} />}
        actions={<Button variant="primary" icon="plus" onClick={() => setOpening(true)}>{tr("فتح عهدة")}</Button>} />
      <Card padded={false}>
        {list.isPending ? <TableSkeleton cols={7} /> : rows.length === 0 && asked.length === 0 ? <EmptyState icon="wallet" title={q.trim() || status ? tr("لا عهد تطابق التصفية") : tr("لا عهد")} /> : (
          <DataTable sticky sort={t.sort} onSort={t.onSort} pager={<Pager {...t.pager} />} minWidth={860}
            head={[{ key: 'periodLabel', label: tr("العهدة") }, { key: 'employeeName', label: tr("الموظف") }, { key: 'openDate', label: tr("تاريخ الفتح") }, { key: 'total', label: tr("المبلغ") }, { key: 'totalSpent', label: tr("المصروف") }, { key: 'remaining', label: tr("المتبقي") }, { key: 'statusLabel', label: tr("الحالة") }]}>
            {asked.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-chip/40" onClick={rowClick(() => nav('/custody/requests'))}>
                <td><Link to="/custody/requests" className="font-semibold text-fg no-underline">{tr("طلب عهدة")}</Link><div className="text-[12px] text-muted">{relativeTime(r.createdAt)}</div></td>
                <td>{r.employeeName}</td>
                <td className="text-muted">—</td>
                <td><Money fils={r.amount} /></td>
                <td className="text-muted">—</td>
                <td className="text-muted">—</td>
                <td><Badge tone={r.status === 'in_chain' ? 'info' : 'warn'}>{waitingFor(r)}</Badge></td>
              </tr>
            ))}
            {t.rows.map((c) => (
              <tr key={c.id} className="cursor-pointer hover:bg-chip/40" onClick={rowClick(() => nav('/custody/' + c.id))}>
                <td><Link to={'/custody/' + c.id} className="font-semibold text-fg no-underline">{c.periodLabel}</Link><div className="text-[12px] text-muted num">{c.id}</div></td>
                <td>{c.employeeName}</td>
                <td className="num">{dateLabel(c.openDate)}</td>
                <td><Money fils={c.amount + c.carriedBalance} /></td>
                <td><Money fils={c.totalSpent} /></td>
                <td><Money fils={c.remaining} strong /></td>
                <td><StatusBadge c={c} /></td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      <OpenCustodyDialog open={opening} onClose={(id) => { setOpening(false); if (id) nav('/custody/' + id); }} />
    </div>
  );
}
