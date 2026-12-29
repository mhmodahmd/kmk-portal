import { useEffect } from 'react';
import { crumbStore } from '../app/nav';

/** عنوان السجل المفتوح في مسار الصفحة وتبويب المتصفح: useCrumb(client?.name) */
export function useCrumb(label: string | undefined | null) {
  useEffect(() => {
    if (!label) return;
    crumbStore.set(label);
    const before = document.title;
    document.title = label + ' · KMK One';
    return () => { crumbStore.set(''); document.title = before; };
  }, [label]);
}
