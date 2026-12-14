import { defineConfig, loadEnv, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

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
  'font-src https://fonts.gstatic.com',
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
  plugins: [react(), tailwindcss(), cspPlugin(apiUrl)],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 600
  }
}) satisfies UserConfig;
