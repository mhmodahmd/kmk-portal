import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { tr } from '../lib/i18n';
import { useApi } from '../lib/useApi';
import { fold } from '../ui/Combo';
import { Icon, type IconName } from '../ui/Icon';
import { Spinner } from '../ui/Button';
import { cx } from '../ui/cx';
import { useAuth } from './auth';
import { useNavPrefs, usePages, whoOf } from './nav';
import { useQuickActions } from './QuickCreate';

interface Hit { id: string; label: string; sub?: string; icon: IconName; group: string; run: () => void }
interface Source { group: string; icon: IconName; action: string; payload: Record<string, unknown>; on: boolean; map: (r: never) => { label: string; sub: string; to: string; text: string } }

const LIMIT = 6;
const list = (d: unknown): unknown[] => (Array.isArray(d) ? d : (d as { employees?: unknown[]; plans?: unknown[] } | undefined)?.employees || (d as { plans?: unknown[] } | undefined)?.plans || []);
const text = (...xs: unknown[]) => fold(xs.filter(Boolean).join(' '));

/** تطابق كل كلمات البحث، والأقرب لبداية الاسم أولاً */
function rank(words: string[], label: string, all: string) {
  if (!words.every((w) => all.includes(w))) return -1;
  const l = fold(label);
  return (l.startsWith(words[0]) ? 4 : 0) + (l.split(/\s+/).some((x) => x.startsWith(words[0])) ? 2 : 0) + (words.every((w) => l.includes(w)) ? 1 : 0);
}

