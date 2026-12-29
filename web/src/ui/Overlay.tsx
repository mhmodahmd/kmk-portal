import { tr } from '../lib/i18n';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { Button } from './Button';
import { cx } from './cx';
import { validateForm } from './Field';

/** الحوارات المفتوحة بترتيب الفتح؛ آخرها فقط يستجيب للكيبورد (Escape وحلقة Tab) */
const STACK: HTMLElement[] = [];
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const DOUBLE_SUBMIT_MS = 700;

/**
 * نافذة حوار: على الجوال ورقة من الأسفل، وعلى الحاسوب في الوسط، أو لوحة جانبية بطول الشاشة للنماذج الطويلة.
 * - التركيز محبوس داخلها (Tab يدور) ويعود إلى العنصر السابق عند الإغلاق.
 * - مع `onSubmit` يصبح المحتوى نموذجاً: Enter يرسل، والحقول الإلزامية تُتحقَّق محلياً قبل الاستدعاء،
 *   وزر الحفظ في `footer` يكون `type="submit"`. والنموذج الذي عُدّل لا يُغلق بالنقر خارجه أو Escape أو × قبل سؤال المستخدم.
 * - `wide` نموذج طويل: لوحة جانبية (640px)، وبلا `onSubmit` نافذة وسطية عريضة. `side` يحدد ذلك صراحة.
 */
export function Dialog({ open, onClose, title, children, footer, wide, side, onSubmit }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; side?: boolean; onSubmit?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = useId();
  const dirty = useRef(false);
  const sentAt = useRef(0);
  const [asking, setAsking] = useState(false);
  const isForm = !!onSubmit;
  const drawer = side ?? (!!wide && isForm);

  /** الإغلاق غير الصريح (الخلفية، Escape، ×): يسأل أولاً إن كان في النموذج تعديل */
  const tryClose = useRef(() => {});
  tryClose.current = () => { if (isForm && dirty.current) setAsking(true); else closeRef.current(); };

  useEffect(() => {
    if (!open) return;
    const el = ref.current!;
    STACK.push(el);
    dirty.current = false;
    setAsking(false);
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (STACK[STACK.length - 1] !== el) return;
      if (e.key === 'Escape') { tryClose.current(); return; }
      if (e.key !== 'Tab') return;
      const els = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.tabIndex >= 0 && (x.offsetParent !== null || x.getClientRects().length > 0));
      if (!els.length) { e.preventDefault(); return; }
      const first = els[0], last = els[els.length - 1], active = document.activeElement as HTMLElement | null;
      const inside = active && el.contains(active);
      if (e.shiftKey ? (!inside || active === first) : (!inside || active === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    };
    const onEdit = (e: Event) => { if (!(e.target as HTMLElement).closest?.('[data-ignore-dirty]')) dirty.current = true; };
    const onLeave = (e: BeforeUnloadEvent) => { if (isForm && dirty.current) e.preventDefault(); };
    document.addEventListener('keydown', onKey);
    el.addEventListener('input', onEdit);
    window.addEventListener('beforeunload', onLeave);
    // أول حقل إدخال، وإلا أول زر بعد زر الإغلاق. على شاشات اللمس لا تُفتح لوحة المفاتيح قبل أن يقرأ المستخدم النموذج
    const buttons = Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled])'));
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const field = el.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled])');
    if (touch && field) el.focus(); else if (!document.activeElement?.closest('[role=dialog]') || !el.contains(document.activeElement)) (field || buttons[1] || buttons[0])?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      el.removeEventListener('input', onEdit);
      window.removeEventListener('beforeunload', onLeave);
      STACK.splice(STACK.indexOf(el), 1);
      if (!STACK.length) document.body.style.overflow = '';
      prev?.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;

  const submit = (form: HTMLFormElement) => {
    const now = Date.now();
    if (now - sentAt.current < DOUBLE_SUBMIT_MS || !validateForm(form)) return;
    sentAt.current = now;
    onSubmit?.();
  };
  const body = (
    <>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-5 pt-1">{children}</div>
      {asking ? <LeavePrompt onStay={() => setAsking(false)} onLeave={() => closeRef.current()} /> : footer && (
        <div className="flex flex-wrap gap-2 border-t border-line px-5 pb-[max(env(safe-area-inset-bottom),14px)] pt-3.5 sm:flex-row-reverse sm:pb-3.5 sm:[&>button]:min-w-[104px] sm:[&>button]:flex-none">{footer}</div>
      )}
    </>
  );
  return createPortal(
    <div className={cx('kmk-fade fixed inset-0 z-50 flex items-end justify-center bg-overlay', drawer ? 'sm:items-stretch sm:justify-end' : 'sm:items-center sm:p-6')}
      onMouseDown={(e) => { if (e.target === e.currentTarget) tryClose.current(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className={cx('kmk-sheet flex max-h-[92dvh] w-full min-w-0 flex-col rounded-t-2xl bg-surface-2 shadow-modal outline-none', drawer ? 'kmk-drawer sm:max-h-none sm:max-w-[640px] sm:rounded-none' : 'sm:max-h-[88vh] sm:rounded-2xl', !drawer && (wide ? 'sm:max-w-2xl' : 'sm:max-w-[480px]'))}>
        <div className="flex items-center gap-3 px-5 pb-2.5 pt-4">
          <h2 id={titleId} className="m-0 flex-1 text-[17px] font-bold leading-snug">{title}</h2>
          <button type="button" onClick={() => tryClose.current()} aria-label={tr("إغلاق")} title={tr("إغلاق")} className="-me-2 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-chip hover:text-fg sm:h-9 sm:w-9"><Icon name="x" size={18} /></button>
        </div>
        {onSubmit
          ? <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); submit(e.currentTarget); }}>{body}</form>
          : <div className="flex min-h-0 flex-1 flex-col">{body}</div>}
      </div>
    </div>,
    document.body
  );
}

