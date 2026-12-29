import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './cx';

const GAP = 6, EDGE = 8;

/** يوضع داخل الحوار المفتوح إن كان المرساة فيه، فلا يخرج من حلقة التركيز */
const hostOf = (el: HTMLElement | null) => (el?.closest<HTMLElement>('[role=dialog]') || document.body);

/**
 * لوحة طافية مثبتة على زر: قوائم الإجراءات، قوائم الاختيار، والتلميحات الغنية.
 * تُفتح أسفل المرساة وتنقلب أعلاها إن ضاق المكان، وتُغلق بالنقر خارجها أو Escape مع إعادة التركيز.
 */
export function Popover({ anchor, open, onClose, children, align = 'start', matchWidth, width, className, role, label, id }: {
  anchor: RefObject<HTMLElement | null>; open: boolean; onClose: (refocus?: boolean) => void; children: ReactNode;
  align?: 'start' | 'end'; matchWidth?: boolean; width?: number; className?: string; role?: string; label?: string; id?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden', top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current, b = box.current;
      if (!a || !b) return;
      const r = a.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) { close.current(false); return; }
      const w = Math.min(matchWidth ? Math.max(r.width, width || 0) : width || b.offsetWidth, vw - EDGE * 2);
      const rtl = getComputedStyle(a).direction === 'rtl';
      const toRight = align === 'start' ? rtl : !rtl; // حافة اللوحة اليمنى مع يمين المرساة
      const left = Math.max(EDGE, Math.min(toRight ? r.right - w : r.left, vw - w - EDGE));
      const below = vh - r.bottom - GAP - EDGE, above = r.top - GAP - EDGE;
      const h = b.scrollHeight, up = below < Math.min(h, 240) && above > below;
      setPos({ left, width: matchWidth || width ? w : undefined, maxHeight: Math.max(120, up ? above : below), ...(up ? { bottom: vh - r.top + GAP } : { top: r.bottom + GAP }) });
    };
    place();
    const ro = new ResizeObserver(place);
    if (box.current) ro.observe(box.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { ro.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, anchor, align, matchWidth, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !anchor.current?.contains(t)) close.current(false);
    };
    // في طور الالتقاط: Escape يغلق اللوحة وحدها ولا يصل إلى الحوار الذي تحتها
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close.current(true); } };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  }, [open, anchor]);

  if (!open) return null;
  return createPortal(
    <div ref={box} role={role} aria-label={label} id={id} style={{ position: 'fixed', ...pos }}
      // اللوحة قد تكون داخل صف قابل للنقر: لا يصل النقر إليه
      onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key !== 'Tab') e.stopPropagation(); }}
      className={cx('kmk-fade z-[55] flex flex-col overflow-hidden rounded-xl border border-line bg-surface-2 text-fg shadow-pop', className)}>
      {children}
    </div>,
    hostOf(anchor.current)
  );
}
