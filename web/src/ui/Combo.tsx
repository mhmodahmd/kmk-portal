import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { tr } from '../lib/i18n';
import { Icon } from './Icon';
import { Popover } from './Popover';
import { cx } from './cx';

export interface Option { value: string; label: string; disabled?: boolean }

/** من هذا العدد فأكثر تظهر خانة بحث داخل القائمة */
export const SEARCH_FROM = 9;

/** بحث متسامح مع الهمزات والتاء المربوطة والتشكيل */
export const fold = (s: string) => s.toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

/** قائمة اختيار بمعايير listbox: كتابة للبحث، أسهم، Enter، وEscape */
export function OptionList({ anchor, open, onClose, options, value, onPick, label, width }: {
  anchor: RefObject<HTMLElement | null>; open: boolean; onClose: (refocus?: boolean) => void; options: Option[]; value: string; onPick: (v: string) => void; label: string; width?: number;
}) {
  const id = useId();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const focusEl = useRef<HTMLInputElement>(null);
  const searchable = options.length >= SEARCH_FROM;
  const shown = useMemo(() => {
    const words = fold(q.trim()).split(/\s+/).filter(Boolean);
    return words.length ? options.filter((o) => { const l = fold(o.label); return words.every((w) => l.includes(w)); }) : options;
  }, [options, q]);
  useEffect(() => {
    if (!open) return;
    setQ('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    // التركيز بعد أن تأخذ اللوحة مكانها، وإلا مرّر المتصفح الصفحة إليها
    const t = requestAnimationFrame(() => focusEl.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => { if (open) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active, open]);
  const pick = (o?: Option) => { if (!o || o.disabled) return; onClose(true); if (o.value !== value) onPick(o.value); };
  const onKey = (e: React.KeyboardEvent) => {
    const step = (n: number) => { e.preventDefault(); if (shown.length) setActive((i) => (i + n + shown.length) % shown.length); };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Home' && !q) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && !q) { e.preventDefault(); setActive(shown.length - 1); }
    else if (e.key === 'Enter' || (e.key === ' ' && !searchable)) { e.preventDefault(); pick(shown[active]); }
    else if (e.key === 'Tab') onClose(true);
  };
  return (
    <Popover anchor={anchor} open={open} onClose={onClose} matchWidth width={width}>
      {/* الحقل يستقبل لوحة المفاتيح دائماً، ويظهر حين تطول القائمة */}
      <div data-ignore-dirty className={cx('flex items-center gap-2 border-b border-line px-3', !searchable && 'sr-only')}>
        <Icon name="search" size={16} className="shrink-0 text-muted" />
        <input ref={focusEl} value={q} readOnly={!searchable} inputMode={searchable ? 'search' : 'none'} onChange={(e) => { setQ(e.target.value); setActive(0); }} onKeyDown={onKey}
          role="combobox" aria-expanded="true" aria-controls={id} aria-activedescendant={shown[active] ? `${id}-${active}` : undefined} aria-autocomplete="list" aria-label={tr("بحث في {0}", label)}
          placeholder={tr("بحث")} className="h-11 w-full min-w-0 bg-transparent text-[14px] outline-none sm:h-10" />
      </div>
      <ul ref={list} id={id} role="listbox" aria-label={label} className="m-0 max-h-[300px] list-none overflow-y-auto p-1.5">
        {shown.map((o, i) => (
          <li key={o.value} id={`${id}-${i}`} data-i={i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
            onMouseMove={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)}
            className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[14px] leading-snug sm:min-h-9', i === active && 'bg-chip', o.value === value && 'font-semibold', o.disabled && 'cursor-default opacity-45')}>
            <span className="min-w-0 flex-1 break-words">{o.label}</span>
            {o.value === value && <Icon name="check" size={16} strokeWidth={2.2} className="shrink-0 text-accent-fg" />}
          </li>
        ))}
        {!shown.length && <li role="presentation" className="px-2.5 py-4 text-center text-[13px] text-muted">{tr("لا نتائج لـ «{0}»", q.trim())}</li>}
      </ul>
    </Popover>
  );
}

/**
 * فلتر مدمج في سطر واحد: «الحالة: الكل ⌄». يبرز حين يكون مفعّلاً، والقيمة الفارغة تعني بلا تصفية.
 * يحل محل القوائم ذات التسمية العلوية في أشرطة التصفية فقط؛ حقول النماذج تبقى Select.
 */
export function FilterSelect({ label, value, onChange, options, idle = '' }: { label: string; value: string; onChange: (v: string) => void; options: Option[]; /** قيمة «بلا تصفية» */ idle?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const cur = options.find((o) => o.value === value);
  const on = value !== idle;
  return (
    <>
      <button ref={ref} type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); } }}
        className={cx('inline-flex h-11 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] transition-colors sm:h-[38px]',
          on ? 'border-accent/60 bg-accent-soft text-accent-fg' : 'border-line bg-surface text-fg hover:border-line-strong')}>
        <span className={cx('shrink-0', !on && 'text-muted')}>{label}{on ? ':' : ''}</span>
        {on && <span className="max-w-[160px] truncate font-semibold">{cur?.label || value}</span>}
        <Icon name="chevronDown" size={15} className={cx('shrink-0', !on && 'text-muted')} />
      </button>
      <OptionList anchor={ref} open={open} onClose={(f) => { setOpen(false); if (f) ref.current?.focus(); }} options={options} value={value} onPick={onChange} label={label} width={220} />
    </>
  );
}
