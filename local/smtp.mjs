/** مرسل SMTP صغير عبر TLS (Gmail: smtp.gmail.com:465) بلا مكتبات. رسالة واحدة لكل اتصال */
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

const oneLine = (s) => String(s ?? '').replace(/[\r\n\0]+/g, ' ').trim();
/** ترويسة قد تحوي عربية: كلمات RFC 2047 لا تتجاوز 75 حرفاً ولا تقطع حرفاً */
function word(s) {
  s = oneLine(s);
  if (/^[\x20-\x7e]*$/.test(s)) return s.replace(/["\\]/g, '');
  const parts = [];
  let cur = '';
  for (const ch of s) { if (Buffer.byteLength(cur + ch) > 42) { parts.push(cur); cur = ''; } cur += ch; }
  parts.push(cur);
  return parts.map((p) => '=?UTF-8?B?' + Buffer.from(p).toString('base64') + '?=').join('\r\n ');
}
const b64 = (s) => Buffer.from(String(s ?? ''), 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n');

export function address(s) {
  const v = oneLine(s);
  if (!/^[^\s<>@,;"]+@[^\s<>@,;"]+$/.test(v)) throw Object.assign(new Error('Invalid email address'), { permanent: true });
  return v;
}

export function buildMessage({ from, name, to, subject, body, html }) {
  const boundary = 'kmk-' + randomUUID();
  const head = [`From: ${name ? (/^=\?/.test(word(name)) ? word(name) : `"${word(name)}"`) + ' ' : ''}<${from}>`, `To: <${to}>`, `Subject: ${word(subject)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomUUID()}@${from.split('@')[1]}>`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${boundary}"`];
  const part = (type, text) => `--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(text)}\r\n`;
  return head.join('\r\n') + '\r\n\r\n' + part('text/plain', body) + (html ? part('text/html', html) : '') + `--${boundary}--\r\n`;
}

/**
 * يرسل رسالة. الخطأ يحمل permanent (لا تُعد المحاولة: رُفض نهائياً أو لا نعرف هل وصلت).
 * secure=false للاختبار على الجهاز نفسه فقط.
 */
export async function sendMail({ host, port, user, pass, secure = true }, msg) {
  if (!secure && host !== '127.0.0.1') throw new Error('SMTP without TLS is for local tests only');
  const from = address(user), to = address(msg.to), data = buildMessage({ ...msg, from, to });
  const sock = secure ? tls.connect({ host, port, servername: host, minVersion: 'TLSv1.2' }) : net.connect({ host, port });
  sock.setEncoding('utf8').setTimeout(30_000);
  let buf = '', sent = false, waiter = null, failed = null;
  const fail = (e) => { failed = failed || e; if (waiter) { waiter.reject(failed); waiter = null; } };
  const pump = () => {
    const m = /^(?:\d{3}-[^\n]*\n)*(\d{3}) ?[^\n]*\n/.exec(buf);
    if (!m || !waiter) return;
    buf = buf.slice(m[0].length);
    const w = waiter;
    waiter = null;
    w.resolve({ code: Number(m[1]), text: m[0].trim() });
  };
  sock.on('data', (d) => { buf += d; pump(); });
  sock.on('timeout', () => { fail(new Error('SMTP timeout')); sock.destroy(); });
  sock.on('error', fail);
  sock.on('close', () => fail(new Error('SMTP connection closed')));
  const step = async (line, want) => {
    if (failed) throw failed;
    const reply = new Promise((resolve, reject) => { waiter = { resolve, reject }; });
    if (line !== null) sock.write(line + '\r\n');
    pump();
    const r = await reply;
    if (r.code !== want) throw Object.assign(new Error('SMTP ' + r.text.slice(0, 200)), { permanent: r.code >= 500 && r.code !== 535 && r.code !== 534, auth: r.code === 535 || r.code === 534 });
  };
  try {
    await step(null, 220);
    await step('EHLO kmk-one', 250);
    await step('AUTH PLAIN ' + Buffer.from(`\0${user}\0${pass}`).toString('base64'), 235);
    await step(`MAIL FROM:<${from}>`, 250);
    await step(`RCPT TO:<${to}>`, 250);
    await step('DATA', 354);
    sent = true;
    await step(data.replace(/^\./gm, '..') + '.', 250);
    sock.write('QUIT\r\n');
  } catch (e) {
    // انقطع بعد إرسال النص وقبل الرد: قد تكون وصلت، فلا نكررها على المستلم
    if (sent && !/^SMTP \d/.test(e.message)) e.permanent = true;
    throw e;
  } finally { sock.end(); sock.unref(); }
}
