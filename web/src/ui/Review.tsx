/**
 * صفحة القرار (docs/02، docs/03): شكل واحد لأي طلب ينتظر اعتماداً، بترتيب ما يحتاجه صاحب القرار:
 * من يطلب وماذا، ثم الأرقام، ثم السبب، ثم المرفقات وبنود العهدة، ثم مسار الطلب، ثم أزرار القرار.
 * ReviewBody للعرض، وReviewDecision لأزرار القرار ونافذة التأكيد التي تذكر أثره. الأثر وكل الجمل من الخادم (Home.review).
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { tr } from '../lib/i18n';
import { ApiError } from '../lib/api';
import { dmy, formatDateTime, kwd, relativeTime } from '../lib/format';
import type { ChainView } from '../modules/correspondence/types';
import type { Review, ReviewAction, ReviewActionId, ReviewCustody } from '../lib/types';
import { Button } from './Button';
import { Bars } from './Dashboard';
import { Avatar, Badge, Card } from './Display';
import { FileButtons, type FileVia } from './FileViewer';
import { Select, TextInput, Textarea } from './Field';
import { Icon, type IconName } from './Icon';
import { Dialog } from './Overlay';
import { Timeline, chainSteps } from './Timeline';
import { cx } from './cx';

const VALUE_TONE = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', accent: 'text-accent-fg', '': '' } as const;
const ACT_ICON: Record<ReviewActionId, IconName> = { approve: 'check', return: 'refresh', reject: 'x', ask: 'chat', forward: 'user' };

function Part({ title, children, count }: { title: string; children: ReactNode; count?: number }) {
  return (
    <Card className="flex flex-col gap-3">
      <h3 className="m-0 text-[16px] font-semibold">{title}{count ? <span className="num ms-1.5 text-[13px] font-medium text-muted">({count})</span> : null}</h3>
      {children}
    </Card>
  );
}

export function ReviewBody({ r }: { r: Review }) {
  const files = r.files.length > 0;
  return (
    <>
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{r.typeLabel}</Badge>
          <Badge tone="warn">{tr("بانتظار قرارك")}</Badge>
          {r.overdue && <Badge tone="bad">{tr("متأخرة")}</Badge>}
        </div>
        <h2 className="m-0 text-[20px] font-bold leading-snug">{r.title}</h2>
        {r.who && (
          <div className="flex items-center gap-3">
            <Avatar name={r.who.name} size={40} />
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold">{r.who.name}</span>
              <span className="text-[13px] text-muted">{[r.who.jobTitle, r.who.department].filter(Boolean).join(' · ')}
                {r.createdAt && <span title={formatDateTime(r.createdAt)}>{r.who.jobTitle || r.who.department ? ' · ' : ''}{r.createdAt.length > 10 ? relativeTime(r.createdAt) : dmy(r.createdAt)}</span>}</span>
            </span>
          </div>
        )}
        {r.onBehalfOf && <div className="rounded-lg bg-accent-soft px-3 py-2.5 text-[13px]">{tr("تقرر نيابةً عن {0} بالتفويض.", r.onBehalfOf)}</div>}
        {r.highlights.length > 0 && (
          <dl className={cx('m-0 grid gap-2', r.highlights.length === 1 ? 'grid-cols-1' : r.highlights.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2', r.highlights.length === 4 && 'xl:grid-cols-4')}>
            {r.highlights.map((h) => (
              // ثلاثة أرقام على الجوال: سطر لكل رقم، فتبقى الصفحة قصيرة
              <div key={h.k} className={cx('flex min-w-0 gap-x-3 gap-y-0.5 rounded-lg bg-bg px-3 py-2.5', r.highlights.length === 3 ? 'flex-wrap items-baseline justify-between sm:flex-col sm:flex-nowrap sm:items-stretch sm:justify-start' : 'flex-col')}>
                <dt className="text-[12px] text-muted">{h.k}</dt>
                <dd className={cx('m-0 break-words text-[16px] font-bold num', VALUE_TONE[h.tone || ''])}>{h.v}</dd>
              </div>
            ))}
          </dl>
        )}
        {r.facts.length > 0 && (
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            {r.facts.map((f) => <div key={f.k} className="min-w-0"><dt className="text-[12px] text-muted">{f.k}</dt><dd className="num m-0 break-words font-medium">{f.v}</dd></div>)}
          </dl>
        )}
        <div className="flex flex-col gap-1 border-t border-line pt-3">
          <span className="text-[12px] text-muted">{r.reasonLabel}</span>
          {r.reason ? <p className="m-0 whitespace-pre-wrap break-words leading-relaxed">{r.reason}</p> : <span className="text-muted">{tr("لم يُكتب شيء.")}</span>}
        </div>
      </Card>

      {files && <Part title={tr("المرفقات")} count={r.files.length}><FileButtons files={r.files} via={r.fileVia} /></Part>}
      {r.custody && <CustodyParts c={r.custody} via={r.fileVia} />}
      {(r.chain || r.steps.length > 0) && (
        <Part title={tr("مسار الطلب")}>
          {r.chain ? <ChainPath r={r} chain={r.chain} /> : <Timeline start={r.start || undefined} steps={r.steps} />}
        </Part>
      )}
    </>
  );
}

/** السلسلة قد يبدؤها غير صاحب الطلب (المحاسب يرسل السند وكشف الإقفال)، فتظهر الخطوتان */
function ChainPath({ r, chain }: { r: Review; chain: ChainView }) {
  const sent = { by: chain.startedByName, at: chain.startedAt }, steps = chainSteps(chain);
  if (!r.who || r.who.name === sent.by) return <Timeline start={sent} steps={steps} />;
  return <Timeline start={{ by: r.who.name, at: r.createdAt }} steps={[{ key: '_sent', name: tr("مراجعته وإرساله للاعتماد"), status: 'done', actorName: sent.by, at: sent.at }, ...steps]} />;
}

