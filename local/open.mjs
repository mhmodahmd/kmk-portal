/** يفتح الخادم على مجلد البيانات. الملفات المرفوعة تُحفظ مؤقتاً في trial-files.json (المرحلة 2 تنقلها إلى القرص) */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dataDir, paths } from './config.mjs';
import { createRuntime } from './runtime.mjs';

export function openTrial() {
  const p = paths(dataDir());
  let last = existsSync(p.files) ? readFileSync(p.files, 'utf8') : '';
  const storage = {
    load: () => (last ? { files: {}, props: {}, cache: {}, ...JSON.parse(last) } : null),
    save(state) {
      const next = JSON.stringify({ seq: state.seq, drive: state.drive });
      if (next === last) return;
      writeFileSync(p.files + '.tmp', next);
      renameSync(p.files + '.tmp', p.files);
      last = next;
    }
  };
  return createRuntime({ file: p.db, storage, log: (...a) => console.log(new Date().toISOString(), ...a) });
}
