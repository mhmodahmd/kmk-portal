import { useMemo, useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useApi } from '../../lib/useApi';
import { useLinkedView, useViewState } from '../../lib/viewState';
import { dmy, monthLabel } from '../../lib/format';
import { Card, CardHeader, EmptyState, ErrorBox, Loader, PageHeader, StatTile } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { DataTable, FilterBar, Pager, Segmented, TabNav, TableSkeleton, useTable, rowClick } from '../../ui/Controls';
import { Legend, TrendBars } from '../../ui/Dashboard';
import { Menu } from '../../ui/Menu';
import { Select } from '../../ui/Field';
import { cx } from '../../ui/cx';
import { downloadCsv } from '../attendance/shared';
import { ChainDots } from './Chain';
import { ConfBadge, DirectionMark, DueText, LetterDialog, LetterLine, StatusBadge, useCorLookups, type LetterDraft } from './shared';
import type { CorReport, LetterView } from './types';

export function CorLayout() {
  const lk = useCorLookups();
  const [creating, setCreating] = useState<LetterDraft | null>(null);
  const L = lk.data;
  const items = [
    { to: '/correspondence', label: tr("نظرة عامة"), end: true },
    { to: '/correspondence/in', label: tr("الوارد") },
    { to: '/correspondence/out', label: tr("الصادر") },
    { to: '/correspondence/docs', label: tr("كل المستندات") },
    { to: '/correspondence/archive', label: tr("الأرشيف") },
    { to: '/correspondence/historical', label: tr("الأرشيف التاريخي") },
    { to: '/correspondence/report', label: tr("التقرير") },
    ...(L?.isManager ? [{ to: '/correspondence/settings', label: tr("الإعدادات") }] : [])
  ];
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={tr("المستندات")} actions={<>
        <Button variant="primary" icon="plus" onClick={() => setCreating({ direction: 'in' })}>{tr("تسجيل وارد")}</Button>
        <Button variant="secondary" icon="plus" onClick={() => setCreating({ direction: 'out' })}>{tr("تسجيل صادر")}</Button>
        <Menu label={tr("أنواع أخرى")} items={[{ label: tr("مستند داخلي"), icon: 'file', disabled: !L?.types.some((t) => t.direction === 'internal'), onClick: () => setCreating({ direction: 'internal', typeId: L?.types.find((t) => t.direction === 'internal')?.id }) }]} />
      </>} />
      <TabNav label={tr("أقسام المستندات")} items={items} />
      <Outlet />
      {creating && <LetterDialog open onClose={() => setCreating(null)} initial={creating} />}
    </div>
  );
}

const sortValue = (l: LetterView, k: string) => (k === 'wf' ? (l.wf ? l.wf.statusLabel + l.wf.stepName : '') : k === 'status' ? l.statusLabel : k === 'party' ? l.party : k === 'dueDate' ? l.dueDate : (l as unknown as Record<string, unknown>)[k]);

