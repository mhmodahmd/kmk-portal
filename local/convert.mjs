/**
 * تحويل الملفات خارج الطلب: معاينة PDF لملفات Office (بـ Office المثبّت)، والنص العربي من PDF والصور (قارئ ويندوز).
 *
 * كود server/ متزامن، والتحويل يأخذ ثواني. لذلك يُحوَّل الملف قبل تنفيذ الطلب (prepare في server.mjs) دون إيقاف بقية الطلبات،
 * وتُحفظ النتيجة هنا مؤقتاً، ثم تجدها Files.preview_ و Files.ocr_ جاهزة (derive). ما يتعذّر تعيده مهمة «backfill» لاحقاً.
 */
import { spawn, execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./convert.ps1', import.meta.url));
const TIMEOUT = 90_000, MAX_WAITING = 8, KEEP = 12;
const KIND = { docx: 'word', doc: 'word', txt: 'word', xlsx: 'excel', xls: 'excel', csv: 'excel', pptx: 'powerpoint', ppt: 'powerpoint' };
const OCR_EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif' };

export const shaOf = (bytes) => createHash('sha256').update(Buffer.from(bytes.buffer || bytes, bytes.byteOffset || 0, bytes.byteLength)).digest('hex');

export function createConverter({ tmpDir, enabled = true, log = console.log }) {
  rmSync(tmpDir, { recursive: true, force: true }); // بقايا تشغيل سابق
  mkdirSync(tmpDir, { recursive: true });
  const done = new Map(); // «نوع:بصمة» ← النتيجة، لآخر الملفات فقط
  let tail = Promise.resolve(), waiting = 0, closed = false;

  function run(kind, ext, bytes) {
    const dir = join(tmpDir, randomUUID());
    mkdirSync(dir);
    const input = join(dir, 'in.' + ext), out = join(dir, kind === 'ocr' ? 'out.txt' : 'out.pdf'), pidFile = join(dir, 'pid.txt');
    writeFileSync(input, bytes);
    return new Promise((resolve, reject) => {
      let err = '', late = false;
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Kind', kind, '-In', input, '-Out', out, '-PidFile', pidFile], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      p.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(0, 500); });
      const timer = setTimeout(() => {
        late = true;
        // نوقف برنامج Office الذي فتحناه نحن فقط، لا نوافذ المستخدم
        let pid = 0;
        try { pid = Number(readFileSync(pidFile, 'utf8')); } catch { /* لم يبدأ */ }
        if (pid) execFile('taskkill', ['/F', '/PID', String(pid)], { windowsHide: true }, () => {});
        p.kill();
      }, TIMEOUT);
      p.on('error', (e) => { clearTimeout(timer); reject(e); });
      p.on('close', (code) => {
        clearTimeout(timer);
        if (late) return reject(new Error('timed out'));
        if (code !== 0) return reject(new Error(err.trim() || 'exit ' + code));
        try { resolve(readFileSync(out)); } catch (e) { reject(e); }
      });
    }).finally(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  }

  return {
    /** برامج Office تحتاج جلسة ويندوز مفتوحة: قبل الدخول يؤجَّل التحويل كله */
    enabled,
    /** يحوّل ملفاً ويحفظ نتيجته. what: 'pdf' أو 'ocr'. تعيد النتيجة أو null إن تعذّر */
    async prepare(what, bytes, { ext, mime }) {
      const kind = what === 'ocr' ? 'ocr' : KIND[ext], inExt = what === 'ocr' ? OCR_EXT[mime] : ext;
      if (!enabled || !kind || !inExt || closed) return null;
      const key = what + ':' + shaOf(bytes);
      if (done.has(key)) return done.get(key);
      if (waiting >= MAX_WAITING) { log('convert: queue is full, left for later'); return null; }
      waiting++;
      const job = tail.then(() => run(kind, inExt, bytes));
      tail = job.catch(() => {});
      try {
        const out = await job;
        done.set(key, out);
        while (done.size > KEEP) done.delete(done.keys().next().value);
        return out;
      } catch (e) {
        log('convert ' + kind + ' failed: ' + e.message);
        return null;
      } finally { waiting--; }
    },
    /** النتيجة الجاهزة (متزامنة) لخدمة Drive المحلية */
    derive: (what, bytes) => done.get(what + ':' + shaOf(bytes)) || null,
    idle: () => waiting === 0,
    async close() { closed = true; await tail; }
  };
}
