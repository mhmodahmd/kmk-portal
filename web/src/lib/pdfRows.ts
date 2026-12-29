/**
 * سطور ملف PDF نصي في المتصفح: لكل سطر مرئي خلاياه من اليسار إلى اليمين، وتُفسَّر في الخادم (فاتورة زين مثلاً).
 * pdf.js تُحمَّل عند الحاجة فقط. الملف المصوَّر (بلا نص) يعود فارغاً.
 */
import { openPdf } from './pdf';

const MAX_PAGES = 100;
/** فرق ارتفاع يُعد معه النصّان في سطر واحد (بوحدات الصفحة) */
const SAME_LINE = 3;

export async function readPdfRows(file: File): Promise<string[][]> {
  const task = await openPdf(new Uint8Array(await file.arrayBuffer()));
  try {
    const doc = await task.promise;
    const rows: string[][] = [];
    for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGES); p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      const lines: { y: number; cells: { x: number; s: string }[] }[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const x = item.transform[4], y = item.transform[5];
        let line = lines.find((l) => Math.abs(l.y - y) < SAME_LINE);
        if (!line) lines.push((line = { y, cells: [] }));
        line.cells.push({ x, s: item.str.trim() });
      }
      lines.sort((a, b) => b.y - a.y);
      for (const l of lines) rows.push(l.cells.sort((a, b) => a.x - b.x).map((c) => c.s));
    }
    return rows;
  } finally {
    await task.destroy();
  }
}
