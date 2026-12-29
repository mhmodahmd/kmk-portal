import { tr } from '../lib/i18n';
import { NavLink, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { cx } from './cx';
import { monthLabel, shiftMonth } from '../lib/format';
import { Button } from './Button';
import { Dialog } from './Overlay';

export { DataTable, Pager, rowClick, TableSkeleton, useTable, type Column, type Sort } from './Table';
export { FilterBar, type Filter } from './Filters';
export { FilterSelect } from './Combo';

/** تبويبات تنقّل داخل وحدة (روابط). تنزلق أفقياً على الجوال، والتبويب المفتوح يبقى ظاهراً. */
export function TabNav({ items, label }: { items: { to: string; label: string; badge?: number; end?: boolean }[]; label: string }) {
  const box = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    const nav = box.current, on = nav?.querySelector<HTMLElement>('[aria-current=page]');
    if (!nav || !on || nav.scrollWidth <= nav.clientWidth) return;
    const n = nav.getBoundingClientRect(), o = on.getBoundingClientRect();
    if (o.left < n.left || o.right > n.right) nav.scrollBy({ left: o.left + o.width / 2 - (n.left + n.width / 2) });
  }, [pathname, items.length]);
  return (
    <nav ref={box} aria-label={label} className="no-print -mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
      <div className="flex min-w-max gap-0.5 border-b border-line">
        {items.map((it) => (
          <NavLink key={it.to} to={it.to} end={it.end}
            className={({ isActive }) => cx('relative inline-flex h-11 items-center gap-1.5 px-3 text-[14px] no-underline whitespace-nowrap transition-colors sm:h-10',
              isActive ? 'font-semibold text-fg after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand' : 'font-medium text-muted hover:text-fg')}>
            {it.label}
            {!!it.badge && <span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-soft px-1.5 text-[12px] font-semibold text-accent-fg">{it.badge}</span>}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

/** تنقّل الأسهم داخل مجموعة اختيار واحد (معيار radiogroup): السهم ينقل الاختيار، وTab يخرج من المجموعة */
function onRadioKeys(e: KeyboardEvent<HTMLElement>) {
  const fwd = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight', back = fwd === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
  const step = e.key === fwd || e.key === 'ArrowDown' ? 1 : e.key === back || e.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  const xs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]'));
  const i = xs.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  const n = xs[(i + step + xs.length) % xs.length];
  n.focus(); n.click();
}
/** يصل إلى الحوار المحيط ليعرف أن في النموذج تعديلاً */
const touched = (el: HTMLElement) => el.dispatchEvent(new Event('input', { bubbles: true }));

/** اختيار واحد من مجموعة صغيرة (مثل التصفية بالحالة): شريط واحد، والمختار سطح مرفوع */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string }) {
  const none = !options.some((o) => o.value === value);
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onRadioKeys} className="inline-flex max-w-full flex-wrap gap-0.5 self-start rounded-[10px] bg-chip p-[3px]">
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} tabIndex={value === o.value || (none && i === 0) ? 0 : -1} onClick={(e) => { onChange(o.value); touched(e.currentTarget); }}
          className={cx('inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] px-3 text-[13px] transition-colors sm:h-8',
            value === o.value ? 'bg-surface font-semibold text-fg shadow-raise dark:bg-line-strong' : 'font-medium text-muted hover:text-fg')}>
          {o.label}
          {o.count !== undefined && <span className={cx('num text-[12px]', value === o.value ? 'font-semibold text-accent-fg' : 'text-muted')}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** تنقّل بين الأشهر: ‹ نوفمبر 2026 › */
export function MonthPicker({ value, onChange, max }: { value: string; onChange: (m: string) => void; max?: string }) {
  const next = shiftMonth(value, 1);
  const canNext = !max || next <= max;
  const btn = 'inline-flex h-full w-11 cursor-pointer items-center justify-center text-muted hover:bg-chip hover:text-fg disabled:cursor-default disabled:opacity-35 sm:w-9';
  return (
    <div className="inline-flex h-11 items-stretch overflow-hidden rounded-lg border border-line bg-surface sm:h-[38px]">
      <button type="button" className={btn} aria-label={tr("الشهر السابق")} onClick={() => onChange(shiftMonth(value, -1))}><Icon name="chevron" size={17} className="rotate-180" /></button>
      <label className="relative inline-flex min-w-[132px] items-center justify-center border-x border-line px-3 font-semibold focus-within:bg-chip hover:bg-chip">
        {monthLabel(value)}
        <input type="month" value={value} max={max} onChange={(e) => e.target.value && onChange(e.target.value)}
          aria-label={tr("اختر الشهر")} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      <button type="button" className={btn} aria-label={tr("الشهر التالي")} disabled={!canNext} onClick={() => onChange(next)}><Icon name="chevron" size={17} /></button>
    </div>
  );
}

/** تبديل طريقة العرض (قائمة/لوحة، بطاقات/سطور): أزرار بأيقونة ونص، 44px على الجوال */
export function ViewToggle<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; icon: IconName; label: string }[] }) {
  return (
    <div role="radiogroup" aria-label={tr("طريقة العرض")} onKeyDown={onRadioKeys} className="inline-flex shrink-0 gap-0.5 rounded-[10px] bg-chip p-[3px]">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} tabIndex={value === o.value ? 0 : -1} onClick={() => onChange(o.value)}
          className={cx('inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[13px] font-medium transition-colors sm:h-8',
            value === o.value ? 'bg-surface text-fg shadow-raise dark:bg-line-strong' : 'text-muted hover:text-fg')}>
          <Icon name={o.icon} size={16} />{o.label}
        </button>
      ))}
    </div>
  );
}

