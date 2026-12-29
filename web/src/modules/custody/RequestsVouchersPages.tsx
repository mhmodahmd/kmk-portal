import { RequestSteps } from '../../ui/Timeline';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useAction, useApi } from '../../lib/useApi';
import { relativeTime } from '../../lib/format';
import { Avatar, Badge, Card, EmptyState, ErrorBox, ListRow, Loader } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { DataTable, Pager, SearchBox, Segmented, useTable } from '../../ui/Controls';
import { ReasonDialog } from '../../ui/Decide';
import { Dialog, useToast } from '../../ui/Overlay';
import { useOpenFile } from '../../ui/FileViewer';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { ACCEPT, filePayload } from './files';
import { Icon } from '../../ui/Icon';
import { useAuth } from '../../app/auth';
import { Money, OpenCustodyDialog, SignActions, V_TONE, VoucherFormDialog, dateLabel, kwd, useCustodyRole, useLookups } from './shared';
import type { CusRequest, VoucherView } from './types';

const REQ_TONE = { pending: 'warn', accountant: 'warn', signing: 'info', approved: 'ok', rejected: 'bad', cancelled: 'neutral', in_chain: 'info', returned: 'warn' } as const;

/** طلبات العهد الجديدة: الموظف يرى طلباته، والمحاسب يعتمد بفتح العهدة أو يرفض */
export function CusRequestsPage() {
  const { staff } = useCustodyRole();
  const { user } = useAuth();
  const q = useApi<CusRequest[]>('cus.request.list', {});
  const [opening, setOpening] = useState<CusRequest | null>(null);
  const [rejecting, setRejecting] = useState<CusRequest | null>(null);
  const [linkId, setLinkId] = useState('');
  const linking = (q.data || []).find((r) => r.id === linkId) || null;
  const reject = useAction('cus.request.reject', { invalidate: ['cus.request.list', 'cus.home'], success: tr("رُفض الطلب"), silentError: true });
  const cancel = useAction('cus.request.cancel', { invalidate: ['cus.request.list', 'cus.home'], success: tr("أُلغي الطلب") });
  const openApproved = useAction<{ id: string }>('cus.request.openApproved', { invalidate: ['cus.request.list', 'cus.home', 'cus.list'], success: tr("فُتحت العهدة") });
  if (q.isError) return <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <Loader />;
  return (
    <Card padded={false}>
      {q.data.length === 0 ? <EmptyState title={tr("لا طلبات")} body={tr("يطلب الموظف عهدة جديدة من «عهدتي» بعد إقفال عهدته السابقة.")} /> : q.data.map((r) => (
        <ListRow key={r.id} leading={<Avatar name={r.employeeName} />}
          title={<>{r.employeeName} · <Money fils={r.amount} /></>}
          sub={<>{relativeTime(r.createdAt)}{r.reason ? ' · ' + r.reason : ''}{r.rejectReason ? ' · ' + r.rejectReason : ''}</>}
          note={<>{r.custodyId && <Link to={'/custody/' + r.custodyId} className="text-accent-fg no-underline">{r.custodyId}</Link>}{r.wf && <RequestSteps wf={r.wf} />}</>}
          badge={<Badge tone={REQ_TONE[r.status]}>{r.statusLabel}</Badge>}
          actions={r.status === 'pending' && r.wfInstanceId ? <>
            {/* اعتمدته السلسلة: يُفتح بما اعتُمد فيها، ولو كان طلب الضاغط نفسه */}
            <Button size="sm" variant="primary" icon="check" disabled={!!r.activeCustodyId} loading={openApproved.isPending} onClick={() => openApproved.mutate({ id: r.id })}>{tr("فتح العهدة باعتماد السلسلة")}</Button>
            {staff && r.userId !== user?.id && <Button size="sm" variant="ghost" disabled={!!r.activeCustodyId} onClick={() => setOpening(r)}>{tr("فتح يدوي")}</Button>}
            {staff && r.userId !== user?.id && <Button size="sm" variant="danger-outline" icon="x" onClick={() => setRejecting(r)}>{tr("رفض")}</Button>}
          </> : staff && r.status === 'pending' ? (r.userId && r.userId === user?.id ? <span className="text-[13px] text-muted">{tr("طلبك أنت: يفتحه محاسب آخر")}</span> : <>
            <Button size="sm" variant="primary" icon="check" disabled={!!r.activeCustodyId} onClick={() => setOpening(r)}>{tr("فتح العهدة")}</Button>
            <Button size="sm" variant="danger-outline" icon="x" onClick={() => setRejecting(r)}>{tr("رفض")}</Button>
          </>) : staff && r.status === 'in_chain' && r.wf?.status === 'running' ? (
            // مرحلة الاعتماد الحالية في السلسلة: رابط لمسؤولها يعتمد به بلا حساب (docs/09)
            <Button size="sm" variant="secondary" icon="key" onClick={() => setLinkId(r.id)}>{tr("رابط المدير")}</Button>
          ) : !staff && (r.status === 'pending' || r.status === 'in_chain' || r.status === 'returned') ? <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate({ id: r.id })}>{tr("إلغاء الطلب")}</Button> : null} />
      ))}
      <OpenCustodyDialog open={!!opening} onClose={() => setOpening(null)} preset={opening ? { employeeId: opening.employeeId, amount: opening.amount, requestId: opening.id } : undefined} />
      <Dialog open={!!linking} onClose={() => setLinkId('')} title={tr("رابط اعتماد طلب العهدة")}>
        {linking && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5 rounded-lg bg-chip px-3 py-2.5">
              <b>{linking.employeeName} · <Money fils={linking.amount} /></b>
              {linking.wf && <RequestSteps wf={linking.wf} />}
            </div>
            <p className="m-0 text-[13px] text-muted">{tr("الرابط لمسؤول مرحلة الاعتماد الحالية في السلسلة. يفتحه بلا حساب ويوقّع أو يرفض، فيُسجَّل قراره في مرحلته وتكمل السلسلة.")}</p>
            <SignActions kind="request" id={linking.id} info={linking.signLink} linkOnly />
          </div>
        )}
      </Dialog>
      <ReasonDialog open={!!rejecting} onClose={() => setRejecting(null)} title={tr("رفض طلب العهدة")} label={tr("سبب الرفض")} confirmLabel={tr("رفض")} danger
        onConfirm={(reason) => reject.mutateAsync({ id: rejecting!.id, reason })} />
    </Card>
  );
}

