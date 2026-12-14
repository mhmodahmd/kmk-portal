/**
 * إعدادات الخادم المحلي. KMK_DATA_DIR (إلزامي) يحدد مجلد البيانات، وبقية الإعدادات في config.json داخله:
 * { "port": 8100, "live": false, "backupDirs": ["..."], "publicHost": "", "webOrigin": "" }
 */
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
export const WEB_DIST = join(CODE, 'local', 'dist');

/** مجلد البيانات: إلزامي وخارج مجلد الكود (المستودع عام) */
export function dataDir() {
  const dir = process.env.KMK_DATA_DIR;
  if (!dir || !isAbsolute(dir)) throw new Error('KMK_DATA_DIR must be set to an absolute folder path.');
  const outside = (p) => { const rel = relative(CODE, p); return rel && (rel.startsWith('..') || isAbsolute(rel)); };
  if (!outside(dir)) throw new Error('KMK_DATA_DIR must be outside the repository (the repository is public).');
  mkdirSync(dir, { recursive: true });
  const real = realpathSync(dir);
  if (!outside(real)) throw new Error('KMK_DATA_DIR must be outside the repository (the repository is public).');
  return real;
}

export const paths = (dir) => ({
  db: join(dir, 'kmk.sqlite'), files: join(dir, 'files'), tmp: join(dir, 'tmp'),
  mail: join(dir, 'secrets', 'mail.xml'), backupKey: join(dir, 'secrets', 'backup-key.txt')
});

export function loadConfig(dir) {
  const file = join(dir, 'config.json');
  const c = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) : {};
  return {
    port: Number(process.env.KMK_PORT) || c.port || 8100,
    /** النسخة الرسمية تُفعَّل صراحة. بدونها البريد لا يخرج إلا إلى صاحب الحساب */
    live: c.live === true,
    backupDirs: Array.isArray(c.backupDirs) ? c.backupDirs : [],
    /** اسم النفق العام (مع المنفذ إن وُجد)، ومصدر الواجهة على GitHub Pages */
    publicHost: c.publicHost || '', webOrigin: c.webOrigin || ''
  };
}
