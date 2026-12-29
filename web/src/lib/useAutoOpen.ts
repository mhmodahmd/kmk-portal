import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

/** يفتح نموذج الإضافة حين تُفتح الصفحة من البحث السريع أو زر «إنشاء» بالرابط ?new=1، ثم يزيل المعامل من الرابط */
export function useAutoOpen(open: () => void, ready = true) {
  const [params, setParams] = useSearchParams();
  const on = params.get('new') === '1' && ready;
  useEffect(() => {
    if (!on) return;
    open();
    const n = new URLSearchParams(params); n.delete('new'); setParams(n, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
}
