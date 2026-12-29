import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useAction, useApi } from '../../lib/useApi';
import { dmy, monthLabel } from '../../lib/format';
import { Badge, Card, CardHeader, DangerZone, EmptyState, ErrorBox, ListRow, Loader } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { DataTable, Facts, FilterBar, MonthPicker, Pager, Segmented, TableSkeleton, useTable, rowClick } from '../../ui/Controls';
import { RowActions } from '../../ui/Menu';
import { useViewState } from '../../lib/viewState';
import { useCrumb } from '../../lib/useCrumb';
import { Dialog } from '../../ui/Overlay';
import { Bars, Change, Kpi, PanelTitle } from '../../ui/Dashboard';
import { Money, kwd } from '../custody/shared';
import {
  EditBillDialog, LIN_KEYS, LineDialog, LineStatusBadge, NewBillDialog, Owed, Phone, StateBadge, StatementDialog, TransferDialog, WithLookups, holderText, payText, useLinRole
} from './shared';
import { RegisterDialog } from './RegisterDialog';
import type { BillView, Dashboard, LineData, LineStatus, LineView, MineData, Payer } from './types';

const loadingOr = (q: { isError: boolean; error: unknown; refetch: () => unknown }) =>
  (q.isError ? <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} /> : <Loader />);

/** قيمة في Facts تُلفّ على سطرين بدل قصّها على الجوال */
const Wrap = ({ children }: { children: ReactNode }) => (children ? <span className="whitespace-normal">{children}</span> : null);

// ───────── خطّي: ما يخص المستخدم الحالي فقط ─────────
export function MyLinesPage() {
  const q = useApi<MineData>('lin.mine');
  if (!q.data) return loadingOr(q);
  const d = q.data;
  if (!d.employee) return <Card><EmptyState title={tr("حسابك غير مرتبط بملف موظف")} body={tr("تظهر خطوطك بعد ربط حسابك بملفك الوظيفي.")} /></Card>;
  return (
    <div className="flex flex-col gap-3">
      {d.lines.length === 0 ? <Card><EmptyState title={tr("لا خط مسجل معك الآن")} /></Card> : d.lines.map((l) => (
        <Card key={l.id} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[20px]"><Phone n={l.number} /></span>
            <LineStatusBadge l={l} />
          </div>
          <Facts items={[
            { k: tr("الباقة"), v: <Wrap>{l.plan}</Wrap> },
            { k: tr("معك منذ"), v: dmy(l.holderSince) },
            { k: tr("من يدفع الفاتورة"), v: <Wrap>{l.payer === 'holder' ? tr("أنت") : l.payerName}</Wrap> },
            { k: tr("طريقة الدفع"), v: <Wrap>{l.payMethodLabel || tr("الشركة تدفع لزين")}</Wrap> }
          ]} />
        </Card>
      ))}
      {d.bills.length > 0 && (
        <Card padded={false}>
          <CardHeader title={tr("فواتيري")} />
          {d.bills.map((b) => (
            <ListRow key={b.id} title={monthLabel(b.month)} sub={<Phone n={b.number} />}
              note={<span className="text-muted">{b.payer === 'holder' ? tr("أنت · {0}", b.payMethodLabel) : b.payerName}</span>}
              badge={<StateBadge b={b} />} actions={<Money fils={b.amount} strong />} />
          ))}
        </Card>
      )}
    </div>
  );
}

export function LinesIndex() {
  return useLinRole().canView ? <OverviewPage /> : <MyLinesPage />;
}