/** طريقة عرض محفوظة في هذا المتصفح (تفضيل شخصي، لا يضر فقدانه) */
export function useStoredView<T extends string>(key: string, allowed: readonly T[], fallback: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { const s = localStorage.getItem(key) as T | null; return s && allowed.includes(s) ? s : fallback; } catch { return fallback; } });
  const set = (n: T) => { setV(n); try { localStorage.setItem(key, n); } catch { /* المتصفح يمنع التخزين */ } };
  return [v, set];
}

/** خانة بحث في قائمة. مفتاح «/» ينقل إليها من أي مكان في الصفحة، وEscape يمسحها */
export function SearchBox({ value, onChange, placeholder, id }: { value: string; onChange: (v: string) => void; placeholder: string; id: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || document.querySelector('[role=dialog]')) return;
      // أول خانة في الصفحة فقط
      if (document.querySelector('main [data-search] input') !== ref.current) return;
      e.preventDefault(); ref.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div data-search data-ignore-dirty className="flex h-11 min-w-0 max-w-full flex-[1_1_220px] items-center gap-2 rounded-lg border border-line bg-surface ps-3 pe-1 text-muted transition-[border-color,box-shadow] focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/20 hover:border-line-strong sm:h-[38px]">
      <label htmlFor={id} className="sr-only">{placeholder}</label>
      <Icon name="search" size={17} className="shrink-0" />
      <input ref={ref} id={id} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); } }}
        className="h-full w-0 min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-muted/80 [&::-webkit-search-cancel-button]:hidden" />
      {value && <button type="button" onClick={() => { onChange(''); ref.current?.focus(); }} aria-label={tr("مسح البحث")} className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-chip hover:text-fg sm:h-7 sm:w-7"><Icon name="x" size={15} /></button>}
    </div>
  );
}

