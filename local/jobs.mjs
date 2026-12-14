/**
 * المهام الزمنية (بدل مشغّلات Apps Script) وإكمال ما تعذّر تحويله.
 * آخر تشغيل محفوظ في _jobs، فما فات والجهاز مطفأ يُنفَّذ عند تشغيله.
 */
const MIN = 60_000, KW = 3 * 3600_000;
const OFFICE = /\.(docx?|xlsx?|pptx?|txt|csv)$/i;
const MAX_TRIES = 5;

export function createJobs({ rt, mail, converter, health, runBackup, now = Date.now, log = console.log }) {
  const { store, srv, drive } = rt;
  store.sql.exec(`CREATE TABLE IF NOT EXISTS _jobs (name TEXT PRIMARY KEY, last INTEGER NOT NULL, ok INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS _tries (key TEXT PRIMARY KEY, n INTEGER NOT NULL, next_at INTEGER NOT NULL) WITHOUT ROWID`);
  const last = (name) => store.stmt('SELECT last FROM _jobs WHERE name = ?').get(name)?.last || 0;
  const mark = (name, ok) => store.stmt('INSERT INTO _jobs (name, last, ok) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET last = excluded.last, ok = excluded.ok').run(name, now(), ok ? 1 : 0);

  const every = (ms) => (t) => now() - t >= ms;
  /** بعد الساعة h بتوقيت الكويت، مرة في اليوم */
  const daily = (h) => (t) => { const at = Math.floor((now() + KW) / 86400_000) * 86400_000 - KW + h * 3600_000; return now() >= at && t < at; };

  const list = [
    ['processMailQueue', every(MIN), () => srv.processMailQueue()],
    ['subscriberReminders', every(60 * MIN), () => srv.subscriberReminders()],
    ['dailyMaintenance', daily(3), () => srv.dailyMaintenance()],
    ['purgeTrash', daily(4), () => drive.purge()]
  ];

  /** ينفّذ ما حان وقته. يعيد أسماء ما نُفّذ */
  function tick() {
    const ran = [];
    for (const [name, due, fn] of list) {
      if (!due(last(name))) continue;
      let ok = true;
      try { rt.job(fn); } catch (e) { ok = false; log('job ' + name + ' failed: ' + (e.stack || e)); }
      mark(name, ok);
      ran.push(name);
    }
    return ran;
  }

  // ───────── معاينات ونصوص لم تُحضَّر وقت الرفع ─────────
  const ready = (key) => { const t = store.stmt('SELECT n, next_at FROM _tries WHERE key = ?').get(key); return !t || (t.n < MAX_TRIES && t.next_at <= now()); };
  const tried = (key, ok) => (ok ? store.stmt('DELETE FROM _tries WHERE key = ?').run(key)
    : store.stmt('INSERT INTO _tries (key, n, next_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET n = n + 1, next_at = excluded.next_at').run(key, now() + 30 * MIN));

  /** أول عمل ناقص، أو null */
  function nextMissing() {
    const { Db } = srv;
    const letters = new Map(Db.view('correspondence', 'Letters').map((l) => [l.id, l]));
    for (const f of Db.view('correspondence', 'LetterFiles')) {
      const l = letters.get(f.letterId);
      if (!l) continue;
      if (!f.previewFileId && OFFICE.test(f.fileName) && drive.info(f.driveFileId) && ready('pdf:' + f.id)) return { what: 'pdf', f, l };
      if (l.historical && f.role === 'main' && !f.ocrDocId && drive.info(f.driveFileId) && ready('ocr:' + f.id)) return { what: 'ocr', f, l };
      // فهرس البحث في نص الملفات العادية: الـ PDF والصور، ومعاينات Office
      const id = f.previewFileId || (f.ocrDocId ? '' : f.driveFileId), info = id && drive.info(id);
      if (info && info.text === null && /^(application\/pdf|image\/)/.test(info.mime) && ready('text:' + id)) return { what: 'text', f, l, id, info };
    }
    return null;
  }

  let busy = false;
  async function backfill(max = 5) {
    if (busy || !converter.enabled || !converter.idle()) return 0;
    busy = true;
    let n = 0;
    try {
      for (; n < max; n++) {
        const m = rt.job(nextMissing);
        if (!m) break;
        const { f, l } = m, key = m.what + ':' + (m.id || f.id), src = m.id || f.driveFileId;
        const bytes = drive.read(src), ext = srv.Files.extOf_(f.fileName);
        const out = await converter.prepare(m.what === 'pdf' ? 'pdf' : 'ocr', bytes, { ext, mime: m.info ? m.info.mime : f.mimeType });
        const ok = !!out && rt.job(() => {
          const { Db, Files } = srv;
          const cur = Db.get('correspondence', 'LetterFiles', f.id);
          if (!cur) return true; // حُذف أثناء التحويل
          if (m.what === 'text') { drive.setText(src, out.toString('utf8')); return true; }
          const folder = Files.folder_('', ['المراسلات', (l.date || l.createdAt).slice(0, 4)]);
          if (m.what === 'pdf') {
            const id = cur.previewFileId || Files.preview_(f.driveFileId, srv.FILES_OFFICE[ext].convert, folder, f.fileName);
            if (id) Db.update('correspondence', 'LetterFiles', f.id, { previewFileId: id });
            return !!id;
          }
          const o = Files.ocr_(f.driveFileId, folder, f.fileName);
          if (!o) return false;
          Db.update('correspondence', 'LetterFiles', f.id, { ocrDocId: o.docId });
          Db.update('correspondence', 'Letters', l.id, { ocrText: o.text.slice(0, 2000) });
          return true;
        });
        tried(key, ok);
      }
    } catch (e) { log('backfill failed: ' + (e.stack || e)); } finally { busy = false; }
    return n;
  }

  // ───────── النسخ الاحتياطي ─────────
  let running = null;
  /** نسخة الآن (نسخة واحدة في كل وقت). تعيد النتيجة */
  function backup() {
    if (!running) {
      running = runBackup().then((r) => {
        health.record(r.name, r.results);
        r.results.forEach((x) => log('backup ' + (x.ok ? 'OK' : 'FAILED') + ' ' + x.dir + ' ' + (x.ok ? `${r.name}, ${x.files} files (${x.newFiles} new)${x.error ? ' · ' + x.error : ''}` : x.error) + (x.warning ? ' · ' + x.warning : '')));
        return r;
      }, (e) => { health.record('', health.dirs.map((dir) => ({ dir, ok: false, error: e.message }))); log('backup FAILED ' + e.message); throw e; }).finally(() => { running = null; });
    }
    return running;
  }

  let timers = [];
  return {
    tick, backfill, backup,
    start() {
      const guard = (p) => p.catch((e) => log('background: ' + (e.stack || e)));
      const beat = () => { try { tick(); } catch (e) { log('jobs: ' + (e.stack || e)); } guard(mail.flush()); };
      beat();
      timers = [setInterval(beat, 15_000), setInterval(() => guard(backfill()), MIN),
        setInterval(() => { if (health.backupDue()) backup().catch(() => {}); }, 2 * MIN),
        setInterval(() => { try { health.alert(); } catch (e) { log('health: ' + (e.stack || e)); } }, 30 * MIN)];
    },
    async stop() { timers.forEach(clearInterval); if (running) await running.catch(() => {}); }
  };
}