/**
 * البحث السريع (Ctrl+K): الصفحات، الإجراءات، والسجلات.
 * السجلات من قوائم الخادم نفسها التي تعرضها الشاشات (crm.clients، tsk.list…)، فلا يظهر إلا ما تسمح به صلاحية المستخدم.
 * تُقرأ عند كتابة حرفين فأكثر وللوحدات المسندة له فقط.
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const { user, roles } = useAuth();
  const w = whoOf(user, roles);
  const has = (m: string, ...r: string[]) => w.admin || (r.length ? r.includes(roles[m]) : !!roles[m]);
  const pages = usePages();
  const actions = useQuickActions();
  const [prefs, setPrefs] = useNavPrefs();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), ul = useRef<HTMLDivElement>(null);
  const id = useId();
  const words = useMemo(() => fold(q.trim()).split(/\s+/).filter(Boolean), [q]);
  const deep = q.trim().length >= 2;

  const sources: Source[] = [
    { group: tr("العملاء"), icon: 'building', action: 'crm.clients', payload: {}, on: has('crm'), map: (c: { id: string; name: string; phone: string; statusLabel: string; workplace: string }) => ({ label: c.name, sub: [c.statusLabel, c.workplace].filter(Boolean).join(' · '), to: '/crm/clients/' + c.id, text: text(c.name, c.phone, c.workplace) }) },
    { group: tr("المشاريع"), icon: 'briefcase', action: 'crm.projects', payload: {}, on: has('crm'), map: (p: { id: string; name: string; clientName: string; statusLabel: string }) => ({ label: p.name, sub: [p.clientName, p.statusLabel].filter(Boolean).join(' · '), to: '/crm/projects/' + p.id, text: text(p.name, p.clientName) }) },
    { group: tr("المهام"), icon: 'tasks', action: 'tsk.list', payload: { view: 'dash', old: true }, on: has('tasks'), map: (t: { id: string; title: string; number: string; assigneeName: string; statusLabel: string }) => ({ label: t.title, sub: [t.number, t.assigneeName, t.statusLabel].filter(Boolean).join(' · '), to: '/tasks/' + t.id, text: text(t.title, t.number, t.assigneeName) }) },
    { group: tr("خطط العمل"), icon: 'plan', action: 'tsk.plan.list', payload: {}, on: has('tasks'), map: (p: { id: string; name: string; number: string; managerName: string }) => ({ label: p.name, sub: [p.number, p.managerName].filter(Boolean).join(' · '), to: '/tasks/plans/' + p.id, text: text(p.name, p.number) }) },
    { group: tr("المستندات"), icon: 'file', action: 'cor.list', payload: {}, on: has('correspondence'), map: (l: { id: string; subject: string; number: string; party: string; statusLabel: string }) => ({ label: l.subject, sub: [l.number, l.party, l.statusLabel].filter(Boolean).join(' · '), to: '/correspondence/' + l.id, text: text(l.subject, l.number, l.party) }) },
    { group: tr("العهد"), icon: 'wallet', action: 'cus.list', payload: {}, on: has('custody'), map: (c: { id: string; periodLabel: string; employeeName: string; statusLabel: string }) => ({ label: c.periodLabel + ' · ' + c.employeeName, sub: [c.id, c.statusLabel].join(' · '), to: '/custody/' + c.id, text: text(c.periodLabel, c.employeeName, c.id) }) },
    { group: tr("خطوط الهاتف"), icon: 'smartphone', action: 'lin.lines', payload: {}, on: has('lines', 'viewer', 'manager'), map: (l: { id: string; number: string; holderName: string; plan: string }) => ({ label: l.number, sub: [l.holderName, l.plan].filter(Boolean).join(' · '), to: '/lines/l/' + l.id, text: text(l.number, l.holderName) }) },
    { group: tr("الموظفون"), icon: 'user', action: 'hr.directory', payload: {}, on: has('hr', 'hr'), map: (e: { id: string; fullName: string; jobTitle: string; empNo: string; departmentName: string }) => ({ label: e.fullName, sub: [e.jobTitle, e.departmentName].filter(Boolean).join(' · '), to: '/hr/employees?id=' + e.id, text: text(e.fullName, e.empNo, e.jobTitle) }) }
  ];
  // عدد المصادر ثابت، فترتيب الـ hooks لا يتغير
  const results = sources.map((s) => useApi<unknown>(s.action, s.payload, { enabled: s.on && deep, staleTime: 60_000 }));
  const waiting = deep && results.some((r, i) => sources[i].on && r.isPending && r.fetchStatus === 'fetching');

  const open = (to: string, label: string, parent = '') => {
    onClose();
    setPrefs((p) => ({ recent: [{ to, label, parent }, ...p.recent.filter((x) => x.to !== to)].slice(0, 6) }));
    nav(to);
  };

  const hits = useMemo<Hit[]>(() => {
    const page = (p: (typeof pages)[number], group: string): Hit => ({ id: group + p.to, label: p.label, sub: p.parent, icon: p.icon, group, run: () => open(p.to, p.label, p.parent) });
    if (!words.length) {
      const known = new Set(pages.map((p) => p.to));
      const recent = prefs.recent.slice(0, 5).map((r): Hit => ({ id: 'recent' + r.to, label: r.label, sub: r.parent, icon: 'history', group: tr("آخر ما فتحته من هنا"), run: () => open(r.to, r.label, r.parent) }));
      const most = Object.entries(prefs.visits).filter(([to]) => known.has(to) && to !== '/').sort((a, b) => b[1] - a[1]).slice(0, 6).map(([to]) => page(pages.find((p) => p.to === to)!, tr("الأكثر استخداماً")));
      const start = most.length ? most : pages.filter((p) => !p.parent).slice(0, 8).map((p) => page(p, tr("الصفحات")));
      return [...recent, ...actions.map((a): Hit => ({ id: 'a' + a.key, label: a.label, icon: a.icon, group: tr("إجراءات سريعة"), run: () => { onClose(); a.run(); } })), ...start];
    }
    const best = <T,>(xs: T[], label: (x: T) => string, all: (x: T) => string) => xs.map((x) => ({ x, s: rank(words, label(x), all(x)) })).filter((r) => r.s >= 0).sort((a, b) => b.s - a.s).map((r) => r.x);
    return [
      ...best(actions, (a) => a.label, (a) => fold(a.label + ' ' + a.words)).slice(0, 3).map((a): Hit => ({ id: 'a' + a.key, label: a.label, icon: a.icon, group: tr("إجراءات سريعة"), run: () => { onClose(); a.run(); } })),
      ...best(pages, (p) => p.label, (p) => fold(p.label + ' ' + p.words)).slice(0, LIMIT).map((p) => page(p, tr("الصفحات"))),
      ...(deep ? sources.flatMap((s, i) => (s.on ? best(list(results[i].data).map((r) => s.map(r as never)), (r) => r.label, (r) => r.text).slice(0, LIMIT).map((r): Hit => ({ id: s.action + r.to, label: r.label, sub: r.sub, icon: s.icon, group: s.group, run: () => open(r.to, r.label, s.group) })) : [])) : [])
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, pages, actions, deep, prefs, ...results.map((r) => r.data)]);

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => { ul.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active]);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    input.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; prev?.focus?.({ preventScroll: true }); };
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (hits.length ? (i + 1) % hits.length : 0)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (hits.length ? (i - 1 + hits.length) % hits.length : 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); hits[active]?.run(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (q) setQ(''); else onClose(); }
    else if (e.key === 'Tab') e.preventDefault(); // خانة واحدة، والتنقل بالأسهم
  };

  return createPortal(
    <div className="kmk-fade fixed inset-0 z-50 flex items-start justify-center bg-overlay sm:p-[10vh_24px_24px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={tr("البحث السريع")} onKeyDown={onKey}
        className="kmk-in flex h-full w-full flex-col overflow-hidden bg-surface-2 shadow-modal sm:h-auto sm:max-h-[70vh] sm:max-w-[620px] sm:rounded-2xl">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Icon name="search" size={19} className="shrink-0 text-muted" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} role="combobox" aria-expanded="true" aria-controls={id} aria-autocomplete="list" aria-activedescendant={hits[active] ? `${id}-${active}` : undefined}
            aria-label={tr("البحث السريع")} placeholder={tr("ابحث عن صفحة أو عميل أو مهمة أو إجراء")} className="h-14 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted/80" />
          {waiting && <span className="text-muted"><Spinner /></span>}
          <button type="button" onClick={onClose} aria-label={tr("إغلاق")} className="inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-md text-muted hover:text-fg sm:h-7 sm:min-w-0 sm:border sm:border-line sm:px-2 sm:text-[12px]"><span className="ltr hidden sm:inline">Esc</span><Icon name="x" className="sm:hidden" /></button>
        </div>
        <div ref={ul} id={id} role="listbox" aria-label={tr("النتائج")} className="min-h-0 flex-1 overflow-y-auto p-2">
          {hits.map((h, i) => (
            <div key={h.id} role="presentation">
              {(i === 0 || hits[i - 1].group !== h.group) && <div role="presentation" className="px-2.5 pb-1 pt-2.5 text-[12px] font-semibold text-muted">{h.group}</div>}
              <div id={`${id}-${i}`} data-i={i} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={h.run}
                className={cx('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5', i === active && 'bg-chip')}>
                <Icon name={h.icon} size={18} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{h.label}{h.sub && <span className="ms-2 text-[13px] text-muted">{h.sub}</span>}</span>
                {i === active && <Icon name="enter" size={15} className="hidden shrink-0 text-muted sm:block" />}
              </div>
            </div>
          ))}
          {!hits.length && !waiting && <p className="m-0 px-4 py-10 text-center text-muted">{tr("لا نتائج لـ «{0}»", q.trim())}</p>}
          {!hits.length && waiting && <p className="m-0 px-4 py-10 text-center text-muted">{tr("جارٍ البحث في السجلات")}</p>}
        </div>
        <div aria-hidden="true" className="hidden items-center gap-4 border-t border-line px-4 py-2 text-[12px] text-muted sm:flex">
          <span className="inline-flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd>{tr("للتنقل")}</span><span className="inline-flex items-center gap-1"><Kbd>Enter</Kbd>{tr("للفتح")}</span><span className="inline-flex items-center gap-1"><Kbd>/</Kbd>{tr("للبحث داخل القائمة")}</span>
        </div>
      </div>
    </div>,
    document.body
  );
}

export const Kbd = ({ children }: { children: string }) => <kbd className="ltr inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-surface px-1 font-sans text-[11px] text-muted">{children}</kbd>;
