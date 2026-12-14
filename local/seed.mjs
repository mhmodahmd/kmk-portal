/** يملأ النسخة التجريبية ببيانات وهمية إن كانت فارغة: node local/seed.mjs */
import { seedCompany } from '../server/test/seed.js';
import { openTrial } from './open.mjs';

const rt = openTrial();
const call = async (action, payload = {}, token = '') => {
  const r = rt.handle({ action, payload, token, v: '9.9.9' });
  if (!r.ok) throw new Error(action + ': ' + r.error.message);
  return JSON.parse(JSON.stringify(r.data));
};
try {
  if ((await call('system.status')).needsSetup) console.log(await seedCompany(call));
  else console.log('البيانات موجودة من قبل، لم يتغير شيء.');
} finally { rt.close(); }
