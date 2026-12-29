/**
 * عارض الملفات: كل مرفق أو نسخة موقّعة أو مستند يُفتح في نافذة داخل الصفحة (صور وPDF ونصوص) مع التكبير والتنقل، ولا يبدأ تنزيل وحده.
 * FileButtons المرفقات بأسمائها · useOpenFile فتح ملف واحد · FileFrame العارض نفسه داخل صفحة أو نافذة · FileViewerProvider في App.
 * PDF يُرسم بـ pdf.js لأن متصفحات Android لا تعرضه داخل إطار، وبعضها ينزّله.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { tr } from '../lib/i18n';
import { api, ApiError } from '../lib/api';
import { readFile, saveFile, type FileData, type ReadFile } from '../lib/files';
import { openPdf } from '../lib/pdf';
import type { ReviewFile } from '../lib/types';
import { Button } from './Button';
import { ErrorBox, Loader } from './Display';
import { Icon } from './Icon';
import { Dialog } from './Overlay';
import { cx } from './cx';

export interface FileVia { action: string; payload: Record<string, unknown> }
interface Shown { via: FileVia; files: { id: string; fileName: string }[]; at: number; originalUrl?: string }

/** بادئة العهدة ورقم البند تُضاف للاسم عند الحفظ، ولا تفيد القارئ */
const shortName = (name: string) => name.replace(/^NTH-\d{4}-\d+_\d+_/, '');

// ───────── النافذة ─────────
const ViewerCtx = createContext<(v: Shown) => void>(() => {});

/** النافذة خطوة في سجل المتصفح، فزر الرجوع في الجوال يغلقها ولا يخرج من صفحة القرار */
export function FileViewerProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const open = useCallback((v: Shown) => {
    if (!history.state?.viewer) history.pushState({ ...history.state, viewer: true }, '');
    setShown(v);
  }, []);
  useEffect(() => {
    const hide = () => setShown(null);
    window.addEventListener('popstate', hide);
    return () => window.removeEventListener('popstate', hide);
  }, []);
  const close = () => { if (history.state?.viewer) history.back(); else setShown(null); };
  return (
    <ViewerCtx.Provider value={open}>
      {children}
      {shown && <FileDialog v={shown} onMove={(at) => setShown({ ...shown, at })} onClose={close} />}
    </ViewerCtx.Provider>
  );
}

/** فتح ملف واحد. originalUrl رابطه في مكانه الأصلي، يُعرض إن لم يصل إليه الخادم (ملفات النظام السابق) */
export function useOpenFile() {
  const open = useContext(ViewerCtx);
  return useCallback((action: string, payload: Record<string, unknown> & { id: string }, originalUrl?: string) => open({ via: { action, payload }, files: [{ id: payload.id, fileName: '' }], at: 0, originalUrl }), [open]);
}

export function FileButtons({ files, via, small }: { files: ReviewFile[]; via: FileVia | null; small?: boolean }) {
  const open = useContext(ViewerCtx);
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f, i) => {
        const body = <><Icon name={/^image\/|\/pdf$/.test(f.mimeType) ? 'eye' : 'file'} size={small ? 14 : 16} className="shrink-0" /><span className="truncate">{shortName(f.fileName)}</span></>;
        const look = cx('inline-flex max-w-full items-center gap-1.5 rounded-lg px-3 text-[13px]', small ? 'min-h-11 sm:min-h-8' : 'min-h-11 sm:min-h-10');
        return via
          ? <button key={f.id} type="button" title={f.fileName} onClick={() => open({ via, files, at: i })} className={cx(look, 'border border-line bg-surface font-medium text-accent-fg cursor-pointer hover:border-line-strong')}>{body}</button>
          : <span key={f.id} title={f.fileName} className={cx(look, 'bg-chip text-muted')}>{body}</span>;
      })}
    </div>
  );
}

function FileDialog({ v, onMove, onClose }: { v: Shown; onMove: (at: number) => void; onClose: () => void }) {
  const { files, at, via } = v, f = files[at], many = files.length > 1;
  const [name, setName] = useState('');
  return (
    <Dialog open onClose={onClose} title={shortName(f.fileName || name) || tr("الملف")} wide
      footer={many ? <>
        <Button className="flex-1" disabled={at === 0} onClick={() => onMove(at - 1)}>{tr("السابق")}</Button>
        <span className="num self-center px-2 text-[13px] text-muted">{tr("{0} من {1}", at + 1, files.length)}</span>
        <Button className="flex-1" disabled={at === files.length - 1} onClick={() => onMove(at + 1)}>{tr("التالي")}</Button>
      </> : undefined}>
      <FileFrame key={f.id} action={via.action} payload={{ ...via.payload, id: f.id }} originalUrl={v.originalUrl} onName={setName} />
    </Dialog>
  );
}

// ───────── العارض ─────────
const ZOOM = [1, 1.5, 2, 3];

