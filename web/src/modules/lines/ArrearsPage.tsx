import { useMemo, useState } from 'react';
import { useViewState } from '../../lib/viewState';
import { Link } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useApi } from '../../lib/useApi';
import { monthLabel } from '../../lib/format';
import { Badge, Card, EmptyState, ErrorBox, Loader } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { DataTable, FilterBar, Pager, Segmented, useTable } from '../../ui/Controls';
import { RowActions } from '../../ui/Menu';
import { MiniStats } from '../../ui/Dashboard';
import { Money, kwd } from '../custody/shared';
import { downloadCsv } from '../attendance/shared';
import { Owed, Phone, StatementDialog, WithLookups, holderText, useLinRole } from './shared';
import type { ArrearsData, ArrearsRow } from './types';

type View = 'late' | 'credit' | 'all' | 'paid';

const inView = (r: ArrearsRow, v: View) => (v === 'late' ? r.arrears > 0 : v === 'credit' ? r.arrears < 0 : true);

/** ما على الخطوط لزين من أشهر سابقة، وما دفعته الشركة لزين. المصدر فاتورة زين أو الإدخال اليدوي */
export default function ArrearsPage() {
  const { manager } = useLinRole();
  const q = useApi<ArrearsData>('lin.arrears', {});
  const [view, setView] = useViewState<View>('lin.arrears.view', 'late');
  const [search, setSearch] = useViewState('lin.arrears.q', '');
  const [edit, setEdit] = useState<{ lineId?: string; month?: string } | null>(null);
  const d = q.data;
  const s = search.trim();
  const hit = (x: { number: string; holderName: string }) => !s || x.number.includes(s) || x.holderName.includes(s);
  const rows = useMemo(() => (d ? d.rows.filter((r) => inView(r, view) && hit(r)) : []), [d, view, s]); // eslint-disable-line react-hooks/exhaustive-deps
  const pays = useMemo(() => (d ? d.payments.filter(hit) : []), [d, s]); // eslint-disable-line react-hooks/exhaustive-deps
  const rowsT = useTable(rows, { name: 'lin.arrears' });
  const paysT = useTable(pays, { name: 'lin.pays' });

  if (q.isLoading) return <Loader />;
  if (q.isError || !d) return <ErrorBox message={(q.error as Error)?.message} onRetry={() => q.refetch()} />;

  const count = (v: View) => (v === 'paid' ? d.payments.length : d.rows.filter((r) => inView(r, v)).length);
  const exportCsv = () => (view === 'paid'
    ? downloadCsv(tr("مدفوعات-زين.csv"), [
      [tr("الشهر"), tr("الرقم"), tr("صاحبها"), tr("المدفوع"), tr("المصدر")],
      ...pays.map((p) => [p.month, p.number, holderText(p), (p.received / 1000).toFixed(3), p.manual ? tr("يدوي") : tr("فاتورة زين")])
    ])
    : downloadCsv(tr("متأخرات-زين.csv"), [
      [tr("الرقم"), tr("صاحبها"), tr("من يدفع"), tr("المتأخرات"), tr("فواتير متأخرة"), tr("منذ"), tr("رسوم آخر شهر"), tr("المستحق لزين"), tr("آخر رصيد من زين")],
      ...rows.map((r) => [r.number, holderText(r), r.payerName, (r.arrears / 1000).toFixed(3), r.late, r.since, (r.current / 1000).toFixed(3), (r.due / 1000).toFixed(3), r.stated])
    ]));

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[13px] text-muted">{d.month ? tr("حتى فواتير {0}", monthLabel(d.month)) : tr("لا فواتير بعد")}</p>

      <MiniStats items={[
        { label: tr("متأخرات زين"), value: kwd(d.totals.arrears, false), sub: tr("عدد الخطوط: {0}", d.totals.count) },
        { label: tr("المستحق لزين"), value: kwd(d.totals.due, false), sub: tr("مع رسوم آخر شهر: {0}", kwd(d.totals.current, false)) },
        { label: tr("دُفع لزين"), value: kwd(d.totals.received, false), sub: d.month ? monthLabel(d.month) : undefined }
      ]} />
      {d.totals.credit > 0 && <p className="m-0 text-[13px] text-muted">{tr("رصيد للشركة عند زين على بعض الخطوط: {0}", kwd(d.totals.credit))}</p>}

      <FilterBar id="lin-arrears-search" search={search} onSearch={setSearch} placeholder={tr("بحث بالرقم أو الاسم أو الجهة")}
        lead={<Segmented label={tr("العرض")} value={view} onChange={setView} options={[
          { value: 'late' as View, label: tr("عليها متأخرات"), count: count('late') },
          { value: 'credit' as View, label: tr("لها رصيد"), count: count('credit') },
          { value: 'all' as View, label: tr("الكل"), count: count('all') },
          { value: 'paid' as View, label: tr("المدفوع"), count: count('paid') }
        ]} />}
        actions={<>
          <Button icon="download" onClick={exportCsv} disabled={view === 'paid' ? !pays.length : !rows.length}>{tr("تصدير CSV (Excel)")}</Button>
          {manager && <Button variant="primary" icon="plus" onClick={() => setEdit({})}>{tr("إدخال يدوي")}</Button>}
        </>} />

      <Card padded={false}>
        {view === 'paid' ? (
          pays.length === 0 ? <EmptyState title={tr("لا مدفوعات مسجلة")} body={tr("تظهر هنا مبالغ عمود المدفوع في فاتورة زين، وما يُدخل يدوياً.")} /> : (
            <DataTable title={1} minWidth={560} head={[tr("الشهر"), tr("الرقم"), tr("صاحبها"), tr("المدفوع"), '']}
              pager={<Pager {...paysT.pager} />}>
              {paysT.rows.map((p) => (
                <tr key={p.lineId + p.month}>
                  <td className="whitespace-nowrap text-[13px]">{monthLabel(p.month)}</td>
                  <td><Link to={'/lines/l/' + p.lineId} className="text-fg no-underline hover:underline"><Phone n={p.number} /></Link></td>
                  <td className="text-[13px]">{holderText(p)}</td>
                  <td><Money fils={p.received} strong /></td>
                  <td>{p.manual && <Badge>{tr("يدوي")}</Badge>}</td>
                </tr>
              ))}
            </DataTable>
          )
        ) : rows.length === 0 ? (
          <EmptyState title={d.rows.length ? tr("لا نتائج تطابق التصفية") : tr("لا متأخرات لزين")}
            body={d.rows.length ? undefined : tr("تُحسب المتأخرات من فاتورة زين الشهرية، أو مما تدخله يدوياً.")} />
        ) : (
          <DataTable minWidth={760} head={[tr("الرقم"), tr("صاحبها"), tr("من يدفع"), tr("المتأخرات"), tr("رسوم آخر شهر"), tr("المستحق لزين"), '']}
            pager={<Pager {...rowsT.pager} />}>
            {rowsT.rows.map((r) => (
              <tr key={r.lineId}>
                <td><Link to={'/lines/l/' + r.lineId} className="text-fg no-underline hover:underline"><Phone n={r.number} /></Link></td>
                <td className="text-[13px]">{holderText(r)}</td>
                <td className="text-[13px]">{r.payerName}</td>
                <td>
                  <Owed fils={r.arrears} />
                  {r.late > 0 && <div className="text-[12px] text-muted">{r.since ? tr("فواتير: {0} · منذ {1}", r.late, monthLabel(r.since)) : tr("فواتير: {0}", r.late)}</div>}
                  {r.stated && <div className="text-[12px] text-muted">{r.manual ? tr("رصيد {0} · يدوي", monthLabel(r.stated)) : tr("رصيد {0}", monthLabel(r.stated))}</div>}
                </td>
                <td><Money fils={r.current} /></td>
                <td><Money fils={r.due} strong /></td>
                <td>{manager && <RowActions label={tr("إجراءات الخط")} main={[{ icon: 'edit', label: tr("تعديل متأخرات {0}", r.number), onClick: () => setEdit({ lineId: r.lineId, month: r.stated || d.month }) }]} />}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>

      {edit && <WithLookups>{(L) => <StatementDialog L={L} lineId={edit.lineId} month={edit.month} onClose={() => setEdit(null)} />}</WithLookups>}
    </div>
  );
}