/** السندات: الكل للمحاسب، وطلبات المستخدم وسندات عهده لغيره */
export function VouchersPage() {
  const { staff, admin } = useCustodyRole();
  const [type, setType] = useState<'' | 'payment' | 'receipt'>('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<'' | 'request' | 'create'>('');
  const [acting, setActing] = useState<{ v: VoucherView; kind: 'reject' | 'cancel' } | null>(null);
  // من صفحة القرار (?sign=): اعتمد المحاسب السند هناك، فتُفتح نافذة رابط المدير مباشرة
  const [params, setParams] = useSearchParams();
  const [signingId, setSigningId] = useState(params.get('sign') || '');
  const lk = useLookups();
  const q = useApi<VoucherView[]>('cus.voucher.list', {});
  const inv = { invalidate: ['cus.voucher.list', 'cus.home'] };
  // بعد اعتماد المحاسب تُفتح نافذة رابط المدير مباشرة
  const approve = useAction<{ id: string }, VoucherView>('cus.voucher.approve', { ...inv, success: tr("اعتمدتَ السند، وهو الآن بانتظار اعتماد المدير"), onSuccess: (v) => setSigningId(v.id) });
  const signing = (q.data || []).find((v) => v.id === signingId) || null;
  const reject = useAction('cus.voucher.reject', { ...inv, success: tr("رُفض الطلب"), silentError: true });
  const cancel = useAction('cus.voucher.cancel', { ...inv, success: tr("أُلغي السند"), silentError: true });
  const toast = useToast();
  const qc = useQueryClient();
  const [uploading, setUploading] = useState('');
  const drive = !!lk.data?.drive;
  const attach = async (voucherId: string, file?: File) => {
    if (!file) return;
    setUploading(voucherId);
    try { await api('cus.voucher.attachment.upload', { voucherId, ...(await filePayload(file)) }); toast(tr("أُرفق الملف")); await qc.invalidateQueries({ queryKey: ['cus.voucher.list'] }); }
    catch (e) { toast(e instanceof Error ? e.message : tr("تعذّر رفع الملف."), 'bad'); }
    finally { setUploading(''); }
  };
  const openFile = useOpenFile();
  const rows = useMemo(() => (q.data || []).filter((v) => (!type || v.type === type) && (!search || (v.number + ' ' + v.partyName + ' ' + v.reason).includes(search.trim()))), [q.data, type, search]);
  const t = useTable(rows, { sort: { key: 'date', dir: 'desc' } });
  if (q.isError) return <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox id="v-q" value={search} onChange={setSearch} placeholder={tr("بحث بالرقم أو الاسم أو البيان")} />
          <Button icon="plus" onClick={() => setForm('request')}>{tr("طلب سند")}</Button>
          {staff && <Button variant="primary" icon="plus" onClick={() => setForm('create')}>{tr("إصدار سند")}</Button>}
        </div>
        <Segmented label={tr("نوع السند")} value={type} onChange={setType} options={[{ value: '', label: tr("الكل") }, { value: 'payment', label: tr("صرف") }, { value: 'receipt', label: tr("قبض") }]} />
      </Card>
      <Card padded={false}>
        {q.isPending ? <Loader /> : rows.length === 0 ? <EmptyState title={tr("لا سندات")} /> : (
          <DataTable sticky sort={t.sort} onSort={t.onSort} pager={<Pager {...t.pager} />} minWidth={900}
            head={[{ key: 'number', label: tr("السند") }, { key: 'date', label: tr("التاريخ") }, { key: 'partyName', label: tr("الطرف") }, { key: 'reason', label: tr("البيان") }, { key: 'amount', label: tr("المبلغ") }, { key: 'statusLabel', label: tr("الحالة") }, '']}>
            {t.rows.map((v) => (
              <tr key={v.id}>
                <td><span className="font-semibold">{v.typeLabel}</span><div className="text-[12px] text-muted num">{v.number || '—'}</div></td>
                <td className="num whitespace-nowrap">{dateLabel(v.date)}</td>
                <td>{v.partyName}</td>
                <td className="max-w-[280px]"><div className="truncate" title={v.reason}>{v.reason}</div>{v.custodyId && <Link to={'/custody/' + v.custodyId} className="text-[12px] text-accent-fg no-underline">{v.custodyId}</Link>}
                  {v.attachments.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {v.attachments.map((a) => (
                        <button key={a.id} type="button" onClick={() => openFile('cus.attachment.content', { id: a.id })} title={a.fileName}
                          className="inline-flex max-w-[180px] items-center gap-1 rounded-md bg-chip px-2 py-0.5 text-[12px] cursor-pointer hover:text-accent-fg">
                          <Icon name="file" size={12} className="shrink-0" /><span className="truncate">{a.fileName}</span>
                        </button>
                      ))}
                    </div>
                  )}</td>
                <td><Money fils={v.amount} strong /></td>
                <td>
                  <Badge tone={V_TONE[v.status]}>{v.statusLabel}</Badge>
                  {v.status === 'requested' && !v.canApprove && lk.data?.companyAccountantName && <div className="mt-1 text-[12px] text-muted">{tr("يعتمده {0}", lk.data.companyAccountantName)}</div>}
                  {v.status === 'signing' && v.chain?.wf && (v.chain.wf.status === 'running' || v.chain.wf.status === 'returned') && <div className="mt-1"><RequestSteps wf={v.chain.wf} /></div>}
                  {v.status === 'signing' && v.signLink && <div className="mt-1 text-[12px] text-muted">{v.signLink.status === 'open' ? tr("أُرسل الرابط للمدير") : v.signLink.status === 'rejected' ? tr("رفض المدير: {0}", v.signLink.rejectReason) : v.signLink.status === 'expired' ? tr("انتهت صلاحية الرابط") : ''}</div>}
                  {v.status === 'active' && <div className="mt-1 text-[12px] text-muted">{v.signed ? tr("اعتمده المدير") : tr("بلا توقيع المدير (قبل التحديث)")}</div>}
                </td>
                <td className="text-left whitespace-nowrap">
                  {v.number && <Link to={'/custody/print/voucher/' + v.id} className="inline-flex min-h-11 items-center gap-1 px-2 text-accent-fg no-underline sm:min-h-8"><Icon name="printer" size={16} />{tr("طباعة")}</Link>}
                  {v.canAttach && drive && (
                    <label className="inline-flex min-h-11 cursor-pointer items-center gap-1 px-2 text-accent-fg sm:min-h-8">
                      <Icon name={uploading === v.id ? 'refresh' : 'file'} size={16} />{uploading === v.id ? tr("جارٍ الرفع") : tr("إرفاق")}
                      <input type="file" accept={ACCEPT} className="sr-only" disabled={!!uploading} onChange={(ev) => { attach(v.id, ev.target.files?.[0]); ev.target.value = ''; }} />
                    </label>
                  )}
                  {v.canApprove && <Button size="sm" variant="ghost" icon="check" loading={approve.isPending} onClick={() => approve.mutate({ id: v.id })}>{tr("اعتماد المحاسب")}</Button>}
                  {staff && v.status === 'signing' && <Button size="sm" variant="secondary" icon="key" onClick={() => setSigningId(v.id)}>{v.chain?.wf && (v.chain.wf.status === 'running' || v.chain.wf.status === 'returned') ? tr("اعتماد الإدارة") : tr("رابط المدير")}</Button>}
                  {v.canApprove && <Button size="sm" variant="ghost" icon="x" onClick={() => setActing({ v, kind: 'reject' })}>{tr("رفض")}</Button>}
                  {(admin && (v.status === 'active' || v.status === 'signing' || v.status === 'requested')) && <Button size="sm" variant="ghost" icon="trash" onClick={() => setActing({ v, kind: 'cancel' })}>{tr("إلغاء السند")}</Button>}
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      <VoucherFormDialog open={!!form} request={form === 'request'} onClose={() => setForm('')} />
      <Dialog open={!!signing} onClose={() => { setSigningId(''); if (params.has('sign')) setParams({}, { replace: true }); }} title={tr("اعتماد المدير")}>
        {signing && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5 rounded-lg bg-chip px-3 py-2.5">
              <b>{signing.typeLabel} <span className="num">{signing.number}</span></b>
              <span className="text-[13px] text-muted">{tr("{0} · {1} · اعتمده {2}", signing.partyName, kwd(signing.amount), signing.approvedByName)}</span>
            </div>
            {signing.status === 'signing' ? <>
              {!(signing.chain?.wf && (signing.chain.wf.status === 'running' || signing.chain.wf.status === 'returned')) && <p className="m-0 text-[13px] text-muted">{tr("أنشئ رابطاً وأرسله للمدير. بعد توقيعه يصبح السند سارياً.")}</p>}
              <SignActions kind="voucher" id={signing.id} info={signing.signLink} chain={signing.chain} />
            </> : <p className="m-0 text-ok">{tr("اعتمده المدير، والسند ساري.")}</p>}
          </div>
        )}
      </Dialog>
      <ReasonDialog open={!!acting} onClose={() => setActing(null)} title={acting?.kind === 'reject' ? tr("رفض طلب السند") : tr("إلغاء السند")}
        label={acting?.kind === 'reject' ? tr("سبب الرفض") : tr("سبب الإلغاء")} confirmLabel={acting?.kind === 'reject' ? tr("رفض") : tr("إلغاء السند")} danger
        onConfirm={(reason) => (acting!.kind === 'reject' ? reject : cancel).mutateAsync({ id: acting!.v.id, reason })} />
    </div>
  );
}
