import { useSyncExternalStore } from 'react';

/** هل ينطبق شرط الشاشة الآن؟ للسلوك المختلف بين الجوال والحاسوب، لا للتنسيق وحده */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(query); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => window.matchMedia(query).matches
  );
}
