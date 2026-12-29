import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from './Icon';
import { IconAction } from './Button';
import { Popover } from './Popover';
import { cx } from './cx';

export interface MenuItem {
  key?: string; label: string; icon?: IconName; hint?: string; onClick?: () => void; to?: string;
  danger?: boolean; disabled?: boolean; checked?: boolean;
  /** خط فاصل قبل العنصر */ divider?: boolean;
}
type MaybeItem = MenuItem | false | null | undefined;

/**
 * قائمة إجراءات منسدلة. الإجراءات المتكررة تبقى أزراراً ظاهرة، والثانوية هنا.
 * الأسهم وHome/End للتنقل، والحرف الأول للقفز، وEscape للإغلاق.
 * بلا `trigger` يظهر زر «⋯».
 */
export function Menu({ label, items, trigger, align = 'end', header, width = 220 }: {
  label: string; items: MaybeItem[]; align?: 'start' | 'end'; header?: ReactNode; width?: number;
  trigger?: (p: { ref: (el: HTMLButtonElement | null) => void; onClick: () => void; 'aria-haspopup': 'menu'; 'aria-expanded': boolean; 'aria-controls'?: string }) => ReactNode;
}) {
  const list = items.filter((x): x is MenuItem => !!x);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const els = () => Array.from(box.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not([aria-disabled=true])') || []);
  useEffect(() => { if (open) els()[0]?.focus({ preventScroll: true }); }, [open]);
  const close = (refocus?: boolean) => { setOpen(false); if (refocus) anchor.current?.focus(); };
  if (!list.length) return null;
  const onKey = (e: React.KeyboardEvent) => {
    const xs = els(), i = xs.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => { e.preventDefault(); xs[(n + xs.length) % xs.length]?.focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(xs.length - 1);
    else if (e.key === 'Tab') close(true);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && e.key !== ' ') {
      const n = [...xs.slice(i + 1), ...xs.slice(0, i + 1)].find((x) => (x.textContent || '').trim().toLowerCase().startsWith(e.key.toLowerCase()));
      n?.focus();
    }
  };
  const cls = (it: MenuItem) => cx('flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-[14px] no-underline outline-none sm:min-h-9',
    it.disabled ? 'cursor-default opacity-45' : 'cursor-pointer focus:bg-chip hover:bg-chip', it.danger ? 'text-bad' : 'text-fg');
  const inner = (it: MenuItem) => (
    <>
      {it.icon && <Icon name={it.icon} size={17} className={it.danger ? undefined : 'text-muted'} />}
      <span className="min-w-0 flex-1 truncate">{it.label}</span>
      {it.hint && <span className="text-[12px] text-muted">{it.hint}</span>}
      {it.checked && <Icon name="check" size={16} className="text-accent-fg" strokeWidth={2.2} />}
    </>
  );
  const props = { ref: (el: HTMLButtonElement | null) => { anchor.current = el; }, onClick: () => setOpen(!open), 'aria-haspopup': 'menu' as const, 'aria-expanded': open, 'aria-controls': open ? id : undefined };
  return (
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      {trigger ? trigger(props) : (
        <button type="button" aria-label={label} title={label} {...props}
          className={cx('inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-chip hover:text-fg sm:h-8 sm:w-8', open && 'bg-chip text-fg')}>
          <Icon name="more" size={18} />
        </button>
      )}
      <Popover anchor={anchor} open={open} onClose={close} align={align} width={width} role="menu" label={label} id={id}>
        {header && <div className="border-b border-line px-3.5 py-3">{header}</div>}
        <div ref={box} onKeyDown={onKey} className="overflow-y-auto p-1.5">
          {list.map((it, i) => (
            <div key={it.key || it.label} role="none" className={it.divider && i > 0 ? 'mt-1.5 border-t border-line pt-1.5' : undefined}>
              {it.to && !it.disabled
                ? <Link role="menuitem" tabIndex={-1} to={it.to} className={cls(it)} onClick={() => { close(); it.onClick?.(); }}>{inner(it)}</Link>
                : <button type="button" role={it.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={it.checked} aria-disabled={it.disabled || undefined} tabIndex={-1} className={cls(it)}
                    onClick={() => { if (it.disabled) return; close(true); it.onClick?.(); }}>{inner(it)}</button>}
            </div>
          ))}
        </div>
      </Popover>
    </span>
  );
}

/**
 * إجراءات صف في جدول: المتكررة أزرار أيقونة ظاهرة على الحاسوب، والبقية في القائمة.
 */
export function RowActions({ label, main = [], more = [] }: { label: string; main?: (MaybeItem & { icon?: IconName })[]; more?: MaybeItem[] }) {
  const shown = main.filter((x): x is MenuItem & { icon: IconName } => !!x && !!x.icon);
  return (
    <span data-row-actions className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
      {shown.map((a) => <IconAction key={a.key || a.label} icon={a.icon} label={a.label} onClick={a.onClick} disabled={a.disabled} danger={a.danger} />)}
      <Menu label={label} items={more} />
    </span>
  );
}
