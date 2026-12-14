/** إعدادات الخادم المحلي من متغيرات البيئة */
import { mkdirSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = realpathSync(fileURLToPath(new URL('..', import.meta.url)));

/** مجلد البيانات: إلزامي وخارج المستودع (المستودع عام) */
export function dataDir() {
  const dir = process.env.KMK_DATA_DIR;
  if (!dir || !isAbsolute(dir)) throw new Error('KMK_DATA_DIR must be set to an absolute folder path.');
  mkdirSync(dir, { recursive: true });
  const real = realpathSync(dir);
  const rel = relative(REPO, real);
  if (!rel || (!rel.startsWith('..') && !isAbsolute(rel))) throw new Error('KMK_DATA_DIR must be outside the repository (the repository is public).');
  return real;
}

export const paths = (dir) => ({ db: join(dir, 'kmk.sqlite'), files: join(dir, 'trial-files.json') });
export const PORT = Number(process.env.KMK_PORT) || 8100;
export const WEB_DIST = join(REPO, 'local', 'dist');