// ───────── نظرة عامة ─────────
function OverviewPage() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('m') || '';
  const q = useApi<Dashboard>('lin.dashboard', asked ? { month: asked } : {});
  if (!q.data) return loadingOr(q);
  const d = q.data;
  const t = d.totals;
  const alerts: { key: string; title: string; items: { id: string; to: string; number: string; text: string }[] }[] = [
    { key: 'terminated', title: tr("مع موظفين انتهت خدمتهم"), items: d.alerts.terminated.map((l) => ({ id: l.id, to: '/lines/l/' + l.id, number: l.number, text: l.holderName })) },
    { key: 'unassigned', title: tr("خطوط فعالة بلا مستلم"), items: d.alerts.unassigned.map((l) => ({ id: l.id, to: '/lines/l/' + l.id, number: l.number, text: l.plan })) },
    { key: 'ending', title: tr("ينتهي التزامها خلال 60 يوماً"), items: d.alerts.ending.map((l) => ({ id: l.id, to: '/lines/l/' + l.id, number: l.number, text: dmy(l.commitmentEnd) })) },
    { key: 'high', title: tr("فواتير أعلى من الاشتراك بأكثر من 25%"), items: d.alerts.high.map((b) => ({ id: b.id, to: '/lines/l/' + b.lineId, number: b.number, text: tr("{0} من {1}", kwd(b.amount), kwd(b.monthlyFee)) })) }
  ].filter((a) => a.items.length);
  const pct = (n: number) => (t.all ? Math.round((n * 100) / t.all) + '%' : '0%');
  const shares = ([['company', tr("الشركة")], ['holder', tr("أصحاب الخطوط")], ['party', tr("الجهات")]] as const)
    .map(([key, label]) => ({ key, label, value: t[key], display: kwd(t[key]), sub: pct(t[key]) }));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker value={d.month} onChange={(m) => setParams({ m }, { replace: true })} />
        <span className="text-[13px] text-muted">{tr("الخطوط: {0} · مع موظفين: {1} · موقوفة: {2}", d.lines.total, d.lines.employees, d.lines.suspended)}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={tr("فواتير {0}", monthLabel(d.month))} value={kwd(t.all)} icon="phone" foot={<Change now={t.all} prev={d.previous} invert format={(n) => kwd(n)} />} to={'/lines/bills?m=' + d.month} />
        <Kpi label={tr("لم يُسدد لزين (كل الأشهر)")} value={kwd(d.unpaid.amount)} icon="alert" tone={d.unpaid.count ? 'warn' : 'ok'} foot={tr("عدد الفواتير: {0}", d.unpaid.count)} />
        <Kpi label={tr("بانتظار التحصيل (كل الأشهر)")} value={kwd(d.toRecover.amount)} icon="wallet" tone={d.toRecover.count ? 'warn' : 'ok'} foot={tr("عدد الفواتير: {0}", d.toRecover.count)} />
        <Kpi label={tr("متأخرات زين")} value={kwd(d.arrears.amount)} icon="alert" tone={d.arrears.count ? 'warn' : 'ok'} foot={tr("عدد الخطوط: {0}", d.arrears.count)} to="/lines/arrears" />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <PanelTitle title={tr("من يتحمل فواتير الشهر")} />
          <Bars rows={t.all ? shares : []} max={t.all} />
        </Card>
        <Card className="flex flex-col gap-3">
          <PanelTitle title={tr("آخر ستة أشهر")} />
          <Bars rows={d.trend.some((x) => x.all) ? d.trend.map((x) => ({ key: x.month, label: monthLabel(x.month), value: x.all, display: kwd(x.all), to: '/lines/bills?m=' + x.month })) : []} />
        </Card>
      </div>
      {d.debtors.length > 0 && (
        <Card padded={false}>
          <CardHeader title={tr("بانتظار التحصيل منهم")} />
          {d.debtors.map((x) => (
            <ListRow key={x.key} title={x.name} sub={tr("عدد الفواتير: {0} · {1}", x.count, x.months.map(monthLabel).join('، '))}
              note={x.allowance > 0 ? tr("منها خصم من المخصص الشهري: {0}", kwd(x.allowance)) : undefined} badge={<Money fils={x.amount} strong />} />
          ))}
        </Card>
      )}
      {alerts.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {alerts.map((a) => (
            <Card key={a.key} padded={false}>
              <CardHeader title={`${a.title} (${a.items.length})`} />
              {a.items.slice(0, 6).map((x) => <ListRow key={x.id} to={x.to} title={<Phone n={x.number} />} sub={x.text} />)}
            </Card>
          ))}
        </div>
      )}
      {d.lines.total === 0 && (
        <Card><EmptyState title={tr("لا خطوط مسجلة بعد")} body={tr("أضف الخطوط من تبويب «الخطوط»، أو استورد ملف فاتورة زين من «الفواتير الشهرية» فتُضاف أرقامه.")} /></Card>
      )}
    </div>
  );
}