/** «لم تُحفظ التغييرات»: يحل محل شريط الأزرار، والبقاء هو الخيار الأول */
function LeavePrompt({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => { stay.current?.focus(); }, []);
  return (
    <div role="alertdialog" aria-label={tr("تغييرات غير محفوظة")} className="kmk-in flex flex-wrap items-center gap-2 border-t border-line bg-warn-bg px-5 pb-[max(env(safe-area-inset-bottom),14px)] pt-3.5 sm:pb-3.5">
      <span className="flex min-w-0 flex-[1_1_200px] items-center gap-2 font-medium text-warn"><Icon name="triangleAlert" size={18} className="shrink-0" />{tr("لديك تغييرات لم تُحفظ.")}</span>
      <Button ref={stay} variant="primary" className="flex-1 sm:flex-none" onClick={onStay}>{tr("متابعة التعديل")}</Button>
      <Button variant="danger-outline" className="flex-1 sm:flex-none" onClick={onLeave}>{tr("إغلاق دون حفظ")}</Button>
    </div>
  );
}

// ───────── الإشعارات المؤقتة ─────────
type ToastTone = 'ok' | 'bad' | 'info';
interface ToastOptions { /** زر داخل الرسالة، مثل «تراجع» */ action?: { label: string; onClick: () => void } }
interface Toast extends ToastOptions { id: number; message: string; tone: ToastTone }
type Push = (message: string, tone?: ToastTone, opts?: ToastOptions) => void;
const ToastCtx = createContext<Push>(() => {});
const LIFE: Record<ToastTone, number> = { ok: 4000, info: 5000, bad: 8000 };
const TOAST_ICON = { ok: 'circleCheck', bad: 'alert', info: 'info' } as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const drop = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback<Push>((message, tone = 'ok', opts = {}) => {
    // الرسالة نفسها لا تتراكم، وأقصى ما يظهر ثلاث
    setItems((xs) => [...xs.filter((x) => x.message !== message), { id: Date.now() + Math.random(), message, tone, ...opts }].slice(-3));
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-[84px] z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6">
        {items.map((t) => <ToastCard key={t.id} t={t} onClose={() => drop(t.id)} />)}
      </div>
    </ToastCtx.Provider>
  );
}

function ToastCard({ t, onClose }: { t: Toast; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;
  // المرور أو التركيز يوقف العد حتى يلحق المستخدم زر «تراجع»
  useEffect(() => {
    if (held) return;
    const id = window.setTimeout(() => close.current(), t.action ? 7000 : LIFE[t.tone]);
    return () => window.clearTimeout(id);
  }, [held, t]);
  return (
    <div role={t.tone === 'bad' ? 'alert' : undefined} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
      className="kmk-in pointer-events-auto flex min-h-12 max-w-md items-center gap-2.5 rounded-xl bg-toast py-1.5 ps-4 pe-1.5 text-toast-fg shadow-pop">
      <Icon name={TOAST_ICON[t.tone]} size={18} className={cx('shrink-0', t.tone === 'ok' ? 'text-toast-ok' : t.tone === 'bad' ? 'text-toast-bad' : 'text-toast-action')} strokeWidth={2.1} />
      <span className="min-w-0 flex-1 py-1.5 leading-snug">{t.message}</span>
      {t.action && <button type="button" onClick={() => { t.action!.onClick(); onClose(); }} className="h-9 cursor-pointer rounded-lg px-3 font-semibold text-toast-action hover:underline">{t.action.label}</button>}
      <button type="button" onClick={onClose} aria-label={tr("إغلاق الرسالة")} className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg opacity-60 hover:opacity-100"><Icon name="x" size={16} /></button>
    </div>
  );
}

/** رسالة قصيرة أسفل الشاشة: toast('تم الحفظ')، أو مع زر: toast('أُنجزت', 'ok', { action: { label, onClick } }) */
export const useToast = () => useContext(ToastCtx);
