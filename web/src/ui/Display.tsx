import { tr } from '../lib/i18n';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';
import { Icon, type IconName } from './Icon';
import { Button } from './Button';
import { initial } from '../lib/format';

export function Card({ children, className, padded = true, as: Tag = 'section' }: { children: ReactNode; className?: string; padded?: boolean; as?: 'section' | 'div' | 'aside' }) {
  // القوائم والجداول بلا حشوة: overflow-clip يقص الزوايا دون أن يمنع ثبات رأس الجدول
  return <Tag className={cx('bg-surface border border-line rounded-xl', padded ? 'p-4 sm:p-5' : 'overflow-clip', className)}>{children}</Tag>;
}

export function CardHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 sm:px-5 [&>a]:-mx-2 [&>a]:-my-2.5 [&>a]:inline-flex [&>a]:px-2 [&>a]:min-h-11 [&>a]:items-center">
      <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
      {action}
    </div>
  );
}

/** ترويسة الصفحة. اسم الوحدة ومكانها في مسار الشريط العلوي، فلا يُكرران هنا. العنوان يُكتب أيضاً في تبويب المتصفح */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  useEffect(() => { document.title = title + ' · KMK One'; return () => { document.title = 'KMK One'; }; }, [title]);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className={cx('flex min-w-0 flex-1 flex-col', subtitle ? 'basis-[260px]' : 'basis-[150px]')}>
        <h1 className="m-0 text-[20px] font-bold leading-snug sm:text-[22px]">{title}</h1>
        {subtitle && <span className="text-[13px] leading-relaxed text-muted">{subtitle}</span>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';
const tones: Record<Tone, string> = {
  ok: 'bg-ok-bg text-ok', warn: 'bg-warn-bg text-warn', bad: 'bg-bad-bg text-bad', info: 'bg-accent-soft text-accent-fg', neutral: 'bg-chip text-muted'
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[12px] font-semibold leading-[1.6] whitespace-nowrap', tones[tone])}>{children}</span>;
}

export function Avatar({ name, size = 36, dark }: { name: string; size?: number; dark?: boolean }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.4 }}
      className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold', dark ? 'bg-side-avatar text-white' : 'bg-chip text-fg')}>
      {initial(name)}
    </span>
  );
}

export function StatTile({ label, value, foot, icon }: { label: string; value: ReactNode; foot?: ReactNode; icon?: IconName }) {
  return (
    <Card className="flex flex-col gap-1">
      <span className="flex items-start justify-between gap-2 text-[13px] font-medium text-muted">{label}{icon && <Icon name={icon} size={17} className="mt-0.5 shrink-0" />}</span>
      <span className="num text-[21px] font-bold leading-tight sm:text-[26px]">{value}</span>
      {foot && <span className="mt-auto text-[12px] text-muted">{foot}</span>}
    </Card>
  );
}

/**
 * صف في قائمة مكدّسة (الطلبات، المهام، السندات): عنصر بادئ اختياري، عنوان وسطر ثانٍ، شارة، وأزرار.
 * القاعدة: جدول (DataTable) للبيانات الرقمية القابلة للمقارنة، وصفوف (ListRow) للطلبات والعناصر.
 */
export function ListRow({ leading, title, sub, note, badge, actions, to, onClick, className, titleClassName }: {
  leading?: ReactNode; title: ReactNode; sub?: ReactNode; note?: ReactNode; badge?: ReactNode; actions?: ReactNode; to?: string; onClick?: () => void; className?: string; titleClassName?: string;
}) {
  const text = (
    <>
      <span className={cx('font-semibold', titleClassName)}>{title}</span>
      {sub && <span className="text-[13px] text-muted">{sub}</span>}
      {note && <span className="text-[13px]">{note}</span>}
    </>
  );
  const body = 'flex min-w-0 flex-[1_1_170px] flex-col gap-0.5'; // ما بجانب النص ينزل تحته بدل أن يضغطه
  return (
    <div className={cx('flex flex-wrap items-center gap-3 border-t border-line px-4 py-3 transition-colors first:border-t-0 sm:px-5', (to || onClick) && 'hover:bg-chip/50', className)}>
      {leading}
      {to ? <Link to={to} className={cx(body, 'text-fg no-underline')}>{text}</Link>
        : onClick ? <button type="button" onClick={onClick} className={cx(body, 'text-start cursor-pointer')}>{text}</button>
        : <span className={body}>{text}</span>}
      {badge}
      {actions && <span className="flex flex-wrap items-center gap-2">{actions}</span>}
    </div>
  );
}

