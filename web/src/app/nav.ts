import { useMemo, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { IS_EN, tr } from '../lib/i18n';
import type { Roles, User } from '../lib/types';
import type { IconName } from '../ui/Icon';
import { useAuth } from './auth';

/**
 * خريطة التنقل: مصدر واحد للقائمة الجانبية ومسار الصفحة والبحث السريع والمفضلة.
 * الصلاحية هنا للعرض فقط؛ المسارات تُحمى في App.tsx والبيانات في الخادم.
 */
interface Who { admin: boolean; roles: Roles }
type Can = (w: Who) => boolean;
export interface SubPage { to: string; label: string; can?: Can; words?: string }
export interface NavItem { to: string; label: string; short?: string; icon: IconName; module?: string; superOnly?: boolean; soon?: boolean; words?: string; pages?: SubPage[]; /** اسم صفحة السجل حين لا يُعرف عنوانه بعد */ record?: string }
export interface NavGroup { key: string; label: string; items: NavItem[] }

const has = (m: string, ...r: string[]): Can => ({ admin, roles }) => admin || r.includes(roles[m]);
const admin: Can = (w) => w.admin;
const overview = tr("نظرة عامة"), settings = tr("الإعدادات");

export const NAV: NavGroup[] = [
  { key: 'daily', label: tr("يومي"), items: [
    { to: '/', label: tr("الرئيسية"), icon: 'home', words: 'لوحة dashboard home' },
    { to: '/inbox', label: tr("الموافقات"), icon: 'inbox', words: 'اعتماد طلبات approvals inbox' },
    { to: '/tasks', label: tr("المهام والخطط"), short: tr("المهام"), icon: 'tasks', module: 'tasks', record: tr("تفاصيل المهمة"), words: 'tasks', pages: [
      { to: '/tasks', label: tr("مهامي") }, { to: '/tasks/overview', label: overview }, { to: '/tasks/plans', label: tr("خطط العمل"), words: 'plans' },
      { to: '/tasks/assigned', label: tr("أسندتها") }, { to: '/tasks/watching', label: tr("أتابعها") }, { to: '/tasks/all', label: tr("كل المهام"), can: has('tasks', 'manager') }
    ] }
  ] },
  { key: 'people', label: tr("الموظفون"), items: [
    { to: '/attendance', label: tr("الحضور والانصراف"), short: IS_EN ? 'Attendance' : 'الحضور', icon: 'clock', module: 'attendance', words: 'بصمة دوام attendance', pages: [
      { to: '/attendance', label: tr("تسجيل الحضور"), words: 'بصمة انصراف' }, { to: '/attendance/me', label: tr("سجلي") },
      { to: '/attendance/overview', label: overview, can: has('attendance', 'viewer', 'hr') }, { to: '/attendance/today', label: tr("حضور اليوم"), can: has('attendance', 'viewer', 'hr') },
      { to: '/attendance/records', label: tr("السجل"), can: has('attendance', 'viewer', 'hr') }, { to: '/attendance/report', label: tr("التقرير الشهري"), can: has('attendance', 'viewer', 'hr') },
      { to: '/attendance/corrections', label: tr("التصحيحات") }, { to: '/attendance/settings', label: settings, can: has('attendance', 'hr') }
    ] },
    { to: '/hr', label: tr("الموارد البشرية"), icon: 'users', module: 'hr', words: 'hr', pages: [
      { to: '/hr/overview', label: overview, can: has('hr', 'hr') }, { to: '/hr/me', label: tr("ملفي الوظيفي") }, { to: '/hr/leave', label: tr("إجازاتي"), words: 'اجازة leave' }, { to: '/hr/overtime', label: tr("العمل الإضافي"), words: 'overtime' },
      { to: '/hr/employees', label: tr("الموظفون"), can: has('hr', 'hr'), words: 'دليل employees' }, { to: '/hr/requests', label: tr("كل الطلبات"), can: has('hr', 'hr') }, { to: '/hr/structure', label: tr("الهيكل والإعدادات"), can: has('hr', 'hr') }
    ] }
  ] },
  { key: 'clients', label: tr("العملاء والمراسلات"), items: [
    { to: '/crm', label: tr("إدارة العملاء"), short: tr("العملاء"), icon: 'crm', module: 'crm', words: 'crm clients', pages: [
      { to: '/crm', label: overview }, { to: '/crm/clients', label: tr("العملاء"), words: 'clients' }, { to: '/crm/pipeline', label: tr("المسار"), words: 'pipeline leads' }, { to: '/crm/projects', label: tr("المشاريع"), words: 'projects' }, { to: '/crm/payments', label: tr("الدفعات"), words: 'payments تحصيل' },
      { to: '/crm/proposals', label: tr("العروض"), words: 'proposals' }, { to: '/crm/activities', label: tr("الأنشطة"), words: 'activities' }, { to: '/crm/reports', label: tr("التقارير"), words: 'reports' }
    ] },
    { to: '/correspondence', label: tr("المستندات"), icon: 'documents', module: 'correspondence', record: tr("تفاصيل المستند"), words: 'خطابات مراسلات letters documents', pages: [
      { to: '/correspondence', label: overview }, { to: '/correspondence/in', label: tr("الوارد"), words: 'incoming' }, { to: '/correspondence/out', label: tr("الصادر"), words: 'outgoing' }, { to: '/correspondence/docs', label: tr("كل المستندات") },
      { to: '/correspondence/archive', label: tr("الأرشيف"), words: 'archive' }, { to: '/correspondence/historical', label: tr("الأرشيف التاريخي") }, { to: '/correspondence/report', label: tr("التقرير") }, { to: '/correspondence/settings', label: settings, can: has('correspondence', 'manager') }
    ] }
  ] },
  { key: 'money', label: tr("المالية"), items: [
    { to: '/custody', label: tr("العهد والنثريات"), short: tr("العهدة"), icon: 'wallet', module: 'custody', record: tr("تفاصيل العهدة"), words: 'مصروف custody', pages: [
      { to: '/custody', label: tr("عهدتي") }, { to: '/custody/overview', label: overview, can: has('custody', 'accountant') }, { to: '/custody/all', label: tr("كل العهد"), can: has('custody', 'accountant') },
      { to: '/custody/requests', label: tr("الطلبات") }, { to: '/custody/vouchers', label: tr("السندات"), words: 'vouchers سند قبض صرف' }, { to: '/custody/settings', label: settings, can: admin }
    ] },
    { to: '/lines', label: tr("خطوط الهاتف"), icon: 'smartphone', module: 'lines', words: 'زين فواتير lines', pages: [
      { to: '/lines', label: overview, can: has('lines', 'viewer', 'manager') }, { to: '/lines/list', label: tr("الخطوط"), can: has('lines', 'viewer', 'manager') }, { to: '/lines/bills', label: tr("الفواتير الشهرية"), can: has('lines', 'viewer', 'manager'), words: 'bills' },
      { to: '/lines/arrears', label: tr("المتأخرات"), can: has('lines', 'viewer', 'manager') }, { to: '/lines/me', label: tr("خطّي") }, { to: '/lines/settings', label: settings, can: has('lines', 'manager') }
    ] },
    { to: '/platforms', label: tr("المنصات"), icon: 'platforms', module: 'platforms', words: 'صاد تراث مبيعات platforms', pages: [
      { to: '/platforms', label: overview }, { to: '/platforms/sales', label: tr("المبيعات الشهرية"), words: 'sales' }, { to: '/platforms/centers', label: tr("المراكز") }, { to: '/platforms/campaigns', label: tr("المسابقات والتحديات") }, { to: '/platforms/settings', label: settings, can: has('platforms', 'manager') }
    ] },
    { to: '/subscribers', label: tr("المشتركون"), icon: 'subscribers', module: 'subscribers', words: 'تجديد subscribers', pages: [
      { to: '/subscribers', label: overview }, { to: '/subscribers/followup', label: tr("متابعة التجديد"), can: has('subscribers', 'agent', 'manager') }, { to: '/subscribers/list', label: tr("المشتركون"), can: has('subscribers', 'agent', 'manager') },
      { to: '/subscribers/reports', label: tr("التقارير") }, { to: '/subscribers/settings', label: settings, can: has('subscribers', 'manager') }
    ] },
    { to: '/finance', label: tr("المالية"), icon: 'finance', module: 'finance', soon: true }
  ] },
  { key: 'system', label: tr("إدارة النظام"), items: [
    { to: '/settings/users', label: tr("المستخدمون والأدوار"), icon: 'shield', superOnly: true, words: 'صلاحيات users permissions' },
    { to: '/settings/workflow', label: tr("السلاسل الإجرائية"), icon: 'workflow', superOnly: true, words: 'موافقات workflow' },
    { to: '/settings/company', label: tr("بيانات الشركة"), icon: 'building', superOnly: true, words: 'company' },
    { to: '/settings/audit', label: tr("سجل العمليات"), icon: 'audit', superOnly: true, words: 'audit log' },
    { to: '/settings/crm-import', label: tr("نقل بيانات العملاء"), icon: 'importData', superOnly: true, words: 'import' }
  ] }
];

const PROFILE: NavItem = { to: '/profile', label: tr("ملفي الشخصي"), icon: 'user', words: 'كلمة المرور إشعارات profile' };
const EXTRA: NavItem[] = [PROFILE, { to: '/verify', label: tr("التحقق من توقيع"), icon: 'signature' }, { to: '/chain', label: tr("سلسلة الموافقات"), icon: 'workflow' }];

const allowed = (it: NavItem, w: Who) => (it.superOnly ? w.admin : it.module ? w.admin || !!w.roles[it.module] : true);
export const whoOf = (user: User | null, roles: Roles): Who => ({ admin: !!user?.isSuperAdmin, roles });

export function useNav(): NavGroup[] {
  const { user, roles } = useAuth();
  return useMemo(() => {
    const w = whoOf(user, roles);
    return NAV.map((g) => ({ ...g, items: g.items.filter((it) => allowed(it, w)) })).filter((g) => g.items.length);
  }, [user, roles]);
}

/** كل الصفحات المتاحة للمستخدم مسطّحةً: للبحث السريع والمفضلة */
export interface FlatPage { to: string; label: string; parent: string; icon: IconName; words: string }
export function usePages(): FlatPage[] {
  const { user, roles } = useAuth();
  const nav = useNav();
  return useMemo(() => {
    const w = whoOf(user, roles);
    const out: FlatPage[] = [];
    [...nav.flatMap((g) => g.items), PROFILE].forEach((it) => {
      if (it.soon) return;
      out.push({ to: it.to, label: it.label, parent: '', icon: it.icon, words: it.words || '' });
      (it.pages || []).filter((p) => p.to !== it.to && (!p.can || p.can(w))).forEach((p) => out.push({ to: p.to, label: p.label, parent: it.label, icon: it.icon, words: [it.label, it.words, p.words].filter(Boolean).join(' ') }));
    });
    return out;
  }, [nav, user, roles]);
}

// ───────── مسار الصفحة ─────────
/** عنوان السجل المفتوح (عميل، مهمة…) تضعه صفحته عبر useCrumb */
let crumb = '';
const crumbSubs = new Set<() => void>();
export const crumbStore = { get: () => crumb, set: (v: string) => { if (v !== crumb) { crumb = v; crumbSubs.forEach((f) => f()); } }, sub: (f: () => void) => { crumbSubs.add(f); return () => { crumbSubs.delete(f); }; } };

export interface Crumb { label: string; to?: string }
/** الوحدة ‹ القسم ‹ السجل. آخر عنصر هو الصفحة الحالية بلا رابط */
export function useCrumbs(): { items: Crumb[]; icon: IconName; /** صفحة سجل لا قسم */ record: boolean } {
  const { pathname } = useLocation();
  const record = useSyncExternalStore(crumbStore.sub, crumbStore.get, crumbStore.get);
  return useMemo(() => {
    const all = [...NAV.flatMap((g) => g.items), ...EXTRA];
    const under = (p: string, base: string) => p === base || p.startsWith(base === '/' ? '//' : base + '/');
    const it = all.filter((x) => under(pathname, x.to)).sort((a, b) => b.to.length - a.to.length)[0];
    if (!it) return { items: [], icon: 'home' as IconName, record: false };
    const items: Crumb[] = [{ label: it.label, to: it.to }];
    // أقسام لها صفحات سجلات بمسار مختلف عن القسم نفسه
    const alias = pathname.startsWith('/lines/l/') ? '/lines/list' : pathname.startsWith('/subscribers/s/') ? '/subscribers/list' : pathname;
    const page = (it.pages || []).filter((x) => x.to !== it.to && under(alias, x.to)).sort((a, b) => b.to.length - a.to.length)[0];
    if (page) items.push({ label: page.label, to: page.to });
    const isRecord = pathname !== it.to && pathname !== page?.to;
    if (isRecord) items.push({ label: record || it.record || tr("التفاصيل") });
    delete items[items.length - 1].to;
    return { items, icon: it.icon, record: isRecord };
  }, [pathname, record]);
}

// ───────── تفضيلات التنقل على هذا الجهاز ─────────
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* لا تخزين */ } };
/** collapsed: طي القائمة على الشاشات الواسعة. midOpen: توسيعها على 1024–1279 حيث تُطوى تلقائياً لتتسع الجداول */
export interface NavPrefs { collapsed: boolean; midOpen: boolean; closed: string[]; pins: string[]; visits: Record<string, number>; recent: { to: string; label: string; parent: string }[] }
const DEFAULTS: NavPrefs = { collapsed: false, midOpen: false, closed: ['system'], pins: [], visits: {}, recent: [] };
const PREFS = 'kmk.nav.';
let prefsUser = '', prefs: NavPrefs = DEFAULTS;
const prefSubs = new Set<() => void>();
export const MAX_PINS = 8;

/** تفضيلات القائمة لكل مستخدم على هذا الجهاز: الطي، المجموعات المغلقة، المفضلة، الأكثر استخداماً */
export function useNavPrefs(): [NavPrefs, (p: Partial<NavPrefs> | ((v: NavPrefs) => Partial<NavPrefs>)) => void] {
  const { user } = useAuth();
  const uid = user?.id || '';
  if (uid !== prefsUser) { prefsUser = uid; prefs = { ...DEFAULTS, ...read<Partial<NavPrefs>>(PREFS + uid, {}) }; }
  const value = useSyncExternalStore((f) => { prefSubs.add(f); return () => { prefSubs.delete(f); }; }, () => prefs, () => prefs);
  return [value, setPrefs];
}
function setPrefs(p: Partial<NavPrefs> | ((v: NavPrefs) => Partial<NavPrefs>)) {
  prefs = { ...prefs, ...(typeof p === 'function' ? p(prefs) : p) };
  write(PREFS + prefsUser, prefs);
  prefSubs.forEach((f) => f());
}