/** جدول الوارد أو الصادر أو كل المستندات أو الأرشيف مع التصفية */
export function LettersPage({ view }: { view: 'in' | 'out' | 'docs' | 'archive' }) {
  const lk = useCorLookups();
  const nav = useNavigate();
  const L = lk.data;
  const k = 'cor.' + view;
  const [status, setStatus] = useLinkedView(k + '.status', 'all', 'status');
  const [year, setYear] = useViewState(k + '.year', '');
  const [assignee, setAssignee] = useViewState(k + '.assignee', '');
  const [category, setCategory] = useViewState(k + '.category', '');
  const [client, setClient] = useViewState(k + '.client', '');
  const [direction, setDirection] = useViewState(k + '.direction', '');
  const [search, setSearch] = useViewState(k + '.q', '');
  const [typeId, setTypeId] = useLinkedView(k + '.type', '', 'type');
  const [conf, setConf] = useViewState(k + '.conf', '');
  const showType = view === 'docs' || view === 'archive';
  const payload = view === 'archive'
    ? { archived: true, direction: direction || undefined }
    : { direction: view === 'docs' ? undefined : view, status: status === 'replied' ? 'replied' : undefined, overdue: status === 'overdue' || undefined };
  const q = useApi<LetterView[]>('cor.list', {
    ...payload, typeId: showType ? typeId || undefined : undefined, confidentiality: conf || undefined,
    year: year || undefined, assigneeId: assignee || undefined, category: category || undefined, clientId: client || undefined
  });
  const rows = useMemo(() => (q.data || []).filter((l) => {
    if (status === 'open' && !l.open) return false;
    const s = search.trim().toLowerCase();
    return !s || [l.subject, l.number, l.party, l.refNo, l.assigneeName, l.typeName, l.tags.join(' '), ...l.listFields.map((x) => x.display)].join(' ').toLowerCase().includes(s);
  }), [q.data, status, search]);
  const t = useTable(rows, { name: k, sort: { key: 'date', dir: 'desc' }, get: sortValue });
  const filtered = !!(search.trim() || year || assignee || category || client || typeId || conf || (view === 'archive' ? direction : status !== 'all'));
  const exportCsv = () => downloadCsv(tr("المستندات.csv"), [
    [tr("الرقم"), tr("النوع"), tr("الموضوع"), tr("الجهة"), tr("التاريخ"), tr("القناة"), tr("التصنيف"), tr("الحالة"), tr("موعد الرد"), tr("المسؤول"), tr("المشروع"), tr("رقم المرجع")],
    ...rows.map((l) => [l.number, l.typeName, l.subject, l.party, dmy(l.date), l.channelLabel, l.category, l.statusLabel, dmy(l.dueDate), l.assigneeName, l.projectName, l.refNo])
  ]);
  return (
    <div className="flex flex-col gap-3">
      <FilterBar id="cor-search" search={search} onSearch={setSearch} placeholder={tr("بحث بالموضوع أو الرقم أو الجهة")} count={q.data && tr("{0} مستند", rows.length)}
        lead={view === 'archive' ? (
          <Segmented label={tr("الاتجاه")} value={direction} onChange={setDirection} options={[{ value: '', label: tr("الكل") }, { value: 'in', label: tr("وارد") }, { value: 'out', label: tr("صادر") }, { value: 'internal', label: tr("داخلي") }]} />
        ) : (
          <Segmented label={tr("الحالة")} value={status} onChange={setStatus}
            options={[{ value: 'all', label: tr("الكل") }, { value: 'open', label: tr("بانتظار الرد") }, { value: 'overdue', label: tr("متأخرة") }, { value: 'replied', label: tr("تم الرد") }]} />
        )}
        filters={[
          showType && { key: 'type', label: tr("النوع"), value: typeId, onChange: setTypeId, options: [{ value: '', label: tr("كل الأنواع") }, ...(L?.types || []).map((x) => ({ value: x.id, label: x.name }))] },
          (L?.clients.length || 0) > 0 && { key: 'client', label: tr("العميل"), value: client, onChange: setClient, options: [{ value: '', label: tr("الكل") }, ...(L?.clients || []).map((c) => ({ value: c.id, label: c.name }))] },
          L?.isManager && { key: 'assignee', label: tr("المسؤول"), value: assignee, onChange: setAssignee, options: [{ value: '', label: tr("الكل") }, ...(L?.people || []).map((p) => ({ value: p.id, label: p.name }))] },
          (L?.categories.length || 0) > 0 && { key: 'category', label: tr("التصنيف"), value: category, onChange: setCategory, options: [{ value: '', label: tr("الكل") }, ...(L?.categories || []).map((c) => ({ value: c, label: c }))] },
          { key: 'year', label: tr("السنة"), value: year, onChange: setYear, options: [{ value: '', label: tr("الكل") }, ...(L?.years || []).map((y) => ({ value: y, label: y }))] },
          { key: 'conf', label: tr("السرية"), value: conf, onChange: setConf, options: [{ value: '', label: tr("الكل") }, ...(L?.confidentialities || []).map((c) => ({ value: c.id, label: c.label }))] }
        ]}
        actions={<Button size="sm" variant="ghost" icon="download" onClick={exportCsv} disabled={!rows.length}>{tr("تصدير CSV (Excel)")}</Button>} />
      <Card padded={false}>
        {q.isError ? <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} /> : !q.data ? <TableSkeleton cols={7} /> : rows.length === 0 ? (
          <EmptyState icon="documents" title={filtered ? tr("لا مستندات تطابق التصفية") : view === 'archive' ? tr("لا مستندات مؤرشفة") : view === 'in' ? tr("لا خطابات واردة") : view === 'out' ? tr("لا خطابات صادرة") : tr("لا مستندات")}
            body={filtered ? tr("جرّب كلمة أخرى أو امسح التصفية.") : view === 'archive' ? tr("الخطابات المنتهية تُنقل إلى الأرشيف من صفحتها، وتبقى قابلة للبحث هنا.") : tr("سجّل الخطاب من الزر أعلى الصفحة، واربطه بالعميل أو المشروع ليظهر في صفحتهما.")} />
        ) : (
          <DataTable sticky sort={t.sort} onSort={t.onSort} pager={<Pager {...t.pager} />} minWidth={1060} title={1}
            head={[{ key: 'number', label: tr("الرقم") }, { key: 'subject', label: tr("الموضوع") }, { key: 'party', label: tr("الجهة") }, { key: 'date', label: tr("التاريخ") },
              { key: 'category', label: tr("التصنيف") }, { key: 'assigneeName', label: tr("المسؤول") }, { key: 'status', label: tr("الحالة") }, { key: 'wf', label: tr("السلسلة") }, { key: 'dueDate', label: tr("موعد الرد") }]}>
            {t.rows.map((l) => (
              <tr key={l.id} className="cursor-pointer hover:bg-chip/40" onClick={rowClick(() => nav('/correspondence/' + l.id))}>
                <td className="whitespace-nowrap"><span className="flex items-center gap-1.5">{showType && <DirectionMark l={l} short />}<span className="num">{l.number}</span></span>{showType && <span className="block text-[12px] text-muted">{l.typeName}</span>}</td>
                <td><span className="flex flex-col"><span className="flex flex-wrap items-center gap-1.5"><Link to={'/correspondence/' + l.id} className="font-semibold text-fg no-underline">{l.subject}</Link><ConfBadge l={l} /></span>
                  <span className="text-[12px] text-muted">{[...l.listFields.map((x) => x.label + ': ' + x.display), l.channelLabel, l.refNo, l.projectName, l.replyToNumber ? tr("رد على {0}", l.replyToNumber) : '', l.filesCount ? tr("{0} مرفق", l.filesCount) : ''].filter(Boolean).join(' · ')}</span></span></td>
                <td className="text-[13px]">{l.clientId ? <Link to={'/crm/clients/' + l.clientId} className="text-fg no-underline hover:underline" onClick={(e) => e.stopPropagation()}>{l.party}</Link> : l.party}</td>
                <td className="num whitespace-nowrap">{dmy(l.date)}</td>
                <td className="text-[13px]">{l.category || '—'}</td>
                <td className="text-[13px]">{l.assigneeName}</td>
                <td><StatusBadge l={l} /></td>
                <td className="min-w-[120px]"><ChainDots wf={l.wf} /></td>
                <td className="whitespace-nowrap">{l.open ? <DueText l={l} /> : l.dueDate ? <span className="num text-[12px] text-muted">{dmy(l.dueDate)}</span> : '—'}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </div>
  );
}

/** التقرير السنوي: الصادر والوارد شهرياً، المتأخر، التوزيع */
export function CorReportPage() {
  const lk = useCorLookups();
  const [year, setYear] = useViewState('cor.report.year', '');
  const y = year || lk.data?.today.slice(0, 4) || '';
  const q = useApi<CorReport>('cor.report', { year: y || undefined });
  if (q.isError) return <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const r = q.data;
  const exportMonths = () => r && downloadCsv(tr("المراسلات-{0}.csv", r.year), [[tr("الشهر"), tr("وارد"), tr("صادر")], ...r.byMonth.map((m) => [monthLabel(m.month), m.in, m.out])]);
  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex flex-wrap items-end gap-3">
        <Select label={tr("السنة")} className="w-32" value={y} onChange={(e) => setYear(e.target.value)} options={(lk.data?.years || [y]).map((v) => ({ value: v, label: v }))} />
        <Button size="sm" variant="ghost" icon="download" onClick={exportMonths} disabled={!r}>{tr("تصدير CSV (Excel)")}</Button>
        <Button size="sm" variant="ghost" icon="printer" onClick={() => window.print()}>{tr("طباعة")}</Button>
      </div>
      {!r ? <Loader /> : (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3 sm:gap-4">
            <StatTile label={tr("خطابات {0}", r.year)} value={r.total} icon="mail" foot={tr("{0} وارد · {1} صادر", r.in, r.out)} />
            <StatTile label={tr("بانتظار الرد")} value={r.awaiting} icon="clock" foot={tr("لها موعد رد لم يحن بعد")} />
            <StatTile label={tr("متأخرة عن موعد الرد")} value={<span className={cx(r.overdueCount > 0 && 'text-bad')}>{r.overdueCount}</span>} icon="alert" foot={r.overdueCount ? tr("تحتاج متابعة الآن") : tr("لا تأخير")} />
            <StatTile label={tr("مؤرشفة")} value={r.archived} icon="archive" foot={tr("رُدّ على {0} من الوارد", r.repliedIn)} />
          </div>
          <Card className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3"><h2 className="m-0 text-[15px] font-semibold">{tr("الصادر والوارد شهرياً")}</h2><Legend series={IN_OUT} /></div>
            {r.total === 0 ? <EmptyState title={tr("لا خطابات في هذه السنة")} /> : <TrendBars data={r.byMonth as unknown as Record<string, string | number>[]} series={IN_OUT} label={tr("الصادر والوارد شهرياً")} labelOf={(x) => monthLabel(String(x.month)).replace(/ \d{4}$/, '')} />}
          </Card>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card padded={false}>
              <CardHeader title={tr("متأخرة عن موعد الرد · {0}", r.overdueCount)} />
              {r.overdue.length === 0 ? <EmptyState title={tr("لا خطابات متأخرة")} /> : r.overdue.map((l) => <LetterLine key={l.id} l={l} />)}
            </Card>
            <div className="flex flex-col gap-4">
              <Card padded={false}>
                <CardHeader title={tr("حسب التصنيف")} />
                {r.byCategory.length === 0 ? <EmptyState title={tr("لا بيانات")} /> : (
                  <DataTable head={[tr("التصنيف"), tr("العدد")]} minWidth={240}>
                    {r.byCategory.map((x) => <tr key={x.category || '-'}><td>{x.category || tr("بلا تصنيف")}</td><td className="num">{x.count}</td></tr>)}
                  </DataTable>
                )}
              </Card>
              <Card padded={false}>
                <CardHeader title={tr("حسب الحالة والقناة")} />
                <DataTable head={[tr("الحالة"), tr("العدد")]} minWidth={240}>
                  {r.byStatus.filter((x) => x.count).map((x) => <tr key={x.status}><td>{x.label}</td><td className="num">{x.count}</td></tr>)}
                  {r.byChannel.map((x) => <tr key={'c' + x.channel}><td className="text-muted">{x.label || tr("قناة غير محددة")}</td><td className="num">{x.count}</td></tr>)}
                </DataTable>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const IN_OUT = [{ key: 'in', label: tr("وارد"), color: 'var(--c-ok)' }, { key: 'out', label: tr("صادر"), color: 'var(--c-accent)' }];
