/** يفتح البوابة على مجلد البيانات: القاعدة والملفات والبريد والتحويل والمهام */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dataDir, paths, TRIAL } from './config.mjs';
import { createConverter } from './convert.mjs';
import { createJobs } from './jobs.mjs';
import { createMail } from './mail.mjs';
import { createRuntime } from './runtime.mjs';

export const log = (...a) => console.log(new Date().toISOString(), ...a);

/** حساب Gmail المحفوظ بـ set-mail.ps1 (مشفّر بحساب ويندوز)، أو null */
function mailAccount(file) {
  if (!existsSync(file)) { log('mail: not set up, nothing is sent'); return null; }
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$c = Import-Clixml -LiteralPath $env:KMK_MAIL_FILE; @{ user = $c.UserName; pass = $c.GetNetworkCredential().Password } | ConvertTo-Json -Compress'],
    { env: { ...process.env, KMK_MAIL_FILE: file }, encoding: 'utf8', windowsHide: true });
    return { host: 'smtp.gmail.com', port: 465, ...JSON.parse(out) };
  } catch { log('mail: the saved account could not be read, run set-mail.ps1 again'); return null; }
}

export function openPortal() {
  const p = paths(dataDir());
  const converter = createConverter({ tmpDir: p.tmp, log });
  const account = mailAccount(p.mail);
  const rt = createRuntime({ file: p.db, filesDir: p.files, derive: converter.derive, mail: (store, now) => createMail({ store, account, trial: TRIAL, now, log }), log });
  rt.srv.installTriggers(); // صفحة الإعدادات تعرضها مركّبة: jobs.mjs ينفّذها
  const jobs = createJobs({ rt, mail: rt.mail, converter, log });

  /** يحضّر التحويل الذي سيحتاجه الطلب (لمن له جلسة صالحة)، قبل تنفيذه */
  async function prepare(req) {
    if (!req || !['cor.file.upload', 'cor.archive.import', 'cor.sign.source'].includes(req.action)) return;
    const { Auth, Files, Db, FILES_OFFICE } = rt.srv;
    const work = rt.job(() => {
      if (!Auth.userFromToken_(req.token)) return null;
      const x = req.payload || {};
      try {
        if (req.action === 'cor.sign.source') {
          const l = Db.get('correspondence', 'Letters', x.id), f = l && l.mainFileId ? Db.get('correspondence', 'LetterFiles', l.mainFileId) : null;
          const ext = f ? Files.extOf_(f.fileName) : '';
          return f && !f.previewFileId && FILES_OFFICE[ext] ? ['pdf', rt.drive.read(f.driveFileId), { ext }] : null;
        }
        const up = Files.decode_(x, Files.DOCS), bytes = Buffer.from(up.bytes.buffer, up.bytes.byteOffset, up.bytes.byteLength);
        if (req.action === 'cor.archive.import') return ['ocr', bytes, { mime: up.mime }];
        return up.convert ? ['pdf', bytes, { ext: up.ext }] : null;
      } catch { return null; } // الطلب نفسه سيعيد رسالة الخطأ
    });
    if (work) await converter.prepare(...work);
  }

  return { rt, jobs, prepare, async close() { jobs.stop(); await converter.close(); rt.close(); } };
}
