/** ملفات الخادم (المرفقات والنسخ الموقّعة والمستندات): نوعها الحقيقي، وتنزيلها. العرض في ui/FileViewer */
import { api } from './api';

export interface FileData { fileName: string; mimeType: string; data: string }

/** heic: صور iPhone، تعرضها متصفحات Apple وحدها · other: لا يُعرض داخل الصفحة */
export type FileKind = 'image' | 'heic' | 'pdf' | 'text' | 'other';
export interface ReadFile { name: string; kind: FileKind; mime: string; bytes: Uint8Array }

/**
 * النوع من محتوى الملف لا من اسمه أو نوعه المعلن: لا يُعرض إلا ما عُرف أنه صورة أو PDF أو نص.
 * ما قد يحمل نصاً برمجياً (SVG وHTML) يبقى other فلا يُعرض، ويُنزَّل كملف عام لا يشغّله المتصفح.
 */
export function readFile(f: FileData): ReadFile {
  const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  const text = (from: number, len: number) => String.fromCharCode(...bytes.subarray(from, from + len));
  const is = (kind: FileKind, mime: string): ReadFile => ({ name: f.fileName, kind, mime, bytes });
  if (text(0, 3) === '\xFF\xD8\xFF') return is('image', 'image/jpeg');
  if (text(0, 4) === '\x89PNG') return is('image', 'image/png');
  if (text(0, 4) === 'GIF8') return is('image', 'image/gif');
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') return is('image', 'image/webp');
  if (text(4, 4) === 'ftyp' && /^(hei[cxms]|hev[cx]|mif1|msf1)$/.test(text(8, 4))) return is('heic', 'image/heic');
  if (text(0, 1024).includes('%PDF-')) return is('pdf', 'application/pdf');
  if (/^text\/(plain|csv)$/.test(f.mimeType)) return is('text', f.mimeType);
  return is('other', 'application/octet-stream');
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' };

/** تنزيل بطلب المستخدم فقط. النسخ الموقّعة محفوظة بلا امتداد، فيُضاف ليفتحها الجهاز */
export function saveFile(f: ReadFile) {
  const url = URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.mime }));
  const a = document.createElement('a');
  a.href = url; a.download = /\.[a-z0-9]{2,5}$/i.test(f.name) || !EXT[f.mime] ? f.name : f.name + '.' + EXT[f.mime];
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const downloadFile = async (action: string, payload: Record<string, unknown>) => saveFile(readFile(await api<FileData>(action, payload)));
