import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { api } from '../../lib/api';
import { errorText, useAction, useApi } from '../../lib/useApi';
import { dmy, monthLabel } from '../../lib/format';
import { readTable } from '../../lib/xlsx';
import { readPdfRows } from '../../lib/pdfRows';
import { Badge, Card, EmptyState, ErrorBox, Loader } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { DataTable, FilterBar, MonthPicker, Segmented } from '../../ui/Controls';
import { Menu, RowActions } from '../../ui/Menu';
import { useViewState } from '../../lib/viewState';
import { Checkbox, Select, TextInput } from '../../ui/Field';
import { Dialog } from '../../ui/Overlay';
import { Icon } from '../../ui/Icon';
import { MiniStats } from '../../ui/Dashboard';
import { Money, kwd } from '../custody/shared';
import { downloadCsv } from '../attendance/shared';
import { EditBillDialog, LIN_KEYS, MarkDialog, Phone, StateBadge, WithLookups, holderText, payText, useLinRole } from './shared';
import type { BillState, BillView, BillsData, ImportPreview, ImportResult, LinLookups } from './types';

type Filter = '' | BillState;

/** كما تُحسب مجاميع الأعلى: الفاتورة قد تنتظر السداد لزين والتحصيل معاً */
const inFilter = (b: BillView, f: Filter) => f === ''
  || (f === 'unpaid' ? !b.paidAt : f === 'to_recover' ? b.needsRecovery && !b.recoveredAt : b.state === 'done');

