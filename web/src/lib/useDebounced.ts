import { useEffect, useState } from 'react';

/** القيمة بعد توقف الكتابة لحظة: للبحث الذي يُنفَّذ في الخادم */
export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