/** سطر "مفتاح: قيمة" داخل بطاقة */
export function Facts({ items, cols = 2 }: { items: { k: string; v: ReactNode }[]; cols?: 2 | 3 }) {
  return (
    <dl className={cx('m-0 grid gap-x-4 gap-y-3', cols === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2')}>
      {items.map((f) => (
        <div key={f.k} className="min-w-0">
          <dt className="text-[12px] text-muted">{f.k}</dt>
          <dd className="m-0 font-medium [overflow-wrap:anywhere]">{f.v || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface PickOption { value: string; label: string; sub?: string }

/**
 * اختيار من متعدد: زر يعرض المختار («كل الباقات»، أو الاسم، أو «3 باقات») ويفتح نافذة بمربعات اختيار.
 * القائمة الفارغة تعني «الكل» (بلا تصفية). التطبيق بزر «عرض» حتى لا يُعاد الحساب مع كل نقرة.
 */
export function MultiPick({ label, value, onChange, options, allLabel, countLabel, icon = 'filter' }: {
  label: string; value: string[]; onChange: (v: string[]) => void; options: PickOption[];
  /** «كل الباقات» */ allLabel: string; /** «{0} باقات» */ countLabel: string; icon?: IconName;
}) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const picked = options.filter((o) => value.includes(o.value));
  const summary = !picked.length ? allLabel : picked.length === 1 ? picked[0].label : tr(countLabel, picked.length);
  const start = () => { setSel(new Set(picked.map((o) => o.value))); setOpen(true); };
  const toggle = (v: string) => { const n = new Set(sel); if (n.has(v)) n.delete(v); else n.add(v); setSel(n); };
  const every = options.length > 0 && options.every((o) => sel.has(o.value));
  return (
    <>
      <button type="button" onClick={start} aria-haspopup="dialog" disabled={!options.length}
        title={picked.length > 1 ? picked.map((o) => o.label).join('، ') : undefined}
        className={cx('inline-flex h-11 min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-lg border bg-surface px-3 text-[13px] text-fg hover:border-line-strong disabled:cursor-default disabled:opacity-50 sm:h-[38px]',
          picked.length ? 'border-accent/60 bg-accent-soft' : 'border-line')}>
        <Icon name={icon} size={16} className="shrink-0 text-muted" />
        <span className="shrink-0 text-muted">{label}</span>
        <b className="truncate font-semibold">{summary}</b>
        <Icon name="chevronDown" size={14} className="shrink-0 text-muted" />
      </button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title={label}
          footer={<>
            <Button variant="primary" className="flex-1" onClick={() => { onChange(options.filter((o) => sel.has(o.value)).map((o) => o.value)); setOpen(false); }}>
              {sel.size && !every ? tr("عرض المختار ({0})", sel.size) : tr("عرض {0}", allLabel)}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>{tr("تراجع")}</Button>
          </>}>
          <div className="flex flex-col gap-1">
            <div className="mb-1 flex items-center justify-between gap-2 text-[13px]">
              <span className="text-muted">{sel.size ? tr("المختار: {0}", sel.size) : allLabel}</span>
              <span className="flex gap-3">
                <button type="button" className="min-h-9 cursor-pointer border-0 bg-transparent p-0 font-semibold text-accent-fg" onClick={() => setSel(new Set(options.map((o) => o.value)))}>{tr("تحديد الكل")}</button>
                <button type="button" className="min-h-9 cursor-pointer border-0 bg-transparent p-0 font-semibold text-accent-fg disabled:opacity-40" disabled={!sel.size} onClick={() => setSel(new Set())}>{tr("مسح")}</button>
              </span>
            </div>
            {options.map((o) => (
              <label key={o.value} className={cx('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5', sel.has(o.value) ? 'bg-accent-soft' : 'hover:bg-chip')}>
                <input type="checkbox" className="h-[18px] w-[18px] shrink-0 accent-[var(--c-accent)]" checked={sel.has(o.value)} onChange={() => toggle(o.value)} />
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">{o.label}</span>
                  {o.sub && <span className="text-[12px] text-muted">{o.sub}</span>}
                </span>
              </label>
            ))}
          </div>
        </Dialog>
      )}
    </>
  );
}
