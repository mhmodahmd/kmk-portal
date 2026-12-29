import { tr } from '../lib/i18n';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from './Icon';
import { cx } from './cx';

/**
 * مكونات لوحات المعلومات الموحدة لكل الوحدات (docs/02 §8):
 * مؤشر Kpi، شريط مكدّس، أعمدة أفقية بتسميات نصية، أعمدة شهرية لسلسلتين، ومقارنة بفترة سابقة.
 * الألوان من متغيرات الهوية فقط، ولا يُعتمد على اللون وحده: كل سلسلة لها اسم ورقم.
 */
export type KpiTone = 'ok' | 'warn' | 'bad' | 'info';

/**
 * مؤشر رئيسي: تسمية، رقم كبير، وسطر توضيحي. يصبح رابطاً مع `to`.
 * اللون للمتأخر وما يحتاج إجراء فقط (`strong` مع bad أو warn)؛ الحالة الطبيعية محايدة ولا تُلوَّن كمشكلة.
 */
export function Kpi({ label, value, icon, foot, to, tone = 'info', strong }: { label: string; value: ReactNode; icon: IconName; foot?: ReactNode; to?: string; tone?: KpiTone; strong?: boolean }) {
  const hot = strong && (tone === 'bad' || tone === 'warn');
  const body = (
    <>
      <span className="flex items-start justify-between gap-2 text-[13px] font-medium leading-snug text-muted">
        <span className="min-w-0">{label}</span><Icon name={icon} size={18} className={cx('shrink-0', hot && (tone === 'bad' ? 'text-bad' : 'text-warn'))} />
      </span>
      <span className={cx('num text-[21px] font-bold leading-tight sm:text-[28px]', hot && (tone === 'bad' ? 'text-bad' : 'text-warn'))}>{value}</span>
      {foot && <span className="mt-auto text-[12px] leading-snug text-muted">{foot}</span>}
    </>
  );
  const cls = 'flex min-w-0 flex-col gap-1 rounded-xl border border-line bg-surface p-3.5 text-fg no-underline sm:p-4';
  return to ? <Link to={to} className={cx(cls, 'transition-colors hover:border-line-strong hover:bg-sunken')}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** مقارنة بالفترة السابقة: +3 عن الشهر الماضي */
export function Change({ now, prev, label = tr("عن الشهر الماضي"), invert, format }: { now: number; prev: number; label?: string; invert?: boolean; format?: (n: number) => string }) {
  const diff = now - prev;
  const good = invert ? diff < 0 : diff > 0;
  const txt = diff === 0 ? tr("كالفترة السابقة") : (diff > 0 ? '+' : '−') + (format ? format(Math.abs(diff)) : Math.abs(diff).toLocaleString('en-US')) + ' ' + label;
  return <span className={cx('num', diff !== 0 && (good ? 'text-ok' : 'text-warn'))}>{txt}</span>;
}

/** خلايا صغيرة متلاصقة (إجمالي، نسبة…) */
export function MiniStats({ items }: { items: { label: string; value: ReactNode; sub?: string; to?: string }[] }) {
  return (
    <div className={cx('grid gap-px overflow-hidden rounded-lg border border-line bg-line text-center sm:grid-cols-[repeat(var(--n),minmax(0,1fr))]', items.length > 3 ? 'grid-cols-2 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1' : 'grid-cols-[repeat(var(--n),minmax(0,1fr))]')} style={{ '--n': items.length } as CSSProperties}>
      {items.map((x) => {
        const body = (
          <>
            <span className="num break-words text-[17px] font-bold leading-tight sm:text-[20px]">{x.value}</span>
            <span className="text-[12px] text-muted">{x.label}</span>
            {x.sub && <span className="text-[11px] text-muted">{x.sub}</span>}
          </>
        );
        const cls = 'flex flex-col gap-0.5 bg-surface px-2 py-2.5 text-fg no-underline';
        return x.to ? <Link key={x.label} to={x.to} className={cx(cls, 'hover:bg-chip')}>{body}</Link> : <div key={x.label} className={cls}>{body}</div>;
      })}
    </div>
  );
}

/** مع `to` يصبح سطر القائمة رابطاً يفتح ما يمثّله الرقم */
export interface Segment { key: string; label: string; count: number; className: string; to?: string }

/** شريط مكدّس مع قائمة نصية بالأعداد والنسب (فلا يُعتمد على اللون وحده) */
export function StackBar({ items, total, label }: { items: Segment[]; total: number; label: string }) {
  return (
    <div className="flex flex-col gap-3">
      {total ? (
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={label}>
          {items.filter((s) => s.count).map((s) => <span key={s.key} title={`${s.label}: ${s.count}`} className={cx('h-full', s.className)} style={{ width: (s.count * 100 / total) + '%' }} />)}
        </div>
      ) : <div className="h-3 rounded-full bg-chip" />}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {items.map((s) => {
          const row = (
            <>
              <span className={cx('h-2.5 w-2.5 shrink-0 rounded-sm', s.className)} />
              <span className="min-w-0 flex-1 truncate">{s.label}</span>
              <span className="num font-semibold">{s.count}</span>
              <span className="num w-10 text-end text-[12px] text-muted">{total ? Math.round(s.count * 100 / total) : 0}%</span>
            </>
          );
          return (
            <li key={s.key} className="text-[13px]">
              {s.to
                ? <Link to={s.to} className="-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5 text-fg no-underline hover:bg-chip">{row}</Link>
                : <span className="flex items-center gap-2">{row}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface BarRow { key: string; label: ReactNode; badge?: ReactNode; value: number; display?: ReactNode; sub?: ReactNode; tone?: 'accent' | 'ok' | 'warn' | 'bad'; to?: string }
const BAR_TONE = { accent: 'bg-accent', ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad-solid' };

/** أعمدة أفقية بتسميات مباشرة؛ `display` لعرض القيمة بصيغة أخرى (مبلغ، نسبة) */
export function Bars({ rows, max: maxIn, empty = tr("لا بيانات") }: { rows: BarRow[]; max?: number; empty?: string }) {
  if (!rows.length) return <p className="m-0 text-[13px] text-muted">{empty}</p>;
  const max = Math.max(1, maxIn ?? Math.max(...rows.map((r) => r.value)));
  return (
    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
      {rows.map((r) => {
        const head = (
          <span className={cx('flex items-center gap-2 text-[13px]', !!r.badge && 'flex-wrap')}>
            {r.badge ? <span className="flex min-w-0 flex-1 basis-40 items-center gap-2"><span className="truncate">{r.label}</span>{r.badge}</span>
              : <span className="min-w-0 flex-1 truncate">{r.label}</span>}
            {r.sub && <span className={cx('text-[12px]', r.tone === 'bad' ? 'font-semibold text-bad' : r.tone === 'warn' ? 'font-semibold text-warn' : 'text-muted')}>{r.sub}</span>}
            <b className="num">{r.display ?? r.value}</b>
          </span>
        );
        return (
          <li key={r.key} className="flex flex-col gap-1">
            {r.to ? <Link to={r.to} className="-my-1 py-1 text-fg no-underline hover:underline max-sm:-my-1.5 max-sm:py-1.5">{head}</Link> : head}
            <span className="h-2 overflow-hidden rounded-full bg-chip"><span className={cx('block h-full rounded-full', BAR_TONE[r.tone || 'accent'])} style={{ width: Math.max(2, r.value * 100 / max) + '%' }} /></span>
          </li>
        );
      })}
    </ul>
  );
}

export interface Series { key: string; label: string; color: string }
/** مفتاح السلاسل فوق الرسم */
export function Legend({ series }: { series: Series[] }) {
  return (
    <span className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
      {series.map((s) => <span key={s.key} className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}
    </span>
  );
}

/** عرض العنصر الفعلي بالبكسل، ليُرسم المخطط بمقاسه فلا تصغر نصوصه على الجوال */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(240, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * أعمدة زمنية لسلسلة أو سلسلتين (أعمدة متجاورة لكل نقطة)، بتلميح لكل نقطة وتسميات مباشرة انتقائية.
 * `format` لعرض القيم (مبالغ مثلاً). تُرسم بعرض الحاوية، والتسميات تخفّ حين تضيق.
 */
export function TrendBars({ data, series, labelOf, format, label, height = 150 }: {
  data: Record<string, number | string>[]; series: Series[]; labelOf: (d: Record<string, number | string>) => string; format?: (v: number) => string; label: string; height?: number;
}) {
  const [ref, W] = useWidth(640);
  const H = height, pad = 4, n = Math.max(1, data.length), step = (W - pad * 2) / n;
  const gap = 3, bw = Math.max(4, Math.min(24, (step - 6) / series.length - gap));
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0)));
  const fmt = format || ((v: number) => v.toLocaleString('en-US'));
  // القيمة فوق العمود حين يتسع لها مكانه، واسم الفترة كل نقطة أو أكثر حسب العرض
  const longest = Math.max(...data.flatMap((d) => series.map((s) => fmt(Number(d[s.key]) || 0).length)), 1);
  const showValues = step / series.length > longest * 6.2;
  const every = Math.max(1, Math.ceil((Math.max(...data.map((d) => labelOf(d).length), 1) * 6.4 + 6) / step));
  return (
    <div ref={ref} className="min-w-0">
      <svg width={W} height={H + 26} viewBox={`0 0 ${W} ${H + 26}`} className="block max-w-full overflow-visible" role="img" aria-label={label}>
        {[0.5, 1].map((f) => <line key={f} x1={0} x2={W} y1={H - (H - 18) * f} y2={H - (H - 18) * f} stroke="var(--c-border)" />)}
        <line x1={0} x2={W} y1={H} y2={H} stroke="var(--c-border-strong)" />
        {data.map((d, i) => {
          const x0 = pad + i * step + (step - (bw * series.length + gap * (series.length - 1))) / 2;
          const name = labelOf(d);
          return (
            <g key={String(d.key ?? i)} className="[&>rect:first-child]:hover:fill-chip">
              <rect x={pad + i * step} y={0} width={step} height={H} rx={4} fill="transparent"><title>{name}: {series.map((s) => `${s.label} ${fmt(Number(d[s.key]) || 0)}`).join(' · ')}</title></rect>
              {series.map((s, j) => {
                const v = Number(d[s.key]) || 0, h = Math.max(v ? 2 : 0, Math.round((v / max) * (H - 18))), x = x0 + j * (bw + gap), r = Math.min(3, bw / 2, h);
                return (
                  <g key={s.key} pointerEvents="none">
                    {v > 0 && <path d={`M${x} ${H}v${-(h - r)}a${r} ${r} 0 0 1 ${r} ${-r}h${bw - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - r}z`} fill={s.color} />}
                    {v > 0 && showValues && <text x={x + bw / 2} y={H - h - 5} textAnchor="middle" fontSize="11" fill="var(--c-muted)" className="num">{fmt(v)}</text>}
                  </g>
                );
              })}
              {i % every === 0 && <text x={pad + i * step + step / 2} y={H + 18} textAnchor="middle" fontSize="11" fill="var(--c-muted)">{name}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** عنوان قسم في اللوحة مع عنصر جانبي */
export function PanelTitle({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 [&>a]:-mx-2 [&>a]:-my-2.5 [&>a]:inline-flex [&>a]:px-2 [&>a]:min-h-11 [&>a]:items-center"><h2 className="m-0 text-[15px] font-semibold">{title}</h2>{action}</div>;
}
