import { IS_EN, setLang, tr } from '../lib/i18n';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { HomeSummary } from '../lib/types';
import { useMedia } from '../lib/useMedia';
import { useTheme } from '../lib/theme';
import { useAuth } from './auth';
import { Icon, type IconName } from '../ui/Icon';
import { Avatar } from '../ui/Display';
import { IconButton } from '../ui/Button';
import { Menu } from '../ui/Menu';
import { SideTooltip } from '../ui/Tooltip';
import { useToast } from '../ui/Overlay';
import { cx } from '../ui/cx';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { NotificationBell } from './Notifications';
import { CommandPalette, Kbd } from './CommandPalette';
import { QuickCreateProvider, useQuickActions } from './QuickCreate';
import { MAX_PINS, useCrumbs, useNav, useNavPrefs, usePages, type NavItem } from './nav';
import { useScrollMemory } from './useScrollMemory';

const BASE = import.meta.env.BASE_URL;

export function useSummary() {
  return useQuery({ queryKey: ['home.summary'], queryFn: () => api<HomeSummary>('home.summary'), staleTime: 30_000 });
}

const count = (n: number) => (n > 99 ? '99+' : String(n));
const row = 'group flex h-11 items-center gap-3 rounded-lg px-3 text-[14px] no-underline transition-colors lg:h-9';
const rowState = (on: boolean) => (on ? 'bg-side-active font-semibold text-white' : 'font-medium text-side-fg hover:bg-side-active/60 hover:text-white');

