/**
 * خادم التطوير المحلي (npm run dev:mock): يشغّل كود server/ الحقيقي داخل المتصفح
 * عبر محاكي خدمات Apps Script، فتُختبر الواجهة على نفس منطق الخادم تماماً.
 * البيانات تُحفظ في متصفح المطوّر فقط. لا يدخل هذا الملف في نسخة الإنتاج.
 */
import { createGas, loadServer, type Gas, type LoadedServer } from '../../../server/test/gas-emulator.js';
import { seedCompany } from '../../../server/test/seed.js';
import './mock-device';

const files = import.meta.glob(['../../../server/core/*.js', '../../../server/modules/**/*.js'], {
  query: '?raw', import: 'default', eager: true
}) as Record<string, string>;

const KEY = 'kmk.mockgas';
const storage = {
  load() { try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch { return null; } },
  save(state: unknown) { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* المساحة ممتلئة */ } }
};

let instance: { gas: Gas; srv: LoadedServer } | null = null;
function server() {
  if (!instance) {
    const gas = createGas({ storage });
    const sources = Object.entries(files).map(([path, code]) => ({ path: path.replace('../../../server/', ''), code }));
    instance = { gas, srv: loadServer(sources, gas.globals) };
  }
  return instance;
}

type Req = { action: string; token: string; payload: unknown; v?: string };

export async function mockHandle(req: Req) {
  await new Promise((r) => setTimeout(r, 150 + Math.random() * 200));
  const { gas, srv } = server();
  const res = srv.Router.handle(JSON.parse(JSON.stringify(req)));
  gas.flush();
  return JSON.parse(JSON.stringify(res));
}

/**
 * بيانات تجريبية لشركة صغيرة. من وحدة تحكم المتصفح: await kmkSeed()
 * المدير: admin / admin1234 · الموظفون: sara, ahmad, huda بكلمة المرور pass12345
 */
async function seed() {
  const call = async (action: string, payload: unknown = {}, token = '') => {
    const r = await mockHandle({ action, payload, token, v: '9.9.9' });
    if (!r.ok) throw new Error(action + ': ' + r.error.message);
    return r.data;
  };
  const status = await call('system.status');
  if (!status.needsSetup) throw new Error('توجد بيانات مسبقاً. امسح localStorage أولاً: localStorage.removeItem("' + KEY + '")');
  return seedCompany(call);
}

(globalThis as unknown as { kmkSeed: typeof seed }).kmkSeed = seed;
