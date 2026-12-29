import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * حالة العرض في القوائم (تصفية، بحث، فرز، صفحة): تبقى طوال جلسة المتصفح، فيعود المستخدم من صفحة التفاصيل
 * إلى القائمة كما تركها. تُمحى عند تسجيل الخروج. لا تُحفظ فيها بيانات من الخادم.
 */
const PREFIX = 'kmk.view.';

function read<T>(key: string, fallback: T): T {
  try { const raw = sessionStorage.getItem(PREFIX + key); return raw === null ? fallback : JSON.parse(raw) as T; } catch { return fallback; }
}
function write(key: string, v: unknown) {
  try { sessionStorage.setItem(PREFIX + key, JSON.stringify(v)); } catch { /* المتصفح يمنع التخزين */ }
}

/** كـ useState مع اسم ثابت للشاشة والحقل: useViewState('crm.payments.status', ''). و`from` (من الرابط) يغلب المحفوظ */
export function useViewState<T>(key: string | undefined, initial: T, from?: T | null): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    if (from !== undefined && from !== null && from !== '') { if (key) write(key, from); return from; }
    return key ? read(key, initial) : initial;
  });
  const set = useCallback((v: T | ((p: T) => T)) => setValue((p) => {
    const n = typeof v === 'function' ? (v as (p: T) => T)(p) : v;
    if (key) write(key, n);
    return n;
  }), [key]);
  return [value, set];
}

/**
 * كـ useViewState مع معامل في الرابط (‎?status=overdue): الرابط يحدد القيمة عند فتحه، وما يختاره المستخدم بعده
 * يحذف المعامل من العنوان، فلا يغلب اختياره حين يرجع إلى القائمة.
 */
export function useLinkedView(key: string, initial: string, param: string, map: (v: string) => string = (v) => v): [string, (v: string) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(param);
  const [value, set] = useViewState(key, initial, raw ? map(raw) : null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (raw) set(map(raw)); }, [raw]);
  const change = (v: string) => {
    set(v);
    if (raw) setParams((p) => { p.delete(param); return p; }, { replace: true });
  };
  return [value, change];
}

export function clearViewState() {
  try { Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* تجاهل */ }
}
