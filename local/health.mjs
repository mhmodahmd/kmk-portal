/** فحص دوري لسلامة الخادم. كل مشكلة تصل مدير النظام إشعاراً في البوابة (وبالبريد إن كان مفعّلاً) مرة في اليوم */
import { statfsSync } from 'node:fs';

const HOUR = 3600_000, GB = 1024 ** 3;
const day = (ms) => new Date(ms + 3 * HOUR).toISOString().slice(0, 10);

export function createHealth({ rt, dir, backupDirs, mailProblem = () => '', now = Date.now, free = () => { const s = statfsSync(dir); return s.bavail * s.bsize; } }) {
  const { store, srv } = rt;
  store.sql.exec('CREATE TABLE IF NOT EXISTS _backups (dir TEXT PRIMARY KEY, good INTEGER NOT NULL DEFAULT 0, tried INTEGER NOT NULL, error TEXT NOT NULL DEFAULT \'\', name TEXT NOT NULL DEFAULT \'\') WITHOUT ROWID');

  function problems() {
    const out = [];
    backupDirs.forEach((d) => {
      const r = store.stmt('SELECT * FROM _backups WHERE dir = ?').get(d);
      if (r && now() - Math.max(r.good, 0) > 26 * HOUR) {
        out.push({ key: 'backup:' + d, title: 'النسخة الاحتياطية متوقفة', detail: (r.good ? 'آخر نسخة ناجحة ' + day(r.good) : 'لم تنجح أي نسخة بعد') + ' · ' + d + (r.error ? ' · ' + r.error : '') });
      }
    });
    const lost = backupDirs.map((d) => store.stmt('SELECT * FROM _backups WHERE dir = ?').get(d)).find((r) => r && r.error && r.good === r.tried);
    if (lost) out.push({ key: 'files', title: 'ملفات مرفوعة مفقودة من الجهاز', detail: lost.error });
    if (!backupDirs.length) out.push({ key: 'backup:none', title: 'لا يوجد مكان للنسخ الاحتياطي', detail: 'أضف مكاناً في إعدادات الخادم.' });
    const left = free();
    if (left < 10 * GB) out.push({ key: 'disk', title: 'القرص يقترب من الامتلاء', detail: 'المتبقي ' + Math.round(left / GB) + ' جيجابايت.' });
    const m = mailProblem();
    if (m) out.push({ key: 'mail', title: 'البريد لا يُرسل', detail: m });
    store.stmt('SELECT name FROM _jobs WHERE ok = 0').all().forEach((j) => out.push({ key: 'job:' + j.name, title: 'مهمة تلقائية فشلت', detail: j.name }));
    return out;
  }

  return {
    dirs: backupDirs,
    problems,
    /** يحفظ نتيجة نسخة (results من backup.mjs) */
    record(name, results) {
      results.forEach((r) => store.stmt(`INSERT INTO _backups (dir, good, tried, error, name) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(dir) DO UPDATE SET good = MAX(good, excluded.good), tried = excluded.tried, error = excluded.error, name = CASE WHEN excluded.good > 0 THEN excluded.name ELSE name END`)
        .run(r.dir, r.ok ? now() : 0, now(), r.error, r.ok ? name : ''));
      if (results.some((r) => r.ok)) {
        const out = { at: new Date(now()).toISOString(), day: day(now()), copied: results.filter((r) => r.ok).map((r) => r.dir), skipped: [], failed: results.filter((r) => !r.ok).map((r) => r.dir), removed: [], folderUrl: '' };
        rt.gas.globals.PropertiesService.getScriptProperties().setProperty('BACKUP_LAST', JSON.stringify(out));
      }
    },
    /** هل حان وقت النسخة؟ يومياً بعد 3 فجراً، والمكان الفاشل يُعاد كل ساعة */
    backupDue() {
      return backupDirs.some((d) => {
        const r = store.stmt('SELECT * FROM _backups WHERE dir = ?').get(d);
        const at = Math.floor((now() + 3 * HOUR) / (24 * HOUR)) * 24 * HOUR; // 3 فجراً بالكويت = منتصف الليل UTC لليوم المحلي
        const slot = now() >= at ? at : at - 24 * HOUR;
        return !r || (r.good < slot && now() - r.tried >= HOUR);
      });
    },
    alert() {
      const list = problems();
      if (!list.length) return 0;
      return rt.job(() => {
        const admins = srv.Db.view('core', 'Users').filter((u) => u.active && u.isSuperAdmin);
        const items = admins.flatMap((u) => list.map((p) => ({ userId: u.id, kind: 'event', module: 'system', title: p.title, detail: p.detail, link: '/settings/company', refKey: 'health:' + p.key + ':' + day(now()) })));
        return items.length ? srv.Notify.push_(null, items).length : 0;
      });
    }
  };
}
