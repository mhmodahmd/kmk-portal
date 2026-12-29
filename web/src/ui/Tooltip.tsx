import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * تلميح نصي قصير بجانب العنصر (القائمة الجانبية المطوية). الاسم المتاح للقارئ يبقى على العنصر نفسه (aria-label).
 * يظهر بالمرور أو التركيز، ويختفي بـ Escape.
 */
export function SideTooltip({ label, disabled, children }: { label: string; disabled?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; side: 'left' | 'right'; at: number } | null>(null);
  const timer = useRef(0);
  const show = (now?: boolean) => {
    if (disabled) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const rtl = document.documentElement.dir === 'rtl';
      setPos({ top: r.top + r.height / 2, side: rtl ? 'right' : 'left', at: rtl ? document.documentElement.clientWidth - r.left + 8 : r.right + 8 });
    }, now ? 0 : 120);
  };
  const hide = () => { window.clearTimeout(timer.current); setPos(null); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => { if (disabled) hide(); }, [disabled]);
  return (
    <div ref={ref} onMouseEnter={() => show()} onMouseLeave={hide} onFocus={() => show(true)} onBlur={hide} onClick={hide} onKeyDown={(e) => { if (e.key === 'Escape') hide(); }}>
      {children}
      {pos && createPortal(
        <div role="tooltip" aria-hidden="true" style={{ position: 'fixed', top: pos.top, [pos.side]: pos.at, transform: 'translateY(-50%)' }}
          className="pointer-events-none z-[65] whitespace-nowrap rounded-md bg-toast px-2.5 py-1.5 text-[13px] font-medium text-toast-fg shadow-pop">{label}</div>,
        document.body
      )}
    </div>
  );
}
