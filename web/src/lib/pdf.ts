/**
 * pdf.js لقراءة ملفات PDF داخل الصفحة: العرض (ui/FileViewer)، والطباعة مع الكشف، واستيراد الفواتير. تُحمَّل عند أول ملف فقط.
 * نسخة legacy لأن الأساسية تحتاج متصفحات حديثة جداً، والروابط تُفتح من جوالات أقدم.
 * الملفات المساعدة (فك الصور الممسوحة ضوئياً، والخطوط غير المضمّنة) من المشروع نفسه (vite.config: kmk-pdf-assets)، وبدونها تظهر بعض الفواتير الممسوحة فارغة.
 * تُستهلك data، فمن يحتاجها بعدها يمرّر نسخة منها.
 */
export async function openPdf(data: Uint8Array) {
  const [pdfjs, { default: workerUrl }] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const base = new URL(import.meta.env.BASE_URL + 'assets/pdfjs-' + pdfjs.version + '/', location.href).href;
  return pdfjs.getDocument({ data, cMapUrl: base + 'cmaps/', iccUrl: base + 'iccs/', standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/' });
}