// ───────── قائمة الخطوط ─────────
type Filter = '' | 'employee' | 'person' | 'other' | 'none';

export function LinesListPage() {
  const { manager } = useLinRole();
  const nav = useNavigate();
  const q = useApi<LineView[]>('lin.lines');
  const [search, setSearch] = useViewState('lin.list.q', '');
  const [filter, setFilter] = useViewState<Filter>('lin.list.filter', '');
  const [status, setStatus] = useViewState<'' | LineStatus>('lin.list.status', '');
  const [payer, setPayer] = useViewState<'' | Payer>('lin.list.payer', '');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const match = (l: LineView, f: Filter) => f === '' || (f === 'other' ? l.holderType === 'department' || l.holderType === 'other' : l.holderType === f);
  const found = useMemo(() => {
    const s = search.trim().toLowerCase();
    // «غير الملغاة» هو المعتاد: الملغاة لا تظهر إلا باختيارها
    return (q.data || []).filter((l) => (status ? l.status === status : l.status !== 'cancelled') && (!payer || l.payer === payer)
      && (!s || [l.number, l.holderName, l.department, l.payerName, l.plan, l.simNo, l.notes].join(' ').toLowerCase().includes(s)));
  }, [q.data, search, status, payer]);
  const rows = useMemo(() => found.filter((l) => match(l, filter)), [found, filter]);
  const table = useTable(rows, { name: 'lin.list', sort: { key: 'number', dir: 'asc' } });
  const options = ([['', tr("الكل")], ['employee', tr("مع موظفين")], ['person', tr("خارج الموظفين")], ['other', tr("الإدارة والأقسام")], ['none', tr("بلا مستلم")]] as [Filter, string][])
    .map(([value, label]) => ({ value, label, count: found.filter((l) => match(l, value)).length }));
  if (q.isError) return loadingOr(q);
  return (
    <div className="flex flex-col gap-3">
      <FilterBar id="lin-search" search={search} onSearch={setSearch} placeholder={tr("بحث بالرقم أو الاسم أو الجهة")} count={q.data && tr("{0} خط", rows.length)}
        lead={<Segmented label={tr("التصفية")} value={filter} onChange={setFilter} options={options} />}
        filters={[
          { key: 'status', label: tr("حالة الخط"), value: status, onChange: (v) => setStatus(v as '' | LineStatus), options: [{ value: '', label: tr("غير الملغاة") }, { value: 'active', label: tr("فعال") }, { value: 'suspended', label: tr("موقوف") }, { value: 'cancelled', label: tr("ملغى") }] },
          { key: 'payer', label: tr("من يدفع"), value: payer, onChange: (v) => setPayer(v as '' | Payer), options: [{ value: '', label: tr("الكل") }, { value: 'company', label: tr("الشركة") }, { value: 'holder', label: tr("صاحب الخط") }, { value: 'party', label: tr("جهة") }] }
        ]}
        actions={manager && <>
          <Button icon="importData" onClick={() => setImporting(true)}>{tr("استيراد ملف الخطوط")}</Button>
          <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>{tr("خط جديد")}</Button>
        </>} />
      <Card padded={false}>
        {!q.data ? <TableSkeleton cols={6} /> : rows.length === 0 ? <EmptyState icon="smartphone" title={q.data.length ? tr("لا نتائج تطابق التصفية") : tr("لا خطوط مسجلة بعد")} /> : (
          <DataTable minWidth={760} sort={table.sort} onSort={table.onSort} pager={<Pager {...table.pager} />}
            head={[{ key: 'number', label: tr("الرقم") }, { key: 'holderName', label: tr("مع من") }, { key: 'plan', label: tr("الباقة") }, { key: 'monthlyFee', label: tr("الاشتراك") }, { key: 'payerName', label: tr("من يدفع") }, { key: 'statusLabel', label: tr("الحالة") }]}>
            {table.rows.map((l) => (
              <tr key={l.id} className="cursor-pointer hover:bg-chip/40" onClick={rowClick(() => nav('/lines/l/' + l.id))}>
                <td><Link to={'/lines/l/' + l.id} className="text-fg no-underline hover:underline" onClick={(e) => e.stopPropagation()}><Phone n={l.number} /></Link></td>
                <td>
                  <span className="font-medium">{holderText(l)}</span>
                  {l.terminated && <span className="ms-2"><Badge tone="bad">{tr("انتهت خدمته")}</Badge></span>}
                  {l.department && <div className="text-[12px] text-muted">{l.department}</div>}
                  {l.holderType === 'person' && <div className="text-[12px] text-muted">{l.holderTypeLabel}</div>}
                </td>
                <td className="text-[13px]">{l.plan || '—'}</td>
                <td className="num">{l.monthlyFee ? kwd(l.monthlyFee) : '—'}</td>
                <td className="text-[13px]">{payText(l)}</td>
                <td><LineStatusBadge l={l} /></td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      {adding && <WithLookups>{(L) => <LineDialog L={L} line={null} onClose={() => setAdding(false)} />}</WithLookups>}
      {importing && <WithLookups>{(L) => <RegisterDialog L={L} onClose={() => setImporting(false)} />}</WithLookups>}
    </div>
  );
}

// ───────── صفحة الخط ─────────
export function LinePage() {
  const { id = '' } = useParams();
  const { manager } = useLinRole();
  const nav = useNavigate();
  const q = useApi<LineData>('lin.line', { id });
  const [dialog, setDialog] = useState<'' | 'edit' | 'transfer' | 'bill' | 'arrears' | 'remove'>('');
  const [bill, setBill] = useState<BillView | null>(null);
  useCrumb(q.data?.line.number);
  const remove = useAction('lin.line.remove', { invalidate: LIN_KEYS.filter((k) => k !== 'lin.line'), success: tr("حُذف الخط"), onSuccess: () => nav('/lines/list') });
  if (!q.data) return loadingOr(q);
  const { line, moves, bills, zain, statements } = q.data;
  const close = () => setDialog('');
  return (
    <div className="flex flex-col gap-3">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[22px]"><Phone n={line.number} /></span>
          <LineStatusBadge l={line} />
          <span className="text-[13px] text-muted">{line.kindLabel}</span>
          {manager && (
            <span className="ms-auto flex flex-wrap gap-2">
              {line.status !== 'cancelled' && (
                <Button variant="primary" icon="users" onClick={() => setDialog('transfer')}>{line.holderType === 'none' ? tr("تسجيل المستلم") : tr("نقل الخط")}</Button>
              )}
              <Button icon="edit" onClick={() => setDialog('edit')}>{tr("تعديل")}</Button>
            </span>
          )}
        </div>
        <Facts cols={3} items={[
          {
            k: tr("مع من الآن"),
            v: <Wrap>{holderText(line)}
              {line.terminated && <span className="ms-2"><Badge tone="bad">{tr("انتهت خدمته")}</Badge></span>}
              {line.holderType === 'person' && <span className="ms-2"><Badge>{line.holderTypeLabel}</Badge></span>}
            </Wrap>
          },
          { k: tr("معه منذ"), v: line.holderType === 'none' ? '' : dmy(line.holderSince) },
          { k: tr("من يدفع الفاتورة"), v: <Wrap>{line.payerName}</Wrap> },
          { k: tr("طريقة الدفع"), v: <Wrap>{line.payMethodLabel || tr("الشركة تدفع لزين")}</Wrap> },
          { k: tr("الباقة"), v: <Wrap>{line.plan}</Wrap> },
          { k: tr("الاشتراك الشهري"), v: line.monthlyFee ? kwd(line.monthlyFee) : '' },
          { k: tr("رقم الشريحة"), v: line.simNo },
          { k: tr("بداية العقد"), v: dmy(line.startDate) },
          { k: tr("نهاية الالتزام"), v: dmy(line.commitmentEnd) },
          { k: tr("متأخرات زين"), v: zain && zain.arrears ? <Owed fils={zain.arrears} /> : '' },
          { k: tr("المستحق لزين"), v: zain && zain.due ? <Owed fils={zain.due} /> : '' }
        ]} />
        {line.notes && <p className="m-0 whitespace-pre-wrap rounded-lg bg-chip px-3 py-2 text-[13px]">{line.notes}</p>}
      </Card>
      <Card padded={false}>
        <CardHeader title={tr("سجل أصحاب الخط")} />
        {moves.map((m) => (
          <ListRow key={m.id} title={holderText(m)}
            sub={m.toDate ? tr("من {0} إلى {1}", dmy(m.fromDate), dmy(m.toDate)) : tr("من {0} حتى الآن", dmy(m.fromDate))}
            note={[m.payerName && tr("يدفع: {0}", m.payerName), m.note, m.byName && tr("سجّله {0}", m.byName)].filter(Boolean).join(' · ')}
            badge={!m.toDate ? <Badge tone="ok">{tr("الحالي")}</Badge> : undefined} />
        ))}
      </Card>
      <Card padded={false}>
        <CardHeader title={tr("فواتير الخط")} action={manager ? (
          <span className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setDialog('arrears')}>{tr("المتأخرات")}</Button>
            <Button size="sm" icon="plus" onClick={() => setDialog('bill')}>{tr("فاتورة")}</Button>
          </span>
        ) : undefined} />
        {bills.length === 0 ? <EmptyState title={tr("لا فواتير مسجلة لهذا الخط")} /> : (
          <DataTable minWidth={680} head={[tr("الشهر"), tr("المبلغ"), tr("صاحبها"), tr("من يدفع"), tr("الحالة"), '']}>
            {bills.map((b) => (
              <tr key={b.id}>
                <td className="whitespace-nowrap font-semibold"><Link to={'/lines/bills?m=' + b.month} className="text-fg no-underline hover:underline">{monthLabel(b.month)}</Link></td>
                <td><Money fils={b.amount} /></td>
                <td className="text-[13px]">{holderText(b)}</td>
                <td className="text-[13px]">{payText(b)}</td>
                <td><StateBadge b={b} />{b.note && <div className="text-[12px] text-muted">{b.note}</div>}</td>
                <td>{manager && <RowActions label={tr("إجراءات الفاتورة")} main={[{ icon: 'edit', label: tr("تعديل فاتورة {0}", monthLabel(b.month)), onClick: () => setBill(b) }]} />}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      {statements.length > 0 && (
        <Card padded={false}>
          <CardHeader title={tr("متأخرات الخط عند زين حسب الشهر")} />
          {statements.map((x) => (
            <ListRow key={x.month} title={monthLabel(x.month)} sub={x.received ? tr("دُفع خلاله: {0}", kwd(x.received)) : tr("لم يُدفع خلاله شيء")}
              badge={x.manual ? <Badge>{tr("يدوي")}</Badge> : undefined} actions={<Owed fils={x.arrears} />} />
          ))}
        </Card>
      )}
      {manager && bills.length === 0 && <DangerZone label={tr("حذف الخط")} onClick={() => setDialog('remove')} />}
      {(dialog === 'edit' || dialog === 'transfer' || dialog === 'bill' || dialog === 'arrears') && (
        <WithLookups>{(L) => (dialog === 'edit' ? <LineDialog L={L} line={line} onClose={close} />
          : dialog === 'transfer' ? <TransferDialog L={L} line={line} onClose={close} />
          : dialog === 'arrears' ? <StatementDialog L={L} lineId={line.id} month={statements[0]?.month} onClose={close} />
          : <NewBillDialog L={L} line={line} onClose={close} />)}</WithLookups>
      )}
      {bill && <WithLookups>{(L) => <EditBillDialog L={L} bill={bill} onClose={() => setBill(null)} />}</WithLookups>}
      <Dialog open={dialog === 'remove'} onClose={close} title={tr("حذف الخط {0}", line.number)}
        footer={<><Button variant="danger" className="flex-1" loading={remove.isPending} onClick={() => remove.mutate({ id: line.id })}>{tr("حذف الخط")}</Button><Button variant="ghost" onClick={close}>{tr("تراجع")}</Button></>}>
        <p className="m-0">{tr("يُحذف الخط وسجل أصحابه نهائياً. استخدم هذا لخط أُضيف بالخطأ، أما الخط المنتهي فاجعل حالته «ملغى».")}</p>
      </Dialog>
    </div>
  );
}
