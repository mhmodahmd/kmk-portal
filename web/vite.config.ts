import { defineConfig, loadEnv, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// الخادم الذي تتصل به الواجهة: Google (يحوّل الرد إلى googleusercontent) أو خادم الشركة
function apiOrigins(url = '') {
  if (!/^https:/.test(url)) return '';
  const { origin } = new URL(url);
  return ' ' + origin + (origin === 'https://script.google.com' ? ' https://script.googleusercontent.com' : '');
}

// سياسة أمان المحتوى في نسخة الإنتاج فقط (خادم التطوير يحتاج سكربتات مضمّنة)
const csp = (api: string) => [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'" + api,
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'self'",
  "form-action 'none'"
].join('; ');

function cspPlugin(apiUrl?: string): Plugin {
  return {
    name: 'kmk-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp(apiOrigins(apiUrl))}" />`);
    }
  };
}

/**
 * الملفات المساعدة لـ pdf.js (lib/pdf.ts): فك الصور الممسوحة ضوئياً، والخطوط غير المضمّنة. تُنسخ مع البناء كما هي بأسمائها
 * تحت assets/pdfjs-<الإصدار>/، ويحمّل المتصفح منها ما يحتاجه الملف المفتوح فقط.
 */
function pdfAssets(): Plugin {
  const root = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url));
  const prefix = `assets/pdfjs-${JSON.parse(readFileSync(root + 'package.json', 'utf8')).version}/`;
  const files = new Set(['cmaps', 'iccs', 'standard_fonts', 'wasm'].flatMap((d) => readdirSync(root + d).map((f) => `${d}/${f}`)).filter((f) => !f.includes('quickjs')));
  return {
    name: 'kmk-pdf-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url || '').split('?')[0], at = path.indexOf('/' + prefix), rel = path.slice(at + 1 + prefix.length);
        if (at < 0) return next();
        if (!files.has(rel)) { res.statusCode = 404; return res.end(); }
        res.setHeader('Content-Type', rel.endsWith('.wasm') ? 'application/wasm' : rel.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        res.end(readFileSync(root + rel));
      });
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: prefix + f, source: readFileSync(root + f) });
    }
  };
}

// GitHub Pages يخدم المشروع تحت /kmk-portal/
export default defineConfig(({ command, mode }) => {
  // نسخة الإنتاج بلا عنوان خادم ستعمل بالخادم الوهمي: نوقف البناء بدل نشرها بالخطأ
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (command === 'build' && mode === 'production' && (!env.VITE_API_URL || env.VITE_API_URL === 'mock')) {
    throw new Error('VITE_API_URL is missing: set the API_URL repository variable before building for production.');
  }
  return config(env.VITE_API_URL);
});

const config = (apiUrl?: string) => ({
  base: '/kmk-portal/',
  plugins: [react(), tailwindcss(), cspPlugin(apiUrl), pdfAssets()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 600
  }
}) satisfies UserConfig;