/** زر في قوائم الوحدات يفتح صفحة القرار للطلب */
export function ReviewLink({ kind, id }: { kind: string; id: string }) {
  return <Link to={'/inbox/' + kind + '/' + id} className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-3 text-[13px] font-semibold text-on-accent no-underline hover:bg-accent-hover sm:h-8 sm:min-h-0">{tr("اعتماد أو رفض")}</Link>;
}

/** تفاصيل العهدة عند إقفالها: توزيع المصروف، وكل بند بمبلغه ومرفقاته، والسندات */
function CustodyParts({ c, via }: { c: ReviewCustody; via: FileVia | null }) {
  const [all, setAll] = useState(false);
  const FIRST = 12, items = all ? c.items : c.items.slice(0, FIRST);
  return (
    <>
      {c.categories.length > 0 && (
        <Part title={tr("أين صُرفت العهدة")}>
          <Bars max={c.spent || 1} rows={c.categories.map((x) => ({ key: x.name, label: x.name, value: x.amount, display: kwd(x.amount), sub: tr("{0} بند", x.count) }))} />
        </Part>
      )}
      <Card padded={false}>
        <h3 className="m-0 px-5 py-4 text-[16px] font-semibold">{tr("البنود ({0})", c.items.length)}</h3>
        {c.items.length === 0 && <p className="m-0 px-5 pb-4 text-muted">{tr("لا مصروفات في هذه العهدة.")}</p>}
        <ul className="m-0 flex list-none flex-col p-0">
          {items.map((e) => (
            <li key={e.id} className="flex flex-col gap-2 border-t border-line px-5 py-3">
              <span className="flex items-start gap-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="break-words font-medium">{e.description || e.category}</span>
                  <span className="num break-words text-[13px] text-muted">{[dmy(e.date), e.entryType === 'receipt' ? e.entryLabel : e.category, e.project, e.vendor, e.invoiceNo].filter(Boolean).join(' · ')}</span>
                </span>
                <b className={cx('num shrink-0 whitespace-nowrap', e.entryType === 'receipt' && 'text-ok')}>{e.entryType === 'receipt' ? '+' : ''}{kwd(e.amount)}</b>
              </span>
              {e.attachments.length > 0 ? <FileButtons files={e.attachments} via={via} small />
                : e.entryType === 'expense' && <span className="inline-flex items-start gap-1.5 text-[13px] text-warn"><Icon name="alert" size={14} className="mt-1 shrink-0" />{e.noAttachmentReason ? tr("بلا مرفق: {0}", e.noAttachmentReason) : tr("بلا مرفق")}</span>}
              {e.reviewNote && <span className="rounded-md bg-warn-bg px-2.5 py-1.5 text-[13px] text-warn">{tr("ملاحظة المحاسب: {0}", e.reviewNote)}</span>}
            </li>
          ))}
        </ul>
        {c.items.length > FIRST && !all && <div className="border-t border-line p-3 text-center"><Button variant="ghost" onClick={() => setAll(true)}>{tr("عرض كل البنود ({0})", c.items.length)}</Button></div>}
      </Card>
      {c.vouchers.length > 0 && (
        <Card padded={false}>
          <h3 className="m-0 px-5 py-4 text-[16px] font-semibold">{tr("السندات")}</h3>
          <ul className="m-0 flex list-none flex-col p-0">
            {c.vouchers.map((v) => (
              <li key={v.id} className="flex flex-col gap-2 border-t border-line px-5 py-3">
                <span className="flex items-start gap-3">
                  <span className="flex min-w-0 flex-1 flex-col"><span className="font-medium">{v.label}</span><span className="break-words text-[13px] text-muted">{[v.statusLabel, v.reason].filter(Boolean).join(' · ')}</span></span>
                  <b className="num shrink-0 whitespace-nowrap">{kwd(v.amount)}</b>
                </span>
                {v.attachments.length > 0 && <FileButtons files={v.attachments} via={via} small />}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

export interface DecisionInput { action: 'approve' | 'return' | 'reject'; note: string; settlementMethod?: string; paymentMethod?: string; chequeNo?: string }

/**
 * القرار: شريط الأزرار (ملتصق أسفل الشاشة على الجوال فوق شريط التنقل) وفيه سبب تعذّر الاعتماد إن وُجد، ثم نافذة تأكيد تذكر أثر القرار.
 * الرفض والإعادة يحتاجان سبباً. onDecide يعيد Promise، وخطؤه يظهر داخل النافذة. onOther للاستيضاح والإحالة في السلاسل.
 */
export function ReviewDecision({ r, onDecide, onOther }: { r: Review; onDecide: (d: DecisionInput) => Promise<unknown>; onOther?: (id: 'ask' | 'forward') => void }) {
  const [open, setOpen] = useState<ReviewAction | null>(null);
  const main = r.actions.filter((a) => a.id !== 'ask' && a.id !== 'forward'), others = onOther ? r.actions.filter((a) => a.id === 'ask' || a.id === 'forward') : [];
  const blocked = main.find((a) => a.blocked)?.blocked;
  return (
    <>
      {others.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-muted">{tr("تحتاج غير ذلك؟")}</span>
          {others.map((a) => <Button key={a.id} size="sm" icon={ACT_ICON[a.id]} title={a.effect} onClick={() => onOther!(a.id as 'ask' | 'forward')}>{a.label}</Button>)}
        </div>
      )}
      <div role="group" aria-label={tr("القرار")} className="sticky bottom-[calc(62px+max(env(safe-area-inset-bottom),10px))] z-20 flex flex-wrap gap-2 rounded-xl border border-line bg-surface-2 p-3 shadow-lg lg:bottom-4">
        {blocked && <div className="flex w-full gap-2 text-[13px] text-bad"><Icon name="alert" size={16} className="mt-0.5 shrink-0" /><span><b>{tr("لا يمكن الاعتماد الآن:")}</b> {blocked}</span></div>}
        {r.signLink && <Link to={r.signLink} className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-3 text-center font-semibold text-on-accent no-underline hover:bg-accent-hover"><Icon name="edit" size={18} className="shrink-0" />{tr("افتح المستند ووقّعه")}</Link>}
        {main.map((a) => a.id === 'approve'
          ? <Button key={a.id} variant="primary" icon="check" className="!h-11 min-w-0 flex-1 !px-3" disabled={!!a.blocked} onClick={() => setOpen(a)}>{a.label}</Button>
          : <Button key={a.id} variant={a.id === 'reject' ? 'danger-outline' : 'secondary'} className="!h-11 !px-3 sm:min-w-28" onClick={() => setOpen(a)}>{a.label}</Button>)}
      </div>
      {open && <DecisionDialog r={r} a={open} onClose={() => setOpen(null)} onDecide={onDecide} />}
    </>
  );
}

const ASK = {
  approve: { label: tr("ملاحظة (اختياري)"), need: '' },
  return: { label: tr("ما المطلوب تعديله؟"), need: tr("اكتب المطلوب تعديله ليعرفه صاحب الطلب.") },
  reject: { label: tr("سبب الرفض"), need: tr("اكتب سبب الرفض ليصل إلى صاحب الطلب.") }
};

function DecisionDialog({ r, a, onClose, onDecide }: { r: Review; a: ReviewAction; onClose: () => void; onDecide: (d: DecisionInput) => Promise<unknown> }) {
  const id = a.id as DecisionInput['action'], T = ASK[id], settle = id === 'approve' ? r.settle : null;
  const [note, setNote] = useState('');
  const [method, setMethod] = useState(settle?.methods[0]?.id || '');
  const [pay, setPay] = useState(settle?.pays[0]?.id || '');
  const [cheque, setCheque] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (T.need && !note.trim()) { setError(T.need); return; }
    setError(''); setBusy(true);
    try {
      await onDecide({ action: id, note: note.trim(), ...(settle ? { settlementMethod: method, ...(method === 'voucher' ? { paymentMethod: pay, chequeNo: cheque.trim() } : {}) } : {}) });
      onClose();
    } catch (e) { setError(e instanceof ApiError ? e.message : tr("تعذّر حفظ القرار.")); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={tr("{0}: {1}", a.label, r.title)} onSubmit={go}
      footer={<><Button type="submit" variant={id === 'reject' ? 'danger' : 'primary'} icon={ACT_ICON[id]} className="flex-1" loading={busy}>{a.label}</Button>
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="m-0 leading-relaxed">{a.effect}</p>
        {settle && (
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 p-0 font-medium">{tr("ماذا يحدث للمبلغ؟")}</legend>
            {settle.methods.map((m) => (
              <label key={m.id} className={cx('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2', method === m.id ? 'border-accent bg-accent-soft' : 'border-line')}>
                <input type="radio" name="settle" className="h-4 w-4 shrink-0 accent-[var(--c-accent)]" checked={method === m.id} onChange={() => setMethod(m.id)} />{m.label}
              </label>
            ))}
            {method === 'voucher' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select label={tr("طريقة الدفع")} value={pay} onChange={(e) => setPay(e.target.value)} options={settle.pays.map((p) => ({ value: p.id, label: p.label }))} />
                {pay === 'cheque' && <TextInput label={tr("رقم الشيك")} value={cheque} onChange={(e) => setCheque(e.target.value)} />}
              </div>
            )}
          </fieldset>
        )}
        {!a.noNote && <Textarea label={T.label} required={!!T.need} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />}
        {error && <div role="alert" className="rounded-lg bg-bad-bg px-3 py-2.5 text-bad">{error}</div>}
      </div>
    </Dialog>
  );
}