export function FileFrame({ action, payload, originalUrl, onName, className = 'h-[58dvh] sm:h-[66dvh]' }: { action: string; payload: Record<string, unknown>; originalUrl?: string; onName?: (name: string) => void; className?: string }) {
  // أخطاء الخادم (رابط منتهٍ، ملف غير متاح) تظهر فوراً، ولا يُعاد إلا انقطاع الاتصال
  const q = useQuery({
    queryKey: ['file', action, payload], queryFn: () => api<FileData>(action, payload), staleTime: Infinity, gcTime: 60_000,
    retry: (n, e) => n < 2 && e instanceof ApiError && e.code === 'NETWORK', refetchOnWindowFocus: false
  });
  const file = useMemo(() => (q.data ? readFile(q.data) : null), [q.data]);
  const [zoom, setZoom] = useState(0);
  const [pages, setPages] = useState(0);
  const [problem, setProblem] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const width = useBoxWidth(box, !!file);
  const name = file?.name || '';
  useEffect(() => { if (name) onName?.(name); }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  useKeepCentre(box, ZOOM[zoom]);

  if (q.isError) {
    const away = q.error instanceof ApiError && (q.error.code === 'FILE_UNAVAILABLE' || q.error.code === 'NO_DRIVE') && /^https:\/\//.test(originalUrl || '');
    return (
      <div className="flex flex-col gap-3">
        <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />
        {away && <a href={originalUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center self-start text-accent-fg">{tr("فتح الملف من مكانه الأصلي")}</a>}
      </div>
    );
  }
  if (!file) return <div className={className}><Loader /></div>;
  const why = problem || (file.kind === 'other' ? tr("هذا النوع من الملفات لا يُعرض داخل الصفحة.") : '');
  if (why) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl bg-bg px-5 py-10 text-center">
        <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-chip text-muted"><Icon name="file" size={24} /></span>
        <p role="status" className="m-0 max-w-sm leading-relaxed">{why}</p>
        <p className="m-0 max-w-sm text-[13px] text-muted">{tr("يمكنك تنزيله وفتحه ببرنامج على جهازك.")}</p>
        <Button icon="download" onClick={() => saveFile(file)}>{tr("تنزيل الملف")}</Button>
      </div>
    );
  }
  const fail = (msg?: string) => setProblem(msg || (file.kind === 'heic' ? tr("صورة iPhone بصيغة HEIC لا يعرضها هذا المتصفح.") : tr("تعذّر عرض الملف، وقد يكون تالفاً.")));
  const w = Math.max(0, width - 16) * ZOOM[zoom];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        {file.kind !== 'text' && <>
          <Tool icon="minus" label={tr("تصغير")} disabled={zoom === 0} onClick={() => setZoom(zoom - 1)} />
          <span className="num w-12 text-center text-[13px] text-muted">{ZOOM[zoom] * 100}%</span>
          <Tool icon="plus" label={tr("تكبير")} disabled={zoom === ZOOM.length - 1} onClick={() => setZoom(zoom + 1)} />
        </>}
        {pages > 1 && <span className="ms-2 text-[13px] text-muted">{tr("عدد الصفحات: {0}", pages)}</span>}
        <span className="flex-1" />
        <button type="button" onClick={() => saveFile(file)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-[13px] text-muted hover:text-fg cursor-pointer sm:min-h-9"><Icon name="download" size={16} />{tr("تنزيل")}</button>
      </div>
      <div ref={box} dir="ltr" tabIndex={0} role="region" aria-label={shortName(file.name)} className={cx('overflow-x-auto overflow-y-scroll overscroll-contain rounded-lg border border-line bg-bg', className)}>
        <div className="flex w-max min-w-full flex-col items-center gap-2 p-2">
          {width > 0 && (file.kind === 'pdf' ? <PdfPages file={file} width={w} root={box} onCount={setPages} onFail={fail} />
            : file.kind === 'text' ? <PlainText bytes={file.bytes} width={w} />
              : <Picture file={file} width={w} zoom={ZOOM[zoom]} onFail={() => fail()} />)}
        </div>
      </div>
    </div>
  );
}

function Tool({ icon, label, disabled, onClick }: { icon: 'plus' | 'minus'; label: string; disabled: boolean; onClick: () => void }) {
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-surface text-fg cursor-pointer hover:border-line-strong disabled:cursor-default disabled:opacity-40 sm:h-9 sm:w-9"><Icon name={icon} size={18} /></button>;
}

/** عرض مساحة العرض، ويتغير مع تدوير الجوال وحجم النافذة */
function useBoxWidth(box: RefObject<HTMLDivElement | null>, ready: boolean) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    setWidth(el.clientWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [box, ready]);
  return width;
}

/** التكبير يبقي وسط ما يقرأه المستخدم في مكانه */
function useKeepCentre(box: RefObject<HTMLDivElement | null>, zoom: number) {
  const last = useRef(zoom);
  useLayoutEffect(() => {
    const el = box.current, k = zoom / last.current;
    last.current = zoom;
    if (!el || k === 1) return;
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * k - el.clientHeight / 2;
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * k - el.clientWidth / 2;
  }, [box, zoom]);
}

