import { ICON_PATHS } from './icons';

/** أيقونات Lucide موحدة (24×24، خطية). المسارات في icons.ts */
export type IconName = keyof typeof ICON_PATHS;

/** مرسومة للعربية (السهم إلى اليسار = للأمام) وتنعكس في الإنجليزية */
const FLIP_LTR = new Set<IconName>(['chevron', 'panel']);
/** مرسومة للإنجليزية وتنعكس في العربية */
const FLIP_RTL = new Set<IconName>(['login', 'logout', 'logoutArrow', 'send', 'undo', 'enter', 'chart', 'trendUp', 'finance']);

export function Icon({ name, size = 20, className, strokeWidth = 1.75, filled }: { name: IconName; size?: number; className?: string; strokeWidth?: number; filled?: boolean }) {
  const flip = FLIP_LTR.has(name) ? 'dir-flip' : FLIP_RTL.has(name) ? 'rtl-flip' : '';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={[flip, className].filter(Boolean).join(' ') || undefined}>
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
