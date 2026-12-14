/** خادم محلي مؤقت للاختبارات: قاعدة في الذاكرة، وملفات في مجلد مؤقت، وتحويل وهمي كما في المحاكي */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRuntime } from './runtime.mjs';

const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
const dir = mkdtempSync(join(tmpdir(), 'kmk-files-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

export function createTestRuntime(opts = {}) {
  const rt = createRuntime({ file: ':memory:', filesDir: dir, testDrive: true, derive: (what, bytes) => (what === 'ocr' ? bytes : Buffer.from(PDF)), ...opts });
  rt.gas.state.driveLimit = 15 * 1024 ** 3;
  rt.gas.state.driveTextOf = (buf) => buf.toString('utf8');
  return rt;
}
