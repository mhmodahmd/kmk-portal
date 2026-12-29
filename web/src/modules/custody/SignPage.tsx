import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { tr } from '../../lib/i18n';
import { api, ApiError } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { Card, EmptyState, Loader } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { Textarea } from '../../ui/Field';
import { SignaturePad, signatureFromFile } from '../../ui/SignaturePad';
import { Segmented } from '../../ui/Controls';
import { StatementDocument, VoucherDocument } from './Documents';
import type { StatementDoc, VoucherDoc } from './types';
import type { Review } from '../../lib/types';
import { ReviewBody } from '../../ui/Review';
import { Icon } from '../../ui/Icon';
import { cx } from '../../ui/cx';

interface SignViewData { kind: 'voucher' | 'statement' | 'request'; kindLabel: string; title: string; amount: number; managerName: string; expiresAt: string; doc: VoucherDoc | StatementDoc | object; review: Review }

/** صفحة اعتماد المدير (بلا حساب): الرمز السرّي في الرابط هو الصلاحية. يرسم توقيعه أو يرفع صورته، والرابط يُغلق بعد التوقيع */
export default function SignPage({ token }: { token: string }) {
  const q = useQuery({ queryKey: ['cus.sign.view', token], queryFn: () => api<SignViewData>('cus.sign.view', { token }), retry: false, gcTime: 0 });
  const [sig, setSig] = useState('');
  const [mode, setMode] = useState<'draw' | 'upload'>('draw');
  const [upload, setUpload] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [showDoc, setShowDoc] = useState(false);

  const go = async (action: 'cus.sign.submit' | 'cus.sign.reject', p: Record<string, unknown>) => {
    setBusy(true); setError('');
    try { const r = await api<{ message: string }>(action, { token, ...p }); setDone(r.message); }
    catch (e) { setError(e instanceof ApiError ? e.message : tr("تعذّر الإرسال. حاول مرة أخرى.")); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-bg px-4 py-6">
      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4">
        {q.isPending ? <Loader /> : q.isError ? (
          <Card><EmptyState title={tr("لا يمكن فتح الرابط")} body={(q.error as Error).message} /></Card>
        ) : done ? (
          <Card><EmptyState title={done} body={tr("يمكنك إغلاق هذه الصفحة.")} /></Card>
        ) : (
          <>
            <Card className="flex flex-col gap-1">
              <h1 className="m-0 text-[20px] font-bold">{tr("بانتظار اعتمادك وتوقيعك")}</h1>
              <span className="text-muted">{tr("الرابط باسم {0}، وصالح حتى {1}", q.data.managerName, formatDateTime(q.data.expiresAt))}</span>
              <span className="text-[13px] text-muted">{q.data.kind === 'request' ? tr("قرارك يُسجَّل في مرحلتك بالسلسلة باسمك، ويُغلق الرابط بعده نهائياً.") : tr("اعتمده المحاسب. بعد توقيعك يُغلق الرابط نهائياً.")}</span>
            </Card>
            <ReviewBody r={q.data.review} />
            {/* المستند الرسمي الذي يُوقَّع: ملخصه أعلاه، ونصه كاملاً هنا */}
            {q.data.kind !== 'request' && (
              <Card padded={false}>
                <button type="button" aria-expanded={showDoc} onClick={() => setShowDoc((x) => !x)} className="flex min-h-12 w-full items-center gap-2.5 px-5 py-3 text-start font-semibold text-accent-fg cursor-pointer">
                  <Icon name="file" size={18} className="shrink-0" /><span className="flex-1">{q.data.kind === 'voucher' ? tr("السند الذي ستوقّعه") : tr("كشف التسوية الذي ستوقّعه")}</span>
                  <Icon name="chevronDown" size={18} className={cx('shrink-0 transition-transform', showDoc && 'rotate-180')} />
                </button>
                {showDoc && <div className="overflow-x-auto border-t border-line">{q.data.kind === 'voucher' ? <VoucherDocument doc={q.data.doc as VoucherDoc} /> : <StatementDocument doc={q.data.doc as StatementDoc} />}</div>}
              </Card>
            )}
            <Card className="flex flex-col gap-3">
              {!rejecting ? (
                <>
                  <h2 className="m-0 text-[16px] font-semibold">{tr("توقيعك")}</h2>
                  <Segmented label={tr("طريقة التوقيع")} value={mode} onChange={(m) => { setMode(m); setError(''); }}
                    options={[{ value: 'draw', label: tr("رسم التوقيع") }, { value: 'upload', label: tr("رفع صورة التوقيع") }]} />
                  {mode === 'draw' ? <SignaturePad onChange={setSig} /> : (
                    <div className="flex flex-col gap-2">
                      {upload && <img src={upload} alt={tr("صورة التوقيع")} className="max-h-[140px] self-start rounded-lg border border-line bg-white p-2" />}
                      <label className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 self-start rounded-lg border border-line bg-surface px-4 font-medium hover:border-line-strong">
                        {upload ? tr("اختيار صورة أخرى") : tr("اختيار صورة التوقيع")}
                        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (ev) => {
                          const file = ev.target.files?.[0]; ev.target.value = '';
                          if (!file) return;
                          setError('');
                          try { setUpload(await signatureFromFile(file)); } catch (e) { setUpload(''); setError(e instanceof Error ? e.message : tr("تعذّرت قراءة الصورة.")); }
                        }} />
                      </label>
                      <span className="text-[12px] text-muted">{tr("صورة واضحة للتوقيع على خلفية بيضاء، PNG أو JPG.")}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" icon="check" className="flex-1" disabled={!(mode === 'draw' ? sig : upload)} loading={busy} onClick={() => go('cus.sign.submit', { data: mode === 'draw' ? sig : upload })}>{tr("اعتماد وتوقيع")}</Button>
                    <Button variant="danger-outline" icon="x" onClick={() => setRejecting(true)}>{tr("رفض")}</Button>
                  </div>
                </>
              ) : (
                <>
                  <Textarea label={tr("سبب الرفض")} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
                  <div className="flex gap-2">
                    <Button variant="danger" className="flex-1" loading={busy} onClick={() => go('cus.sign.reject', { reason })}>{tr("إرسال الرفض")}</Button>
                    <Button variant="ghost" onClick={() => setRejecting(false)}>{tr("تراجع")}</Button>
                  </div>
                </>
              )}
              {error && <div role="alert" className="rounded-lg bg-bad-bg px-3 py-2.5 text-bad">{error}</div>}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