/** القائمة الجانبية: المفضلة، ثم المجموعات القابلة للطي. المطوية تعرض الأيقونات مع تلميح بالاسم */
function Sidebar({ mini, onNavigate, onToggle }: { mini?: boolean; onNavigate?: () => void; onToggle?: () => void }) {
  const groups = useNav();
  const pages = usePages();
  const [prefs, setPrefs] = useNavPrefs();
  const { pathname } = useLocation();
  const inbox = useSummary().data?.inboxCount || 0;
  const under = (to: string) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(to + '/'));
  const pins = prefs.pins.map((to) => pages.find((p) => p.to === to)).filter((p): p is NonNullable<typeof p> => !!p);
  const toggle = (k: string) => setPrefs((p) => ({ closed: p.closed.includes(k) ? p.closed.filter((x) => x !== k) : [...p.closed, k] }));

  const link = (it: NavItem) => (
    <SideTooltip key={it.to} label={it.label} disabled={!mini}>
      <NavLink to={it.to} end={it.to === '/'} onClick={onNavigate} aria-label={mini ? it.label + (it.to === '/inbox' && inbox ? ` (${inbox})` : '') : undefined}
        className={({ isActive }) => cx(row, 'relative', mini && 'justify-center px-0', rowState(isActive), isActive && 'before:absolute before:inset-y-2 before:-start-2 before:w-[3px] before:rounded-full before:bg-brand')}>
        <Icon name={it.icon} size={19} className="shrink-0" />
        {!mini && <span className="min-w-0 flex-1 truncate">{it.label}</span>}
        {it.to === '/inbox' && inbox > 0 && (mini
          ? <span className="absolute end-2 top-1 h-2 w-2 rounded-full bg-brand ring-2 ring-side" />
          : <span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-badge px-1.5 text-[12px] font-semibold text-white">{count(inbox)}</span>)}
        {it.soon && !mini && <span className="text-[12px] text-side-muted">{tr("قريباً")}</span>}
      </NavLink>
    </SideTooltip>
  );

  return (
    <nav aria-label={tr("القائمة الرئيسية")} className="on-dark flex h-full flex-col bg-side text-side-fg">
      <Link to="/" onClick={onNavigate} aria-label={tr("الرئيسية")} className={cx('flex h-14 shrink-0 items-center', mini ? 'justify-center' : 'px-5')}>
        {mini ? <img src={BASE + 'icon-192.png'} alt="" className="h-8 w-8 rounded-lg" /> : <img src={BASE + 'logo-one-on-dark.svg'} alt="KMK One" className="h-6 w-auto" />}
      </Link>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden px-2 pb-3 pt-1 [scrollbar-color:var(--c-side-active)_transparent] [scrollbar-width:thin]">
        {pins.length > 0 && (
          <div className="flex flex-col gap-px">
            {!mini && <span className="px-3 pb-0.5 text-[12px] font-medium text-side-muted">{tr("المفضلة")}</span>}
            {pins.map((p) => (
              <SideTooltip key={p.to} label={p.parent ? p.parent + ' · ' + p.label : p.label} disabled={!mini}>
                <span className="group/pin relative flex">
                  <Link to={p.to} onClick={onNavigate} aria-label={mini ? p.label : undefined} aria-current={pathname === p.to ? 'page' : undefined} className={cx(row, 'min-w-0 flex-1', mini ? 'justify-center px-0' : 'pe-9', rowState(pathname === p.to))}>
                    <Icon name={p.icon} size={18} className="shrink-0 text-side-muted" />
                    {!mini && <span className="min-w-0 flex-1 truncate">{p.label}{p.parent && <span className="ms-1.5 text-[12px] font-normal text-side-muted">{p.parent}</span>}</span>}
                  </Link>
                  {!mini && <button type="button" onClick={() => setPrefs({ pins: prefs.pins.filter((x) => x !== p.to) })} aria-label={tr("إزالة «{0}» من المفضلة", p.label)} title={tr("إزالة من المفضلة")}
                    className="absolute end-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-side-muted hover:text-white focus-visible:opacity-100 lg:h-7 lg:w-7 lg:opacity-0 lg:group-hover/pin:opacity-100"><Icon name="x" size={14} /></button>}
                </span>
              </SideTooltip>
            ))}
          </div>
        )}
        {groups.map((g, i) => {
          const holds = g.items.some((it) => under(it.to));
          const closed = !mini && i > 0 && prefs.closed.includes(g.key) && !holds;
          return (
            <div key={g.key} className={cx('flex flex-col gap-px', mini && (i > 0 || pins.length > 0) && 'border-t border-side-line pt-3')}>
              {!mini && i > 0 && (
                <button type="button" onClick={() => toggle(g.key)} aria-expanded={!closed} disabled={holds}
                  className="group/g flex h-9 cursor-pointer items-center gap-1 rounded-lg px-3 text-[12px] font-medium text-side-muted enabled:hover:text-white disabled:cursor-default lg:h-7">
                  <span className="flex-1 text-start">{g.label}</span>
                  {!holds && <Icon name="chevronDown" size={14} className={cx('transition-transform', closed ? 'rotate-90 rtl:rotate-90 ltr:-rotate-90' : 'lg:opacity-0 lg:group-hover/g:opacity-100 lg:group-focus-visible/g:opacity-100')} />}
                </button>
              )}
              {!closed && g.items.map(link)}
            </div>
          );
        })}
      </div>
      {onToggle && (
        <div className="shrink-0 border-t border-side-line p-2">
          <SideTooltip label={mini ? tr("توسيع القائمة") : tr("طي القائمة")} disabled={!mini}>
            <button type="button" onClick={onToggle} aria-label={mini ? tr("توسيع القائمة") : tr("طي القائمة")} aria-expanded={!mini} className={cx(row, 'w-full cursor-pointer font-medium text-side-muted hover:bg-side-active/60 hover:text-white', mini && 'justify-center px-0')}>
              <Icon name="panel" size={18} />{!mini && <span className="flex-1 text-start">{tr("طي القائمة")}</span>}
            </button>
          </SideTooltip>
        </div>
      )}
    </nav>
  );
}

/** مسار الصفحة مع نجمة المفضلة. على الجوال: رجوع إلى القائمة في صفحات السجلات، والشعار في غيرها */
function Crumbs() {
  const { items, record } = useCrumbs();
  const { pathname } = useLocation();
  const pages = usePages();
  const [prefs, setPrefs] = useNavPrefs();
  const toast = useToast();
  const here = pages.find((p) => p.to === pathname);
  const pinned = !!here && prefs.pins.includes(here.to);
  const parent = record ? [...items].reverse().find((c) => c.to) : undefined;
  const pin = () => {
    if (!here) return;
    if (pinned) { setPrefs({ pins: prefs.pins.filter((x) => x !== here.to) }); return; }
    if (prefs.pins.length >= MAX_PINS) { toast(tr("المفضلة تتسع لـ {0} صفحات. أزل واحدة منها أولاً.", MAX_PINS), 'info'); return; }
    setPrefs({ pins: [...prefs.pins, here.to] });
    toast(tr("أُضيفت «{0}» إلى المفضلة أعلى القائمة", here.label));
  };
  return (
    <>
      {parent ? (
        <Link to={parent.to!} className="flex h-11 min-w-0 items-center gap-1 text-[14px] font-semibold text-fg no-underline lg:hidden"><Icon name="chevron" size={18} className="shrink-0 rotate-180" /><span className="truncate">{parent.label}</span></Link>
      ) : (
        <Link to="/" aria-label={tr("الرئيسية")} className="inline-flex h-11 shrink-0 items-center lg:hidden">
          <img src={BASE + 'logo-one.svg'} alt="KMK One" className="h-5 w-auto dark:hidden" /><img src={BASE + 'logo-one-on-dark.svg'} alt="KMK One" className="hidden h-5 w-auto dark:block" />
        </Link>
      )}
      <nav aria-label={tr("مسار الصفحة")} className="hidden min-w-0 items-center lg:flex">
        <ol className="m-0 flex min-w-0 list-none items-center gap-1.5 p-0 text-[13px]">
          {items.map((c, i) => (
            <li key={i} className={cx('flex min-w-0 items-center gap-1.5', i < items.length - 1 && 'shrink-0')}>
              {i > 0 && <Icon name="chevron" size={14} className="shrink-0 text-muted/70" />}
              {c.to ? <Link to={c.to} className="rounded text-muted no-underline hover:text-fg">{c.label}</Link> : <span aria-current="page" className="truncate font-semibold">{c.label}</span>}
            </li>
          ))}
        </ol>
        {here && here.to !== '/' && (
          <button type="button" onClick={pin} aria-pressed={pinned} aria-label={pinned ? tr("إزالة من المفضلة") : tr("إضافة إلى المفضلة")} title={pinned ? tr("إزالة من المفضلة") : tr("إضافة إلى المفضلة")}
            className={cx('ms-1.5 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-chip', pinned ? 'text-warn' : 'text-muted/70 hover:text-fg')}><Icon name="star" size={15} filled={pinned} /></button>
        )}
      </nav>
    </>
  );
}

function CreateMenu() {
  const actions = useQuickActions();
  return (
    <Menu label={tr("إنشاء")} items={actions.map((a) => ({ key: a.key, label: a.label, icon: a.icon, onClick: a.run }))}
      trigger={(p) => <button type="button" {...p} className="hidden h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-semibold hover:bg-chip md:inline-flex"><Icon name="plus" size={17} strokeWidth={2} />{tr("إنشاء")}</button>} />
  );
}

function UserMenu() {
  const { user, signOut } = useAuth();
  const { choice, setChoice } = useTheme();
  const nav = useNavigate();
  const name = user?.fullName || '';
  return (
    <Menu label={tr("حسابي")} width={250}
      header={<span className="flex items-center gap-3"><Avatar name={name} size={38} /><span className="flex min-w-0 flex-col"><b className="truncate font-semibold">{name}</b><span className="truncate text-[12px] text-muted">{user?.jobTitle || (user?.isSuperAdmin ? tr("مدير النظام") : user?.username)}</span></span></span>}
      items={[
        { label: tr("ملفي الشخصي"), icon: 'user', onClick: () => nav('/profile') },
        { label: tr("الوضع النهاري"), icon: 'sun', checked: choice === 'light', onClick: () => setChoice('light'), divider: true },
        { label: tr("الوضع الليلي"), icon: 'moon', checked: choice === 'dark', onClick: () => setChoice('dark') },
        { label: tr("حسب الجهاز"), icon: 'monitor', checked: choice === 'system', onClick: () => setChoice('system') },
        { label: IS_EN ? 'العربية' : 'English', icon: 'languages', onClick: () => setLang(IS_EN ? 'ar' : 'en'), divider: true },
        { label: tr("تسجيل الخروج"), icon: 'logout', danger: true, onClick: () => void signOut(), divider: true }
      ]}
      trigger={(p) => <button type="button" {...p} aria-label={tr("حسابي: {0}", name)} title={name} className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-chip sm:h-10 sm:w-10"><Avatar name={name} size={32} /></button>} />
  );
}

/** شريط الجوال حسب الدور: الرئيسية، الحضور، المهام، الموافقات، ثم «المزيد» (أربعة أزرار + المزيد). من لا يملك وحدة يحل محلها ما بعدها */
function useMobileTabs(): { to: string; label: string; icon: IconName }[] {
  const items = useNav().flatMap((g) => g.items);
  return ['/', '/attendance', '/tasks', '/inbox', '/custody', '/crm', '/hr'].map((to) => items.find((x) => x.to === to))
    .filter((x): x is NavItem => !!x).slice(0, 4).map((x) => ({ to: x.to, label: x.short || x.label, icon: x.icon }));
}

export default function Shell({ children }: { children: ReactNode }) {
  return <QuickCreateProvider><Frame>{children}</Frame></QuickCreateProvider>;
}

function Frame({ children }: { children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const [searching, setSearching] = useState(false);
  const [prefs, setPrefs] = useNavPrefs();
  const { toggle, isDark } = useTheme();
  const loc = useLocation();
  const inbox = useSummary().data?.inboxCount || 0;
  const tabs = useMobileTabs();
  const pages = usePages();
  const drawerBox = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const mid = useMedia('(min-width: 1024px) and (max-width: 1279px)');
  const mini = mid ? !prefs.midOpen : prefs.collapsed;
  useScrollMemory();
  useEffect(() => { setDrawer(false); }, [loc.pathname]);
  // الأكثر استخداماً: عدّاد محلي لكل صفحة رئيسية أو قسم
  useEffect(() => {
    if (pages.some((p) => p.to === loc.pathname)) setPrefs((p) => ({ visits: { ...p.visits, [loc.pathname]: (p.visits[loc.pathname] || 0) + 1 } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') {
        e.preventDefault();
        // لا يُفتح فوق نموذج مفتوح
        if (!document.querySelector('[role=dialog][aria-modal=true]')) setSearching(true);
      }
      if (e.key === 'Escape') setDrawer(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { if (drawer) drawerBox.current?.querySelector<HTMLElement>('a')?.focus(); }, [drawer]);

  return (
    <div className="flex min-h-screen">
      <a href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }} className="fixed start-3 top-2 z-[70] -translate-y-16 rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent no-underline focus:translate-y-0">{tr("تخطي إلى المحتوى")}</a>
      <aside className={cx('sticky top-0 hidden h-screen shrink-0 transition-[width] duration-150 lg:block', mini ? 'w-16' : 'w-[240px]')}><Sidebar mini={mini} onToggle={() => setPrefs(mid ? { midOpen: mini } : { collapsed: !mini })} /></aside>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={tr("القائمة")}>
          <div className="kmk-fade absolute inset-0 bg-overlay" onClick={() => setDrawer(false)} />
          <div ref={drawerBox} className="kmk-side absolute inset-y-0 start-0 w-[290px] max-w-[85vw]"><Sidebar onNavigate={() => setDrawer(false)} /></div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface px-2 sm:px-6">
          <IconButton icon="menu" label={tr("القائمة")} className="lg:hidden" aria-expanded={drawer} onClick={() => setDrawer(true)} />
          <Crumbs />
          <div className="ms-auto flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => setSearching(true)} aria-keyshortcuts="Control+K" title={tr("البحث السريع (Ctrl+K)")}
              className="me-1 hidden h-9 w-[220px] cursor-pointer items-center gap-2 rounded-lg border border-line bg-sunken px-3 text-[13px] text-muted hover:border-line-strong md:flex xl:w-[280px]">
              <Icon name="search" size={16} /><span className="flex-1 truncate text-start">{tr("بحث سريع")}</span><Kbd>Ctrl K</Kbd>
            </button>
            <IconButton icon="search" label={tr("بحث سريع")} className="md:hidden" onClick={() => setSearching(true)} />
            <CreateMenu />
            <IconButton icon={isDark ? 'sun' : 'moon'} label={isDark ? tr("الوضع النهاري") : tr("الوضع الليلي")} onClick={toggle} className="max-lg:hidden" />
            <NotificationBell />
            <UserMenu />
          </div>
        </header>

        <main ref={main} id="main" tabIndex={-1} className="mx-auto w-full max-w-[1480px] flex-1 px-4 pb-28 pt-4 outline-none sm:px-6 sm:pt-6 lg:pb-10 xl:px-8">
          <ErrorBoundary resetKey={loc.pathname}>{children}</ErrorBoundary>
        </main>

        <nav aria-label={tr("التنقل السفلي")} style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
          className="no-print fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-surface px-1.5 pb-[max(env(safe-area-inset-bottom),6px)] pt-1 lg:hidden">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/'}
              className={({ isActive }) => cx('relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-lg text-[12px] no-underline', isActive ? 'font-bold text-brand' : 'font-medium text-muted')}>
              <Icon name={t.icon} size={22} /><span className="max-w-full truncate px-0.5">{t.label}</span>
              {t.to === '/inbox' && inbox > 0 && <span className="num absolute top-0.5 inline-flex h-[18px] min-w-[18px] translate-x-3.5 items-center justify-center rounded-full bg-badge px-1 text-[11px] font-bold text-white ring-2 ring-surface rtl:-translate-x-3.5">{count(inbox)}</span>}
            </NavLink>
          ))}
          <button type="button" onClick={() => setDrawer(true)} className="flex min-h-[52px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg text-[12px] font-medium text-muted">
            <Icon name="grid" size={22} />{tr("المزيد")}
          </button>
        </nav>
      </div>
      {searching && <CommandPalette onClose={() => setSearching(false)} />}
    </div>
  );
}
