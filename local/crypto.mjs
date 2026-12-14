/** تشفير النسخ الاحتياطية: AES-256-GCM. الصيغة: "KMK1" + iv(12) + النص المشفّر + tag(16). اسم الملف جزء من التحقق */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const MAGIC = Buffer.from('KMK1');
const check = (hex) => createHash('sha256').update('kmk-key:' + hex).digest('hex').slice(0, 8);

/** يُكتب المفتاح مجموعات من 8 أحرف، وآخر مجموعة للتحقق من النسخ اليدوي */
export function parseKey(text) {
  const s = String(text).toLowerCase().replace(/[^0-9a-f]/g, '');
  if (s.length !== 72 || check(s.slice(0, 64)) !== s.slice(64)) throw new Error('The backup key is not correct. Check that it was copied completely.');
  return Buffer.from(s.slice(0, 64), 'hex');
}
export function newKeyText() {
  const hex = randomBytes(32).toString('hex');
  return (hex + check(hex)).match(/.{8}/g).join('-');
}
/** مفتاح هذا الجهاز، ويُنشأ أول مرة */
export function loadKey(file) {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, newKeyText() + '\n', { flag: 'wx' });
  }
  return parseKey(readFileSync(file, 'utf8'));
}

export function seal(key, name, data) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(name, 'utf8'));
  return Buffer.concat([MAGIC, iv, c.update(data), c.final(), c.getAuthTag()]);
}
export function unseal(key, name, box) {
  if (box.length < 32 || !box.subarray(0, 4).equals(MAGIC)) throw new Error(name + ': not a KMK backup file');
  const d = createDecipheriv('aes-256-gcm', key, box.subarray(4, 16));
  d.setAAD(Buffer.from(name, 'utf8'));
  d.setAuthTag(box.subarray(box.length - 16));
  try { return Buffer.concat([d.update(box.subarray(16, box.length - 16)), d.final()]); } catch { throw new Error(name + ': wrong key or damaged file'); }
}
