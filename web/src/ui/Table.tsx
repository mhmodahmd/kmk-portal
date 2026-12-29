import { tr } from '../lib/i18n';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useViewState } from '../lib/viewState';
import { Icon } from './Icon';
import { useMedia } from '../lib/useMedia';
import { cx } from './cx';

// ───────── الجداول: فرز وترقيم محليان ─────────
export interface Sort { key: string; dir: 'asc' | 'desc' }
/** عمود: نص فقط، أو {key,label} ليكون قابلاً للفرز */
export type Column = ReactNode | { key: string; label: ReactNode };
const isSortable = (c: Column): c is { key: string; label: ReactNode } => !!c && typeof c === 'object' && 'key' in (c as object) && 'label' in (c as object);

const PAGE_SIZES = [25, 50, 100];

function compare(a: unknown, b: unknown) {
  const ea = a === null || a === undefined || a === '', eb = b === null || b === undefined || b === '';
  if (ea || eb) return ea && eb ? 0 : ea ? 1 : -1; // الفارغ آخراً دائماً
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return String(a).localeCompare(String(b), 'ar', { numeric: true });
}

/**
 * حالة جدول محلية: فرز بالأعمدة وترقيم (البيانات محمّلة أصلاً).
 * `get(row, key)` يعيد قيمة الفرز للعمود؛ الافتراضي row[key].
 * `name` يحفظ الفرز والصفحة وعدد الصفوف طوال الجلسة، فيعود المستخدم من صفحة التفاصيل إلى مكانه.
 * تعاد الصفحة إلى الأولى عند تغيّر عدد الصفوف (تصفية أو بحث) أو الفرز.
 */
export function useTable<T>(rows: T[], opts: { sort?: Sort; pageSize?: number; get?: (row: T, key: string) => unknown; name?: string } = {}) {
  const [sort, setSort] = useViewState<Sort | undefined>(opts.name && opts.name + '.sort', opts.sort);
  const [page, setPage] = useViewState(opts.name && opts.name + '.page', 1);
  const [size, setSize] = useViewState(opts.name && opts.name + '.size', opts.pageSize ?? 25);
  const get = opts.get;
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const val = (r: T) => (get ? get(r, sort.key) : (r as Record<string, unknown>)[sort.key]);
    const dir = sort.dir === 'asc' ? 1 : -1;
    return rows.map((r, i) => ({ r, i })).sort((x, y) => compare(val(x.r), val(y.r)) * dir || x.i - y.i).map((x) => x.r);
  }, [rows, sort, get]);
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const cur = Math.min(page, pages);
  // وصول البيانات أول مرة (من 0) ليس تصفية: تبقى الصفحة المحفوظة
  const before = useRef(rows.length);
  useEffect(() => {
    if (before.current && before.current !== rows.length) setPage(1);
    before.current = rows.length;
  }, [rows.length, setPage]);
  const onSort = (key: string) => {
    setPage(1);
    setSort((s) => {
      if (s?.key === key) return { key, dir: s.dir === 'asc' ? 'desc' : 'asc' };
      const sample = rows.find((r) => { const v = get ? get(r, key) : (r as Record<string, unknown>)[key]; return v !== null && v !== undefined && v !== ''; });
      const v = sample ? (get ? get(sample, key) : (sample as Record<string, unknown>)[key]) : '';
      return { key, dir: typeof v === 'number' ? 'desc' : 'asc' }; // الأرقام من الأكبر، والنصوص أبجدياً
    });
  };
  return {
    rows: sorted.slice((cur - 1) * size, cur * size),
    sort, onSort,
    pager: { page: cur, pages, total: sorted.length, size, onPage: setPage, onSize: (n: number) => { setSize(n); setPage(1); } }
  };
}

/** أرقام الصفحات حول الحالية: 1 … 4 5 6 … 12 */
function pageList(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const mid = [page - 1, page, page + 1].filter((n) => n > 1 && n < pages);
  return [1, ...(mid[0] > 2 ? ['…' as const] : []), ...mid, ...(mid[mid.length - 1] < pages - 1 ? ['…' as const] : []), pages];
}

