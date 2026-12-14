/** يفتح البوابة على مجلد البيانات: القاعدة والملفات والبريد والتحويل والمهام */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { backupInBackground } from './backup.mjs';
import { dataDir, loadConfig, paths } from './config.mjs';
import { createConverter } from './convert.mjs';
import { createHealth } from './health.mjs';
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
  } catch { log('mail: the saved account could not be read now, messages wait in the queue'); return { pending: true }; }
}

export function openPortal() {
  const dir = dataDir(), p = paths(dir), config = loadConfig(dir);
  // يضبطه watchdog.ps1 حين يعمل قبل دخول ويندوز
  const signedIn = process.env.KMK_NO_DESKTOP !== '1';
  const converter = createConverter({ tmpDir: p.tmp, enabled: signedIn, log });
  const account = mailAccount(p.mail);
  const rt = createRuntime({ file: p.db, filesDir: p.files, derive: converter.derive, mail: (store, now) => createMail({ store, account, trial: !config.live, now, log }), log });
  rt.srv.installTriggers(); // صفحة الإعدادات تعرضها مركّبة: jobs.mjs ينفّذها
  const health = createHealth({ rt, dir, backupDirs: config.backupDirs, mailProblem: rt.mail.problem });
  const jobs = createJobs({ rt, mail: rt.mail, converter, health, runBackup: () => backupInBackground(dir), log });
  // النسخ الحقيقي في backup.mjs: يعيد هنا نتيجة آخر نسخة (وزر «نسخة الآن» ينتظرها في prepare)
  let manual = null;
  rt.srv.Backup.run_ = () => {
    const last = rt.srv.Backup.status_().last || { day: rt.srv.localDate_(), copied: [], skipped: [], removed: [], folderUrl: '' };
    if (manual) { const e = manual; manual = null; if (e.error) throw rt.srv.appError('تعذّرت النسخة الاحتياطية: ' + e.error); }
    return last;
  };

  /** يحضّر التحويل الذي سيحتاجه الطلب (لمن له جلسة صالحة)، قبل تنفيذه */
  async function prepare(req) {
    if (req && req.action === 'system.backup') {
      if (!rt.job(() => rt.srv.Auth.userFromToken_(req.token))?.isSuperAdmin) return;
      const bad = await jobs.backup().then((r) => r.results.filter((x) => !x.ok).map((x) => x.dir + ': ' + x.error).join(' · '), (e) => e.message);
      manual = { error: bad };
      return;
    }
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

  return { rt, jobs, config, prepare, async close() { await jobs.stop(); await converter.close(); rt.close(); } };
}
