import { tr } from '../lib/i18n';
import { useState, type ReactNode } from 'react';
import { Button } from './Button';
import { FilterSelect, type Option } from './Combo';
import { SearchBox } from './Controls';
import { Icon } from './Icon';
import { cx } from './cx';

export interface Filter { key: string; label: string; value: string; onChange: (v: string) => void; options: Option[]; /** القيمة التي تعني «بلا تصفية» */ idle?: string }

/**
 * شريط أعلى القائمة: بحث، فلاتر مدمجة، ثم أزرار القائمة في الطرف.
 * الفلتر المفعّل يبرز بقيمته ومعه × لإزالته، و«مسح الكل» يعيد القائمة كاملة.
 * على الجوال تُطوى الفلاتر خلف زر «تصفية» وتبقى المفعّلة ظاهرة.
 */
export function FilterBar({ search, onSearch, placeholder, id, filters = [], lead, actions, count, onClear, children }: {
  id: string; search?: string; onSearch?: (v: string) => void; placeholder?: string; filters?: (Filter | false | null | undefined)[];
  /** اختيار رئيسي (Segmented) فوق الشريط */ lead?: ReactNode; actions?: ReactNode; /** «24 عميلاً» */ count?: ReactNode;
  /** يمسح أيضاً ما ليس في filters */ onClear?: () => void; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const list = filters.filter((f): f is Filter => !!f);
  const active = list.filter((f) => f.value !== (f.idle ?? ''));
  const clear = () => { active.forEach((f) => f.onChange(f.idle ?? '')); if (search) onSearch?.(''); onClear?.(); };
  const drop = (f: Filter) => (
    <button type="button" onClick={() => f.onChange(f.idle ?? '')} aria-label={tr("إزالة التصفية: {0}", f.label)} title={tr("إزالة")}
      className="inline-flex h-11 w-9 shrink-0 cursor-pointer items-center justify-center rounded-e-lg border border-s-0 border-accent/60 bg-accent-soft text-accent-fg hover:bg-accent hover:text-on-accent sm:h-[38px] sm:w-7"><Icon name="x" size={14} /></button>
  );
  const one = (f: Filter) => {
    const on = f.value !== (f.idle ?? '');
    return (
      <span key={f.key} className={cx('inline-flex min-w-0 max-w-full', on && '[&>button:first-child]:rounded-e-none [&>button:first-child]:border-e-0')}>
        <FilterSelect label={f.label} value={f.value} onChange={f.onChange} options={f.options} idle={f.idle ?? ''} />
        {on && drop(f)}
      </span>
    );
  };
  // بلا بحث: الفلاتر بجانب الاختيار الرئيسي في صف واحد
  const merged = !!lead && !onSearch && !children;
  const second = !merged && (!!onSearch || list.length > 0 || !!children);
  const total = count != null && <span className="num text-[13px] text-muted" aria-live="polite">{count}</span>;
  const end = (inner: ReactNode) => <span className="ms-auto flex flex-wrap items-center gap-2">{inner}</span>;
  return (
    <div className="no-print flex flex-col gap-2.5">
      {lead && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <div className="min-w-0 max-w-full">{lead}</div>
          {merged && list.map(one)}
          {(actions || (!second && total)) && end(<>{!second && total}{actions}</>)}
        </div>
      )}
      {(second || !lead) && (
        <div className="flex flex-wrap items-center gap-2">
          {onSearch && <div className="flex min-w-0 flex-[1_1_220px] sm:max-w-[340px]"><SearchBox id={id} value={search || ''} onChange={onSearch} placeholder={placeholder || tr("بحث")} /></div>}
          {list.length > 0 && (
            <Button className="sm:hidden" icon="filter" aria-expanded={open} onClick={() => setOpen(!open)}>{active.length ? tr("تصفية ({0})", active.length) : tr("تصفية")}</Button>
          )}
          {/* الجوال: المفعّلة ظاهرة دائماً، والبقية بعد فتح «تصفية» */}
          {list.map((f) => <span key={f.key} className={cx('min-w-0 max-w-full', open || f.value !== (f.idle ?? '') ? 'inline-flex' : 'hidden sm:inline-flex')}>{one(f)}</span>)}
          {children}
          {(active.length > 0 || !!search) && <button type="button" onClick={clear} className="min-h-11 cursor-pointer rounded-md px-2 text-[13px] font-medium text-muted hover:text-fg sm:min-h-8">{tr("مسح الكل")}</button>}
          {(total || (!lead && actions)) && end(<>{total}{!lead && actions}</>)}
        </div>
      )}
    </div>
  );
}