/** شريط الترقيم تحت الجدول: «1–25 من 238» مع أرقام الصفحات وعدد الصفوف */
export function Pager({ page, pages, total, size, onPage, onSize }: { page: number; pages: number; total: number; size: number; onPage: (p: number) => void; onSize: (n: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  if (total <= PAGE_SIZES[0]) return null;
  const from = (page - 1) * size + 1, to = Math.min(total, page * size);
  const go = (p: number) => {
    onPage(p);
    // الصفحة الجديدة تبدأ من أول صف، لا من أسفل الجدول حيث زر التنقل
    const box = ref.current?.closest<HTMLElement>('[data-table]');
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' });
  };
  const btn = 'inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-md px-1 text-muted hover:bg-chip hover:text-fg disabled:cursor-default disabled:opacity-30 sm:h-8 sm:min-w-8';
  return (
    <div ref={ref} className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-[13px] text-muted">
      <span className="num">{tr("{0}–{1} من {2}", from, to, total)}</span>
      <nav aria-label={tr("صفحات الجدول")} className="flex items-center gap-0.5">
        <button type="button" className={btn} aria-label={tr("الصفحة السابقة")} disabled={page <= 1} onClick={() => go(page - 1)}><Icon name="chevron" size={16} className="rotate-180" /></button>
        <span className="num min-w-[48px] text-center sm:hidden">{page} / {pages}</span>
        <span className="hidden items-center gap-0.5 sm:flex">
          {pageList(page, pages).map((p, i) => (p === '…'
            ? <span key={'gap' + i} className="px-1">…</span>
            : <button key={p} type="button" aria-current={p === page ? 'page' : undefined} aria-label={tr("صفحة {0}", p)} onClick={() => go(p)} className={cx(btn, 'num', p === page && 'bg-chip font-semibold text-fg')}>{p}</button>))}
        </span>
        <button type="button" className={btn} aria-label={tr("الصفحة التالية")} disabled={page >= pages} onClick={() => go(page + 1)}><Icon name="chevron" size={16} /></button>
      </nav>
      <label className="ms-auto flex items-center gap-1.5">
        {tr("في الصفحة")}
        <select value={size} onChange={(e) => onSize(Number(e.target.value))} className="h-11 cursor-pointer rounded-md border border-line bg-surface px-2 text-fg sm:h-8">
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </div>
  );
}

/**
 * فتح السجل بالنقر على صفه. النقر على رابط أو زر داخل الصف يبقى له وحده: لو فُتح مرتين لاحتاج الرجوع ضغطتين.
 * وتحديد نص للنسخ لا يفتح السجل.
 */
export const rowClick = (open: () => void) => (e: MouseEvent<HTMLTableRowElement>) => {
  if (e.defaultPrevented || (e.target as Element).closest('a, button, input, select, label') || window.getSelection()?.toString()) return;
  open();
};

/** نص رأس العمود كما يظهر، بلا سهم الفرز */
const headText = (th: Element) => (th.querySelector('[data-th]') || th).textContent?.trim() || '';

/**
 * جدول بيانات موحّد.
 * - على الحاسوب: رأس ثابت تحت الشريط العلوي أثناء تمرير الصفحة. إن ضاق المكان عن `minWidth` يصبح التمرير داخل الجدول.
 * - على الجوال (أقل من 640px): كل صف بطاقة بأسماء الأعمدة، بلا تمرير أفقي. `title` رقم العمود الذي يصبح عنوان البطاقة (الأول افتراضاً).
 *   `cards={false}` لجدول لا يُقرأ إلا أعمدةً متقابلة.
 * - `sort`/`onSort` من useTable يجعلان الأعمدة ذات {key} قابلة للفرز بالنقر، ومن قائمة على الجوال.
 * - `pager` يُرسم أسفل الجدول.
 */
export function DataTable({ head, children, className, minWidth = 640, sort, onSort, pager, title = 0, cards = true }: {
  head: Column[]; children: ReactNode; className?: string; minWidth?: number; sort?: Sort; onSort?: (key: string) => void; sticky?: boolean; pager?: ReactNode; title?: number; cards?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const [fits, setFits] = useState(true);
  // اللوح أو عمود ضيق: إن نقص المكان كثيراً عن عرض الجدول تُعرض الصفوف بطاقات بدل تمرير أفقي أو نص مضغوط
  const [tight, setTight] = useState(false);
  const phone = useMedia('(max-width: 639px)');
  const asCards = cards && (phone || tight);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => { setTight(el.clientWidth < minWidth * 0.88); setFits((table.current?.offsetWidth ?? minWidth) <= el.clientWidth + 1); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [minWidth, asCards]);

  // أسماء الأعمدة على الخلايا لعرض البطاقات. تُكتب بعد كل رسم لأن الصفوف تأتي جاهزة من الشاشات
  useLayoutEffect(() => {
    const t = table.current;
    if (!t || !cards) return;
    const labels = Array.from(t.tHead?.rows[0]?.cells || []).map(headText);
    for (const row of [...Array.from(t.tBodies).flatMap((b) => Array.from(b.rows)), ...Array.from(t.tFoot?.rows || [])]) {
      row.setAttribute('role', 'row');
      let col = 0;
      for (const td of Array.from(row.cells)) {
        td.setAttribute('role', td.tagName === 'TH' ? 'rowheader' : 'cell');
        const flag = (k: string, on: boolean, v = '') => (on ? td.setAttribute(k, v) : td.removeAttribute(k));
        const text = td.textContent?.trim() || '';
        const isTitle = col <= title && title < col + td.colSpan;
        flag('data-title', isTitle);
        flag('data-label', !isTitle && td.colSpan === 1 && !!labels[col], labels[col]);
        flag('data-wide', !isTitle && (td.colSpan > 1 || !labels[col]));
        flag('data-empty', !isTitle && (text === '—' || (!text && !td.querySelector('svg,img,input,button,select,a,[role=img]'))));
        col += td.colSpan;
      }
    }
  });

  const sortable = head.filter(isSortable);
  return (
    <div data-table className="scroll-mt-16">
      {asCards && onSort && sortable.length > 1 && (
        <div className="no-print flex items-center gap-2 border-b border-line px-4 py-2 [&>label]:sm:max-w-72">
          <label className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-muted">
            <Icon name="sort" size={16} className="shrink-0" /><span className="shrink-0">{tr("ترتيب حسب")}</span>
            <select value={sort?.key || ''} onChange={(e) => onSort(e.target.value)} className="h-11 min-w-0 flex-1 cursor-pointer bg-transparent font-medium text-fg outline-none">
              {!sort && <option value="">{tr("الافتراضي")}</option>}
              {sortable.map((c) => <option key={c.key} value={c.key}>{typeof c.label === 'string' ? c.label : c.key}</option>)}
            </select>
          </label>
          {sort && (
            <button type="button" onClick={() => onSort(sort.key)} aria-label={sort.dir === 'asc' ? tr("تصاعدي، اضغط للعكس") : tr("تنازلي، اضغط للعكس")} className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-chip">
              <Icon name={sort.dir === 'asc' ? 'arrowUp' : 'arrowDown'} size={18} />
            </button>
          )}
        </div>
      )}
      <div ref={wrap} className={cx(asCards && 'kmk-cards', fits ? 'sm:overflow-visible' : 'max-h-[75vh] overflow-auto', className)}>
        <table ref={table} role="table" className="w-full border-separate border-spacing-0 text-right" style={{ minWidth: `min(${minWidth}px, max(100%, ${Math.round(minWidth * 0.75)}px))` }}>
          <thead role="rowgroup">
            <tr role="row" className="text-[12px] text-muted">
              {head.map((h, i) => {
                const s = isSortable(h);
                const active = s && sort?.key === h.key;
                return (
                  <th key={s ? h.key : i} role="columnheader" scope="col" aria-label={s && typeof h.label === 'string' ? h.label : undefined} aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={cx('sticky z-[2] whitespace-nowrap border-b border-line bg-sunken px-4 py-2 font-semibold sm:max-2xl:px-3', fits ? 'top-14 print:static' : 'top-0')}>
                    {s && onSort ? (
                      <button type="button" onClick={() => onSort(h.key)} className={cx('group -mx-1.5 inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 hover:text-fg', active && 'text-fg')}>
                        <span data-th>{h.label}</span>
                        <Icon name={active ? (sort!.dir === 'asc' ? 'arrowUp' : 'arrowDown') : 'sort'} size={13} strokeWidth={2.2} className={active ? undefined : 'opacity-0 transition-opacity group-hover:opacity-60 group-focus-visible:opacity-60'} />
                      </button>
                    ) : s ? h.label : h}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody role="rowgroup" className="[&>tr]:transition-colors [&>tr:not(:first-child)>*]:border-t [&>tr>*]:border-line [&_td]:px-4 [&_td]:py-2.5 sm:max-2xl:[&_td]:px-3">{children}</tbody>
        </table>
      </div>
      {pager}
    </div>
  );
}

/** هيكل جدول أثناء التحميل، بعدد الأعمدة نفسه تقريباً فلا تقفز الصفحة عند وصول البيانات */
export function TableSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" className="kmk-late">
      <span className="sr-only">{tr("جارٍ التحميل")}</span>
      <div aria-hidden="true" className="hidden h-9 border-b border-line bg-sunken sm:block" />
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} aria-hidden="true" className="flex items-center gap-6 border-t border-line px-4 py-3.5 first:border-t-0">
          {Array.from({ length: cols }, (_, c) => <span key={c} className={cx('kmk-skeleton h-3.5', c === 0 ? 'flex-[2]' : 'flex-1', c > 1 && 'hidden sm:block')} style={{ opacity: 1 - r * 0.09 }} />)}
        </div>
      ))}
    </div>
  );
}