function Picture({ file, width, zoom, onFail }: { file: ReadFile; width: number; zoom: number; onFail: () => void }) {
  const [natural, setNatural] = useState(0);
  const src = useMemo(() => { let s = ''; for (let i = 0; i < file.bytes.length; i += 32768) s += String.fromCharCode(...file.bytes.subarray(i, i + 32768)); return `data:${file.mime};base64,${btoa(s)}`; }, [file]);
  // الصورة الصغيرة لا تُكبَّر إلا بطلبه
  return <img src={src} alt={shortName(file.name)} onLoad={(e) => setNatural(e.currentTarget.naturalWidth)} onError={onFail} style={{ width: natural ? Math.min(width, natural * zoom) : width }} className="block h-auto max-w-none rounded" />;
}

function PlainText({ bytes, width }: { bytes: Uint8Array; width: number }) {
  const text = useMemo(() => {
    const part = bytes.subarray(0, 300_000);
    // ملفات Excel العربية القديمة (CSV) بترميز ويندوز
    try { return new TextDecoder('utf-8', { fatal: part.length === bytes.length }).decode(part); } catch { return new TextDecoder('windows-1256').decode(part); }
  }, [bytes]);
  return <pre dir="auto" style={{ width }} className="m-0 whitespace-pre-wrap break-words font-[inherit] text-[14px] leading-relaxed">{text}</pre>;
}

// ───────── PDF ─────────
/** حد مساحة الصفحة المرسومة بالبكسل: متصفح iPhone يرفض اللوحات الأكبر من نحو 16 مليوناً */
const MAX_AREA = 12_000_000;

function PdfPages({ file, width, root, onCount, onFail }: { file: ReadFile; width: number; root: RefObject<HTMLDivElement | null>; onCount: (n: number) => void; onFail: (msg?: string) => void }) {
  const [pdf, setPdf] = useState<{ doc: PDFDocumentProxy; ratio: number } | null>(null);
  useEffect(() => {
    let task: PDFDocumentLoadingTask | undefined, off = false;
    (async () => {
      task = await openPdf(file.bytes.slice());
      if (off) { void task.destroy(); return; }
      const doc = await task.promise, v = (await doc.getPage(1)).getViewport({ scale: 1 });
      if (off) return;
      onCount(doc.numPages);
      setPdf({ doc, ratio: v.height / v.width });
    })().catch((e) => { if (!off) onFail((e as Error)?.name === 'PasswordException' ? tr("ملف PDF محمي بكلمة مرور، فلا يُعرض داخل الصفحة.") : undefined); });
    return () => { off = true; void task?.destroy(); };
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pdf) return <Loader />;
  return <>{Array.from({ length: pdf.doc.numPages }, (_, i) => <PdfPage key={i} doc={pdf.doc} no={i + 1} width={width} ratio={pdf.ratio} root={root} />)}</>;
}

/** الصفحة تُرسم عند الاقتراب منها وتُفرَّغ بعد الابتعاد، فلا تمتلئ ذاكرة الجوال بملف طويل */
function PdfPage({ doc, no, width, ratio, root }: { doc: PDFDocumentProxy; no: number; width: number; ratio: number; root: RefObject<HTMLDivElement | null> }) {
  const host = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [shape, setShape] = useState(ratio);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver((es) => setNear(es[es.length - 1].isIntersecting), { root: root.current, rootMargin: '600px 0px' });
    io.observe(host.current!);
    return () => io.disconnect();
  }, [root]);
  useEffect(() => {
    const el = host.current!;
    const clear = () => { el.querySelectorAll('canvas').forEach((c) => { c.width = 0; }); el.replaceChildren(); };
    if (!near) { clear(); return; }
    let task: RenderTask | undefined, off = false;
    (async () => {
      const page = await doc.getPage(no), base = page.getViewport({ scale: 1 });
      if (off) return;
      setShape(base.height / base.width);
      const px = Math.min(width * Math.min(window.devicePixelRatio || 1, 2), Math.sqrt(MAX_AREA * base.width / base.height));
      const viewport = page.getViewport({ scale: px / base.width }), canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
      canvas.className = 'block h-full w-full';
      task = page.render({ canvas, viewport });
      await task.promise;
      if (off) return;
      clear();
      el.append(canvas);
      setBad(false);
    })().catch(() => { if (!off) setBad(true); });
    return () => { off = true; task?.cancel(); };
  }, [doc, no, near, width]);
  return (
    <div className="relative shrink-0 overflow-hidden rounded bg-white shadow-sm" style={{ width, height: width * shape }} role="img" aria-label={tr("صفحة {0} من {1}", no, doc.numPages)}>
      <div ref={host} className="h-full w-full" />
      {bad && <span dir="auto" className="absolute inset-0 flex items-center justify-center bg-bg p-4 text-center text-bad">{tr("تعذّر عرض هذه الصفحة. نزّل الملف لقراءتها.")}</span>}
    </div>
  );
}