/** منطقة الحذف النهائي: أسفل صفحة التفاصيل بعيداً عن أزرار الإجراء الأساسية */
export function DangerZone({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="no-print flex justify-end border-t border-line pt-3">
      <Button size="sm" variant="danger-outline" icon="trash" onClick={onClick}>{label}</Button>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('kmk-skeleton', className)} aria-hidden="true" />;
}

/** نقش البكسل المستوحى من السهم في الشعار */
export function PixelChevron({ cell = 12, gap = 3, cols = 5, rows = 5, on = 'var(--c-fg)', off = 'var(--c-chip)', accent = 'var(--c-brand)' }: { cell?: number; gap?: number; cols?: number; rows?: number; on?: string; off?: string; accent?: string }) {
  const cells = [];
  const mid = Math.floor(rows / 2);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tip = r <= mid ? r : rows - 1 - r;
      const lit = c === tip || c === tip + 1;
      const red = c === cols - 1 && r === mid;
      cells.push(<span key={r + '-' + c} style={{ width: cell, height: cell, borderRadius: Math.max(2, cell / 5), background: lit ? on : red ? accent : off }} />);
    }
  }
  return <div aria-hidden="true" className="ltr" style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gap }}>{cells}</div>;
}

/** حالة فارغة: ماذا يعني الفراغ، وما الخطوة التالية (action) */
export function EmptyState({ title, body, action, icon }: { title: string; body?: string; action?: ReactNode; icon?: IconName }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-10 text-center">
      {icon ? <span className="mb-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full bg-chip text-muted"><Icon name={icon} size={22} /></span>
        : <span className="mb-2"><PixelChevron cell={8} gap={2} /></span>}
      <span className="text-[15px] font-semibold">{title}</span>
      {body && <span className="max-w-md text-[13px] leading-relaxed text-muted">{body}</span>}
      {action && <span className="mt-2.5">{action}</span>}
    </div>
  );
}

/**
 * انتظار تحميل قسم أو صفحة: هيكل سطور يظهر بعد لحظة، فلا تومض القراءة السريعة.
 * مع `label` (بدء التشغيل، تجهيز ملف) تظهر علامة KMK النصية والرسالة.
 */
export function Loader({ label, rows = 6 }: { label?: string; rows?: number }) {
  if (label) return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-muted">
      <span className="kmk-blink text-[22px] font-bold text-brand ltr" aria-hidden="true">&gt;_</span>
      <span>{label}</span>
    </div>
  );
  return (
    <div role="status" className="kmk-late flex flex-col gap-4 p-5">
      <span className="sr-only">{tr("جارٍ التحميل")}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className="flex items-center gap-4" style={{ opacity: 1 - i * 0.12 }}>
          <span className="kmk-skeleton h-8 w-8 shrink-0 !rounded-lg" />
          <span className="flex flex-1 flex-col gap-2"><span className="kmk-skeleton h-3.5" style={{ width: `${62 - (i % 3) * 12}%` }} /><span className="kmk-skeleton h-2.5" style={{ width: `${34 + (i % 2) * 10}%` }} /></span>
          <span className="kmk-skeleton hidden h-3.5 w-20 sm:block" />
        </div>
      ))}
    </div>
  );
}

/** هيكل صفحة كاملة أثناء تحميل ملفها */
export function PageSkeleton() {
  return (
    <div role="status" className="kmk-late flex flex-col gap-5">
      <span className="sr-only">{tr("جارٍ التحميل")}</span>
      <div aria-hidden="true" className="kmk-skeleton h-7 w-48" />
      <div aria-hidden="true" className="kmk-skeleton h-9 w-full max-w-xl" />
      <div aria-hidden="true" className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="kmk-skeleton h-[104px] !rounded-xl" />)}</div>
      <div aria-hidden="true" className="kmk-skeleton h-64 !rounded-xl" />
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="m-0 flex flex-wrap items-center gap-3 rounded-xl border border-bad/25 bg-bad-bg px-4 py-3 text-bad">
      <Icon name="alert" className="shrink-0" />
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && <Button size="sm" icon="refresh" onClick={onRetry}>{tr("إعادة المحاولة")}</Button>}
    </div>
  );
}
