import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { cx } from './cx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline';
type Size = 'md' | 'lg' | 'sm';

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover font-semibold border border-transparent',
  secondary: 'bg-surface text-fg border border-line-strong/80 hover:border-line-strong hover:bg-chip/60 font-medium',
  ghost: 'bg-transparent text-accent-fg hover:bg-chip font-medium border border-transparent',
  danger: 'bg-bad-solid text-white hover:opacity-90 font-semibold border border-transparent',
  'danger-outline': 'bg-surface text-bad border border-line-strong/80 hover:border-bad hover:bg-bad-bg font-semibold'
};
// الصغير 32px على الحاسوب، وعلى الجوال لا يقل هدف اللمس عن 44px
const sizes: Record<Size, string> = {
  sm: 'min-h-11 sm:min-h-0 sm:h-8 px-3 text-[13px] gap-1.5 rounded-md',
  md: 'h-11 sm:h-[38px] px-4 gap-2 rounded-lg',
  lg: 'h-12 px-5 text-[16px] gap-2 rounded-lg'
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  loading?: boolean;
  children?: ReactNode;
}

/** مؤشر انتظار صغير داخل الأزرار */
export function Spinner({ size = 16 }: { size?: number }) {
  return <span aria-hidden="true" style={{ width: size, height: size }} className="inline-block shrink-0 animate-spin rounded-full border-2 border-current border-e-transparent" />;
}

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = 'secondary', size = 'md', icon, loading, className, children, disabled, type = 'button', ...rest }, ref
) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx('inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-default',
        variants[variant], sizes[size], size === 'sm' && !children && 'min-w-11 sm:min-w-0', className)} {...rest}>
      {loading ? <Spinner size={size === 'sm' ? 14 : 16} /> : icon ? <Icon name={icon} size={size === 'sm' ? 16 : 18} /> : null}
      {children}
    </button>
  );
});

/** زر أيقونة في الرأس أو الشريط (36px، و44px على الجوال) */
export const IconButton = forwardRef<HTMLButtonElement, Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { icon: IconName; label: string; badge?: boolean; filled?: boolean }>(function IconButton(
  { icon, label, className, badge, filled, ...rest }, ref
) {
  return (
    <button ref={ref} type="button" aria-label={label} title={label} {...rest}
      className={cx('relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-chip hover:text-fg cursor-pointer sm:h-9 sm:w-9', className)}>
      <Icon name={icon} filled={filled} />
      {badge && <span className="absolute top-2 end-2 h-2 w-2 rounded-full bg-brand ring-2 ring-surface" />}
    </button>
  );
});

/** زر أيقونة داخل صف (تعديل، حذف، ترتيب): 32px على الحاسوب و44px على الجوال */
export function IconAction({ icon, label, onClick, disabled, danger, className, rotate }: { icon: IconName; label: string; onClick?: () => void; disabled?: boolean; danger?: boolean; className?: string; rotate?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={cx('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-default sm:h-8 sm:w-8',
        danger ? 'hover:bg-bad-bg hover:text-bad' : 'hover:bg-chip hover:text-fg', className)}>
      <Icon name={icon} size={17} className={rotate ? 'rotate-180' : undefined} />
    </button>
  );
}
