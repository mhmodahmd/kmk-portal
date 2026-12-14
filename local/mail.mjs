/**
 * بريد البوابة: MailApp.sendEmail تضع الرسالة في جدول _outbox ضمن معاملة الطلب، ثم تُرسل في الخلفية عبر Gmail.
 * بعد الإرسال (أو الفشل النهائي) يُمسح العنوان والنص، ويبقى الوقت والحالة فقط.
 */
import { sendMail } from './smtp.mjs';

const DAILY = 400; // حد Gmail العادي 500 رسالة في اليوم
const TRIES = 4;

/** account: الحساب، أو { pending: true } إن كان محفوظاً ولا يُقرأ الآن (قبل دخول ويندوز): تُصفّ الرسائل وتُرسل لاحقاً */
export function createMail({ store, account, trial, now = Date.now, log = console.log, send = sendMail }) {
  store.sql.exec(`CREATE TABLE IF NOT EXISTS _outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT, msg TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'wait', tries INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL, at INTEGER NOT NULL, error TEXT NOT NULL DEFAULT '')`);
  const today = () => store.stmt("SELECT COUNT(*) AS n FROM _outbox WHERE at > ? AND state <> 'failed'").get(now() - 86400000).n;
  let busy = false;

  return {
    MailApp: {
      getRemainingDailyQuota() {
        if (!account) throw new Error('mail is not set up');
        return Math.max(0, DAILY - today());
      },
      sendEmail(o) {
        if (!account) throw new Error('mail is not set up');
        const m = { to: o.to, name: o.name || '', subject: o.subject, body: o.body, html: o.htmlBody || '' };
        store.stmt('INSERT INTO _outbox (msg, next_at, at) VALUES (?, ?, ?)').run(JSON.stringify(m), now(), now());
      }
    },
    /** يرسل ما حان وقته، واحدة بعد الأخرى */
    async flush() {
      if (busy || !account || account.pending) return 0;
      busy = true;
      let n = 0;
      try {
        for (let i = 0; i < 20; i++) {
          const r = store.stmt("SELECT * FROM _outbox WHERE state = 'wait' AND next_at <= ? ORDER BY id LIMIT 1").get(now());
          if (!r) break;
          const end = (state, error) => store.stmt("UPDATE _outbox SET state = ?, error = ?, msg = '' WHERE id = ?").run(state, error, r.id);
          try {
            const m = JSON.parse(r.msg);
            // النسخة التجريبية لا ترسل إلى أحد غير صاحب الحساب
            if (trial) { m.subject = '[تجربة] ' + m.subject; m.to = account.user; }
            await send(account, m);
            end('sent', '');
            n++;
          } catch (e) {
            log('mail #' + r.id + ' failed: ' + e.message);
            if (e.permanent || r.tries + 1 >= TRIES) end('failed', e.message);
            else store.stmt('UPDATE _outbox SET tries = tries + 1, next_at = ?, error = ? WHERE id = ?').run(now() + 60_000 * 5 ** r.tries, e.message, r.id);
            if (e.auth) break; // كلمة مرور التطبيق مرفوضة: لا فائدة من البقية الآن
          }
        }
        store.stmt('DELETE FROM _outbox WHERE state <> ? AND at < ?').run('wait', now() - 60 * 86400000);
      } finally { busy = false; }
      return n;
    },
    /** سبب توقف البريد، أو '' */
    problem() {
      const r = store.stmt("SELECT error, at FROM _outbox WHERE (state = 'failed' AND at > ?) OR (state = 'wait' AND at < ?) ORDER BY id DESC LIMIT 1").get(now() - 86400000, now() - 6 * 3600000);
      return account && r ? (r.error || 'رسائل تنتظر منذ أكثر من 6 ساعات').slice(0, 150) : '';
    },
    status: () => Object.fromEntries(store.stmt('SELECT state, COUNT(*) AS n FROM _outbox GROUP BY state').all().map((r) => [r.state, r.n]))
  };
}
