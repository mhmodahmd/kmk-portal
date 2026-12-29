import { useEffect, useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const memory = new Map<string, number>();

/**
 * موضع التمرير: الصفحة الجديدة تبدأ من أعلاها، والرجوع يعيد المستخدم إلى مكانه في القائمة.
 * تغيير معاملات الرابط (تصفية، تبديل عرض) لا يحرّك الصفحة.
 */
export function useScrollMemory() {
  const loc = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    try { history.scrollRestoration = 'manual'; } catch { /* قديم */ }
  }, []);
  useEffect(() => {
    const key = loc.key;
    const save = () => { memory.set(key, window.scrollY); };
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, [loc.key]);
  useLayoutEffect(() => {
    const y = type === 'POP' ? memory.get(loc.key) || 0 : 0;
    if (!y) { window.scrollTo(0, 0); return; }
    // تنتظر حتى يطول المحتوى بما يكفي (وصول البيانات)، وتتوقف إن تحرك المستخدم بنفسه
    let stop = false;
    const until = Date.now() + 2500;
    const halt = () => { stop = true; };
    window.addEventListener('wheel', halt, { passive: true, once: true });
    window.addEventListener('touchstart', halt, { passive: true, once: true });
    const step = () => {
      if (stop) return;
      const room = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.min(y, room));
      if (room < y && Date.now() < until) requestAnimationFrame(step);
    };
    step();
    return () => { stop = true; window.removeEventListener('wheel', halt); window.removeEventListener('touchstart', halt); };
    // المسار فقط: لا المعاملات
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.pathname]);
}