/** فواتير شهر: استيراد ملف زين، وتعليم السداد والتحصيل، وتنزيل كشف الشهر */
export function BillsPage() {
  const { manager } = useLinRole();
  const [params, setParams] = useSearchParams();
  const asked = params.get('m') || '';
  const q = useApi<BillsData>('lin.bills', asked ? { month: asked } : {});
  const [search, setSearch] = useViewState('lin.bills.q', '');
  const [filter, setFilter] = useViewState<Filter>('lin.bills.filter', '');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [mark, setMark] = useState<'paid' | 'recovered' | ''>('');
  const [edit, setEdit] = useState<BillView | null>(null);
  const [confirm, setConfirm] = useState<'' | 'clear' | 'undoPaid' | 'undoRecovered'>('');
  const month = q.data?.month || asked;
  useEffect(() => { setPicked(new Set()); }, [month]);
  const clear = useAction<{ month: string }, { removed: number }>('lin.month.clear', { invalidate: LIN_KEYS, success: (r) => tr("حُذفت الفواتير: {0}", r.removed), onSuccess: () => setConfirm('') });
  const undo = useAction<Record<string, unknown>, { changed: number }>('lin.bills.mark', {
    invalidate: LIN_KEYS, success: (r) => tr("حُدّثت الفواتير: {0}", r.changed), onSuccess: () => { setConfirm(''); setPicked(new Set()); }
  });

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data?.bills || []).filter((b) => inFilter(b, filter) && (!s || [b.number, b.holderName, b.payerName, b.note].join(' ').toLowerCase().includes(s)));
  }, [q.data, search, filter]);

  if (q.isError) return <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <Loader />;
  const d = q.data;
  const selected = d.bills.filter((b) => picked.has(b.id));
  const canPay = selected.filter((b) => !b.paidAt);
  const canRecover = selected.filter((b) => b.needsRecovery && !b.recoveredAt);
  const paid = selected.filter((b) => b.paidAt);
  const recovered = selected.filter((b) => b.recoveredAt);
  const allPicked = rows.length > 0 && rows.every((b) => picked.has(b.id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickAll = () => setPicked(allPicked ? new Set() : new Set(rows.map((b) => b.id)));
  const count = (f: Filter) => d.bills.filter((b) => inFilter(b, f)).length;

  const exportCsv = () => downloadCsv(tr("فواتير-الخطوط-{0}.csv", d.month), [
    [tr("الرقم"), tr("صاحبها"), tr("من يدفع"), tr("طريقة الدفع"), tr("المبلغ"), tr("الحالة"), tr("تاريخ السداد"), tr("تاريخ التحصيل"), tr("طريقة التحصيل"), tr("ملاحظة")],
    ...rows.map((b) => [b.number, holderText(b), b.payerName, b.payMethodLabel, (b.amount / 1000).toFixed(3), b.stateLabel, dmy(b.paidAt), dmy(b.recoveredAt), b.recoveredMethodLabel, b.note])
  ]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker value={d.month} onChange={(m) => setParams({ m }, { replace: true })} />
        <span className="flex flex-wrap items-center gap-2">
          <Button icon="download" onClick={exportCsv} disabled={!rows.length}>{tr("تصدير CSV (Excel)")}</Button>
          {manager && <Button variant="primary" icon="importData" onClick={() => setImporting(true)}>{tr("استيراد فاتورة زين")}</Button>}
          {manager && <Menu label={tr("إجراءات الشهر")} items={[d.bills.some((b) => !b.locked) && { label: tr("حذف فواتير الشهر غير المسددة"), icon: 'trash', danger: true, onClick: () => setConfirm('clear') }]} />}
        </span>
      </div>

      <MiniStats items={[
        { label: tr("إجمالي الشهر"), value: kwd(d.totals.all, false), sub: tr("عدد الفواتير: {0}", d.totals.count) },
        { label: tr("لم يُسدد لزين"), value: kwd(d.totals.unpaid, false), sub: tr("عدد الفواتير: {0}", d.totals.unpaidCount) },
        { label: tr("بانتظار التحصيل"), value: kwd(d.totals.toRecover, false), sub: tr("عدد الفواتير: {0}", d.totals.toRecoverCount) }
      ]} />

      {d.bills.length === 0 ? (
        <Card><EmptyState title={tr("لا فواتير لشهر {0}", monthLabel(d.month))} body={manager ? tr("استورد ملف زين للشهر، أو أضف الفاتورة من صفحة الخط.") : undefined} /></Card>
      ) : (
        <>
          <FilterBar id="lin-bills-search" search={search} onSearch={setSearch} placeholder={tr("بحث بالرقم أو الاسم أو الجهة")} count={tr("{0} فاتورة", rows.length)}
            lead={<Segmented label={tr("الحالة")} value={filter} onChange={setFilter} options={[
              { value: '' as Filter, label: tr("الكل"), count: d.bills.length },
              { value: 'unpaid' as Filter, label: tr("لم تُسدد لزين"), count: count('unpaid') },
              { value: 'to_recover' as Filter, label: tr("بانتظار التحصيل"), count: count('to_recover') },
              { value: 'done' as Filter, label: tr("مكتملة"), count: count('done') }
            ]} />} />
          {manager && selected.length > 0 && (
            <div role="region" aria-label={tr("إجراءات المحدد")} className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-accent bg-accent-soft px-3 py-2 shadow-pop">
              <span className="me-auto text-[13px] font-semibold">{tr("المختار: {0} · {1}", selected.length, kwd(selected.reduce((n, b) => n + b.amount, 0)))}</span>
              {canPay.length > 0 && <Button size="sm" variant="primary" icon="check" onClick={() => setMark('paid')}>{tr("سُددت لزين ({0})", canPay.length)}</Button>}
              {canRecover.length > 0 && <Button size="sm" variant="primary" icon="wallet" onClick={() => setMark('recovered')}>{tr("حُصّلت ({0})", canRecover.length)}</Button>}
              {paid.length > 0 && <Button size="sm" onClick={() => setConfirm('undoPaid')}>{tr("إلغاء تعليم السداد ({0})", paid.length)}</Button>}
              {recovered.length > 0 && <Button size="sm" onClick={() => setConfirm('undoRecovered')}>{tr("إلغاء تعليم التحصيل ({0})", recovered.length)}</Button>}
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>{tr("مسح")}</Button>
            </div>
          )}
          {manager && rows.length > 0 && (
            <div className="sm:hidden"><Checkbox label={tr("تحديد الكل")} checked={allPicked} onChange={pickAll} /></div>
          )}
          <Card padded={false}>
            {rows.length === 0 ? <EmptyState title={tr("لا نتائج تطابق التصفية")} /> : (
              <DataTable minWidth={780} head={[<span key="n" className="flex items-center gap-3">{manager && <input type="checkbox" aria-label={tr("تحديد الكل")} className="h-[18px] w-[18px] accent-accent" checked={allPicked} ref={(el) => { if (el) el.indeterminate = !allPicked && selected.length > 0; }} onChange={pickAll} />}{tr("الرقم")}</span>, tr("صاحبها"), tr("من يدفع"), tr("المبلغ"), tr("الحالة"), '']}>
                {rows.map((b) => (
                  <tr key={b.id} className={picked.has(b.id) ? 'bg-accent-soft/40' : undefined}>
                    <td><span className="flex items-center gap-3">
                      {manager && <label className="-m-2.5 inline-flex cursor-pointer p-2.5"><input type="checkbox" aria-label={tr("تحديد {0}", b.number)} className="h-[18px] w-[18px] accent-accent" checked={picked.has(b.id)} onChange={() => toggle(b.id)} /></label>}
                      <Link to={'/lines/l/' + b.lineId} className="text-fg no-underline hover:underline"><Phone n={b.number} /></Link>
                    </span></td>
                    <td className="text-[13px]">{holderText(b)}</td>
                    <td className="text-[13px]">{payText(b)}</td>
                    <td><Money fils={b.amount} strong /></td>
                    <td>
                      <StateBadge b={b} />
                      {b.recoveredAt && <div className="text-[12px] text-muted">{tr("حُصّلت {0} · {1}", dmy(b.recoveredAt), b.recoveredMethodLabel)}</div>}
                      {b.paidAt && <div className="text-[12px] text-muted">{tr("سُددت {0} · {1}", dmy(b.paidAt), b.paidMethodLabel)}</div>}
                      {b.note && <div className="text-[12px] text-muted">{b.note}</div>}
                    </td>
                    <td>{manager && <RowActions label={tr("إجراءات الفاتورة")} main={[{ icon: 'edit', label: tr("تعديل فاتورة {0}", b.number), onClick: () => setEdit(b) }]} />}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </Card>
        </>
      )}

      {d.missing.length > 0 && d.bills.length > 0 && (
        <p className="m-0 text-[13px] text-muted">
          {tr("خطوط فعالة بلا فاتورة لهذا الشهر ({0}):", d.missing.length)}{' '}
          {d.missing.map((l, i) => <span key={l.id}>{i > 0 && '، '}<Link to={'/lines/l/' + l.id} className="num ltr text-accent-fg no-underline">{l.number}</Link></span>)}
        </p>
      )}
      {importing && <WithLookups>{(L) => <ImportDialog L={L} month={d.month} onClose={() => setImporting(false)} onDone={(m) => setParams({ m }, { replace: true })} />}</WithLookups>}
      {mark && <WithLookups>{(L) => <MarkDialog L={L} what={mark} bills={mark === 'paid' ? canPay : canRecover} onClose={() => setMark('')} onDone={() => setPicked(new Set())} />}</WithLookups>}
      {edit && <WithLookups>{(L) => <EditBillDialog L={L} bill={edit} onClose={() => setEdit(null)} />}</WithLookups>}

      <Dialog open={confirm === 'clear'} onClose={() => setConfirm('')} title={tr("حذف فواتير {0}", monthLabel(d.month))}
        footer={<><Button variant="danger" className="flex-1" loading={clear.isPending} onClick={() => clear.mutate({ month: d.month })}>{tr("حذف")}</Button><Button variant="ghost" onClick={() => setConfirm('')}>{tr("تراجع")}</Button></>}>
        <p className="m-0">{tr("تُحذف الفواتير التي لم تُسدد ولم تُحصّل ({0}) لتعيد استيراد الملف، ومعها متأخرات الشهر المأخوذة من فاتورة زين. المسددة والمحصّلة تبقى.", d.bills.filter((b) => !b.locked).length)}</p>
      </Dialog>
      <Dialog open={confirm === 'undoPaid' || confirm === 'undoRecovered'} onClose={() => setConfirm('')} title={confirm === 'undoPaid' ? tr("إلغاء تعليم السداد") : tr("إلغاء تعليم التحصيل")}
        footer={<>
          <Button variant="danger" className="flex-1" loading={undo.isPending}
            onClick={() => undo.mutate({ ids: (confirm === 'undoPaid' ? paid : recovered).map((b) => b.id), what: confirm === 'undoPaid' ? 'paid' : 'recovered', undo: true })}>{tr("إلغاء التعليم")}</Button>
          <Button variant="ghost" onClick={() => setConfirm('')}>{tr("تراجع")}</Button>
        </>}>
        <p className="m-0">{tr("يُمسح تاريخ العملية وطريقتها ومرجعها. عدد الفواتير: {0}.", (confirm === 'undoPaid' ? paid : recovered).length)}</p>
      </Dialog>
    </div>
  );
}

const FILES = '.pdf,application/pdf,.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';

type BillFile = { name: string; rows: string[][]; format?: 'zain-pdf' };

/** الاستيراد: اختيار الملف ← معاينة المطابقة (الشهر من فاتورة PDF، والعمودان في Excel) ← حفظ */
function ImportDialog({ L, month: initial, onClose, onDone }: { L: LinLookups; month: string; onClose: () => void; onDone: (month: string) => void }) {
  const start = initial > L.month ? L.month : initial;
  const [month, setMonth] = useState(start);
  const [file, setFile] = useState<BillFile | null>(null);
  const [cols, setCols] = useState<{ numberCol?: number; amountCol?: number }>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const commit = useAction<Record<string, unknown>, ImportResult>('lin.import.commit', {
    invalidate: LIN_KEYS, silentError: true,
    success: (r) => (r.kept.length ? tr("تم الاستيراد. جديدة: {0} · محدّثة: {1} · مسددة بقي مبلغها: {2}", r.added, r.updated, r.kept.length) : tr("تم الاستيراد. جديدة: {0} · محدّثة: {1}", r.added, r.updated))
      + (r.settled ? ' · ' + tr("عُلّمت مسددة: {0}", r.settled) : ''),
    onSuccess: (r) => { onDone(r.month); onClose(); }
  });

  /** m فارغ في PDF: يأخذ الخادم شهر الفاتورة منه */
  const run = async (f: BillFile, m: string, c: typeof cols) => {
    const mine = ++seq.current;
    setError(''); setBusy(true);
    try {
      const r = await api<ImportPreview>('lin.import.preview', { month: m, rows: f.rows, format: f.format, ...c });
      if (mine === seq.current) { setPreview(r); setMonth(r.month); }
    } catch (e) {
      if (mine === seq.current) { setPreview(null); setError(errorText(e)); }
    } finally { if (mine === seq.current) setBusy(false); }
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setPreview(null); setCols({}); setSkip(new Set()); setError(''); setFile(null);
    const pdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
    try {
      const next: BillFile = pdf ? { name: f.name, rows: await readPdfRows(f), format: 'zain-pdf' } : { name: f.name, rows: await readTable(f) };
      if (pdf && !next.rows.length) { setError(tr("الملف لا يحوي نصاً يُقرأ (قد يكون مصوَّراً).")); return; }
      const m = pdf ? '' : month || start;
      setMonth(m); setFile(next);
      await run(next, m, {});
    } catch {
      setError(pdf ? tr("تعذّرت قراءة ملف PDF.") : tr("تعذّرت قراءة الملف. ارفع ملف Excel (.xlsx) أو CSV."));
    }
  };
  const column = (key: 'numberCol' | 'amountCol', value: string) => {
    const next = { numberCol: preview?.numberCol, amountCol: preview?.amountCol, ...cols, [key]: Number(value) };
    setCols(next);
    if (file) run(file, month, next);
  };
  const pdf = preview?.pdf;
  const gap = pdf && pdf.periodTotal !== null ? pdf.periodTotal - pdf.linesTotal : 0;
  const columnOptions = (preview?.columns || []).map((c) => ({ value: String(c.index), label: `${c.label || tr("العمود {0}", c.index + 1)}${c.sample ? ' — ' + c.sample : ''}` }));
  const add = (preview?.unmatched || []).map((u) => u.number).filter((n) => !skip.has(n));
  const ready = !!preview && preview.amountCol >= 0 && (preview.matched.length > 0 || add.length > 0) && !busy;

  return (
    <Dialog open wide onClose={onClose} title={tr("استيراد فاتورة زين")}
      footer={<>
        <Button variant="primary" className="flex-1" disabled={!ready} loading={commit.isPending}
          onClick={() => { setError(''); commit.mutate({ month, rows: file!.rows, format: file!.format, numberCol: preview!.numberCol, amountCol: preview!.amountCol, add, fileName: file!.name }, { onError: (e) => setError(e.message) }); }}>{tr("حفظ الفواتير")}</Button>
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
      </>}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line-strong p-4">
          <Icon name="file" />
          <span className="min-w-0 flex-1 text-[13px]">{file ? <b>{file.name}</b> : tr("ملف الفاتورة من زين (PDF أو Excel أو CSV)")}</span>
          <Button size="sm" loading={busy} onClick={() => input.current?.click()}>{file ? tr("ملف آخر") : tr("اختيار الملف")}</Button>
          <input ref={input} type="file" accept={FILES} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <TextInput label={tr("شهر الفاتورة")} type="month" max={L.month} value={month} hint={tr("في فاتورة PDF يُعرف من فترتها.")}
          onChange={(e) => { const m = e.target.value; setMonth(m); if (file && m) run(file, m, cols); }} />
        {error && <ErrorBox message={error} />}
        {preview && (
          <>
            {pdf ? (
              <div className="flex flex-col gap-2">
                <p className="m-0 flex flex-wrap gap-x-4 rounded-lg bg-chip px-3 py-2 text-[13px]">
                  <span className="whitespace-nowrap">{tr("مجموع الخطوط: {0}", kwd(pdf.linesTotal))}</span>
                  {pdf.periodTotal !== null && <span className="whitespace-nowrap">{tr("مبالغ الفترة عند زين: {0}", kwd(pdf.periodTotal))}</span>}
                  <span className="whitespace-nowrap">{tr("متأخرات الخطوط: {0}", kwd(pdf.arrears))}</span>
                  {pdf.credit > 0 && <span className="whitespace-nowrap">{tr("رصيد للشركة: {0}", kwd(pdf.credit))}</span>}
                  <span className="whitespace-nowrap">{tr("استلمته زين: {0}", kwd(pdf.received))}</span>
                </p>
                {pdf.settle > 0 && <p className="m-0 rounded-lg bg-accent-soft px-3 py-2 text-[13px] text-accent-fg">{tr("عند الحفظ تُعلَّم «سُددت لزين» فواتير سابقة دلّت الفاتورة على سدادها: {0} · {1}", pdf.settle, kwd(pdf.settleAmount))}</p>}
                {pdf.unsettle > 0 && <p className="m-0 rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">{tr("ويُلغى تعليم فواتير عُلّمت مسددة من قبل وما زالت في المتأخرات: {0}", pdf.unsettle)}</p>}
                {gap !== 0 && <p className="m-0 rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">{tr("فرق {0} بين مجموع الخطوط ومبالغ الفترة في الفاتورة. راجع زين.", kwd(Math.abs(gap)))}</p>}
                {pdf.month && pdf.month !== month && <p className="m-0 rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">{tr("الشهر المختار غير فترة الفاتورة ({0}).", monthLabel(pdf.month))}</p>}
                {pdf.contractMismatch && <p className="m-0 rounded-lg bg-bad-bg px-3 py-2 text-[13px] text-bad">{tr("رقم العقد في الفاتورة ({0}) غير المسجل في الإعدادات.", pdf.contractNo)}</p>}
                {pdf.unbalanced.length > 0 && (
                  <p className="m-0 rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">{tr("أسطر لا تتطابق مبالغها، راجعها في الفاتورة:")} <span className="num ltr">{pdf.unbalanced.join(', ')}</span></p>
                )}
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select label={tr("عمود رقم الهاتف")} value={String(preview.numberCol)} onChange={(e) => column('numberCol', e.target.value)} options={columnOptions} />
                  <Select label={tr("عمود المبلغ")} value={String(preview.amountCol)} onChange={(e) => column('amountCol', e.target.value)}
                    options={preview.amountCol < 0 ? [{ value: '-1', label: tr("اختر") }, ...columnOptions] : columnOptions} />
                </div>
                {preview.amountCol >= 0 && (
                  <p className="m-0 text-[14px]">{tr("مجموع الملف: {0} · قارنه بإجمالي فاتورة زين قبل الحفظ.", kwd(preview.total))}</p>
                )}
              </>
            )}
            {preview.invalid > 0 && <p className="m-0 rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">{tr("سطور تُجوهلت لأن مبلغها غير مقروء أو سالب: {0}", preview.invalid)}</p>}
            {preview.unmatched.length > 0 && (
              <section className="flex flex-col gap-1">
                <h3 className="m-0 text-[14px] font-semibold">{tr("أرقام غير مسجلة ({0})", preview.unmatched.length)}</h3>
                <p className="m-0 text-[12px] text-muted">{tr("المحدَّد منها يُضاف خطاً بلا مستلم على حساب الشركة، ثم تسجّل مستلمه من صفحته.")}</p>
                {preview.unmatched.map((u) => (
                  <label key={u.number} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-chip sm:min-h-9">
                    <input type="checkbox" className="h-[18px] w-[18px] accent-accent" checked={!skip.has(u.number)}
                      onChange={() => setSkip((s) => { const n = new Set(s); if (n.has(u.number)) n.delete(u.number); else n.add(u.number); return n; })} />
                    <span className="flex-1"><Phone n={u.number} /></span>
                    <Money fils={u.amount} />
                  </label>
                ))}
              </section>
            )}
            {preview.matched.length > 0 && (
              <section className="flex flex-col gap-1">
                <h3 className="m-0 text-[14px] font-semibold">{tr("خطوط مطابقة ({0})", preview.matched.length)}</h3>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-line">
                  <DataTable minWidth={420} head={[tr("الرقم"), tr("المبلغ"), tr("صاحبها"), tr("من يدفع")]}>
                    {preview.matched.map((m) => (
                      <tr key={m.lineId}>
                        <td><Phone n={m.number} /></td>
                        <td>
                          <Money fils={m.amount} />
                          <span className="flex flex-wrap gap-1">
                            {m.rows > 1 && <Badge tone="info">{tr("جُمعت سطور: {0}", m.rows)}</Badge>}
                            {m.moved && <Badge tone="warn">{tr("نُقل هذا الشهر")}</Badge>}
                            {m.cancelled && <Badge tone="bad">{tr("خط ملغى")}</Badge>}
                            {m.locked && m.existing !== m.amount && <Badge tone="bad">{tr("مسددة: يبقى {0}", kwd(m.existing || 0))}</Badge>}
                            {!m.locked && m.existing !== null && m.existing !== m.amount && <Badge tone="warn">{tr("كان {0}", kwd(m.existing))}</Badge>}
                            {(m.arrears || 0) > 0 && <Badge tone="warn">{tr("متأخرات {0}", kwd(m.arrears || 0))}</Badge>}
                            {(m.arrears || 0) < 0 && <Badge tone="ok">{tr("رصيد {0}", kwd(-(m.arrears || 0)))}</Badge>}
                            {(m.received || 0) > 0 && <Badge tone="info">{tr("دُفع {0}", kwd(m.received || 0))}</Badge>}
                          </span>
                        </td>
                        <td className="text-[13px]">{m.holderName || tr("بلا مستلم")}</td>
                        <td className="text-[13px]">{m.payerName}</td>
                      </tr>
                    ))}
                  </DataTable>
                </div>
              </section>
            )}
            {preview.missing.length > 0 && (
              <p className="m-0 text-[13px] text-muted">{tr("خطوط فعالة ليست في الملف ({0}):", preview.missing.length)} <span className="num ltr">{preview.missing.map((x) => x.number).join(', ')}</span></p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
