import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useAuth } from '../../app/auth';
import { useSummary } from '../../app/Shell';
import { useQuickActions } from '../../app/QuickCreate';
import { useApi } from '../../lib/useApi';
import type { HomeCard, InboxItem } from '../../lib/types';
import { duration, formatTime, greeting, hm, monthLabel, relativeTime, todayLabel } from '../../lib/format';
import { Badge, Card, CardHeader, EmptyState, ErrorBox, Skeleton } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { Change, Kpi, MiniStats, PanelTitle, StackBar, TrendBars } from '../../ui/Dashboard';
import { Icon, type IconName } from '../../ui/Icon';
import { cx } from '../../ui/cx';

interface Attention { kind: string; tone: 'bad' | 'warn' | 'info'; title: string; detail: string; link: string }
interface HomeDashboard {
  today: string; attention: Attention[]; inbox: InboxItem[];
  my: {
    attendance: { month: string; presentDays: number; absentDays: number; lateDays: number; lateMin: number; overtimeMin: number; totalMinutes: number; leaveDays: number } | null;
    tasks: { open: number; overdue: number; dueWeek: number; doneMonth: number; review: number } | null;
    leave: { name: string; available: number | null; used: number; pending: number } | null;
  };
}
/** ما تحتاجه الرئيسية من لوحات الوحدات (نفس إجراءات صفحات «نظرة عامة»، فلا حساب مكرر) */
interface TaskBoard { scope: 'all' | 'team' | 'mine'; kpis: { open: number; overdue: number; done30: number; completionRate: number | null }; byStatus: { status: string; label: string; count: number }[] }
interface CrmBoard { kpis: { ongoing: number; review: number; collectedMonth: number; collectedPrev: number; collectedYear: number }; byMonth: { month: string; amount: number }[]; projectsByStatus: { status: string; label: string; count: number }[] }

const TASK_BG: Record<string, string> = { todo: 'bg-line-strong', doing: 'bg-accent', review: 'bg-warn', done: 'bg-ok', cancelled: 'bg-chip' };
const PROJECT_BG: Record<string, string> = { ongoing: 'bg-accent', on_hold: 'bg-warn', stopped: 'bg-bad-solid', completed: 'bg-ok', cancelled: 'bg-line-strong' };

/**
 * الرئيسية: مركز العمل اليومي (docs/03 §1). الترتيب ثابت لكل الأدوار ومحتواه حسب الصلاحية:
 * الترحيب والإجراءات ← الحضور ← يحتاج انتباهك ← المؤشرات ← الملخصات المرئية.
 * القاعدة: كل رقم يظهر مرة واحدة. ما هو متأخر أو ينتظر قراراً في «يحتاج انتباهك»، والمؤشرات للوضع العام.
 */
export default function HomePage() {
  const { user, roles } = useAuth();
  const q = useSummary();
  const dq = useApi<HomeDashboard>('home.dashboard', {}, { staleTime: 60_000 });
  const admin = !!user?.isSuperAdmin;
  const has = (m: string) => admin || !!roles[m];
  const s = q.data, d = dq.data;
  // لوحات الوحدات بعد ظهور الأساس، فلا تؤخر الشاشة الأولى
  const tb = useApi<TaskBoard>('tsk.dashboard', {}, { enabled: !!s && has('tasks'), staleTime: 60_000 }).data;
  const cb = useApi<CrmBoard>('crm.dashboard', {}, { enabled: !!s && has('crm'), staleTime: 60_000 }).data;
  const card = (kind: string) => s?.cards.find((c) => c.kind === kind);
  const today = card('att.today'), board = card('att.board');

  if (s && !s.modules.length && !s.setup) return (
    <div className="flex flex-col gap-5">
      <Welcome />
      <Card padded={false}><EmptyState icon="grid" title={tr("لا وحدات مسندة لك بعد")} body={tr("سيحدد مدير النظام الوحدات التي تعمل عليها، وتظهر هنا فوراً.")} /></Card>
    </div>
  );

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <Welcome />
      {q.isError && <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />}
      {today && <TodayStrip c={today} />}
      {s?.setup && <SetupChecklist setup={s.setup} />}

      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <AttentionCard d={d} error={dq.isError ? (dq.error as Error).message : ''} onRetry={() => dq.refetch()} inboxCount={s?.inboxCount} hidePunch={!!today} />
        <div className="flex flex-col gap-4 sm:gap-5">
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            {s ? <Kpis s={s} d={d} cb={cb} /> : [0, 1, 2, 3].map((i) => <Card key={i} className="flex flex-col gap-3"><Skeleton className="h-4 w-24" /><Skeleton className="h-8 w-16" /><Skeleton className="h-3 w-28" /></Card>)}
          </div>
          {board && <BoardCard c={board} />}
        </div>
      </div>

      <Panels items={[
        cb && cb.byMonth.some((x) => x.amount) && {
          key: 'collect', wide: true, node: (
            <Card className="flex h-full flex-col gap-3">
              <PanelTitle title={tr("التحصيل الشهري · آخر 6 أشهر")} action={<span className="text-[12px] text-muted">{tr("بالدينار")}</span>} />
              <TrendBars data={cb.byMonth.slice(-6)} series={[{ key: 'amount', label: tr("المحصّل"), color: 'var(--c-accent)' }]} labelOf={(x) => monthLabel(String(x.month)).replace(/ \d{4}$/, '')}
                format={(v) => Math.round(v / 1000).toLocaleString('en-US')} label={tr("التحصيل الشهري · آخر 6 أشهر")} />
            </Card>
          )
        },
        tb && tb.byStatus.some((x) => x.count) && {
          key: 'tasks', node: (
            <Card className="flex h-full flex-col gap-3">
              <PanelTitle title={tb.scope === 'all' ? tr("مهام الشركة حسب الحالة") : tb.scope === 'team' ? tr("مهام فريقي حسب الحالة") : tr("مهامي حسب الحالة")} action={<More to="/tasks/overview" />} />
              <StackBar label={tr("المهام حسب الحالة")} total={tb.byStatus.reduce((a, x) => a + x.count, 0)} items={tb.byStatus.filter((x) => x.count).map((x) => ({ key: x.status, label: x.label, count: x.count, className: TASK_BG[x.status] || 'bg-chip' }))} />
              <p className="m-0 mt-auto border-t border-line pt-3 text-[13px] text-muted">{tr("أُنجزت {0} مهمة خلال 30 يوماً", tb.kpis.done30)}</p>
            </Card>
          )
        },
        cb && cb.projectsByStatus.some((x) => x.count) && {
          key: 'projects', node: (
            <Card className="flex h-full flex-col gap-3">
              <PanelTitle title={tr("المشاريع حسب الحالة")} action={<More to="/crm/projects" />} />
              <StackBar label={tr("المشاريع حسب الحالة")} total={cb.projectsByStatus.reduce((a, x) => a + x.count, 0)} items={cb.projectsByStatus.filter((x) => x.count).map((x) => ({ key: x.status, label: x.label, count: x.count, className: PROJECT_BG[x.status] || 'bg-chip' }))} />
            </Card>
          )
        },
        d?.my.attendance && { key: 'month', node: <MyMonthCard a={d.my.attendance} /> },
        d?.my.tasks && d.my.tasks.open + d.my.tasks.doneMonth > 0 && tb?.scope !== 'mine' && {
          key: 'mine', node: (
            <Card className="flex h-full flex-col gap-3">
              <PanelTitle title={tr("مهامي هذا الشهر")} action={<More to="/tasks" label={tr("مهامي")} />} />
              <MiniStats items={[{ label: tr("مفتوحة"), value: d.my.tasks.open }, { label: tr("أُنجزت"), value: d.my.tasks.doneMonth }, { label: tr("خلال أسبوع"), value: d.my.tasks.dueWeek }]} />
              {d.my.tasks.review > 0 && <p className="m-0 text-[13px] text-muted">{tr("{0} مهام أنجزتها وتنتظر مراجعة من أسندها", d.my.tasks.review)}</p>}
            </Card>
          )
        }
      ]} />
    </div>
  );
}

const More = ({ to, label = tr("نظرة عامة") }: { to: string; label?: string }) => <Link to={to} className="-my-1 rounded py-1 text-[13px] font-semibold text-accent-fg no-underline hover:underline">{label}</Link>;

/** الملخصات في شبكة بلا فراغات: يتغير عدد الأعمدة بعدد البطاقات، والرسم الزمني يأخذ ما يتبقى */
function Panels({ items }: { items: (false | null | undefined | { key: string; wide?: boolean; node: ReactNode })[] }) {
  const xs = items.filter((x): x is { key: string; wide?: boolean; node: ReactNode } => !!x);
  if (!xs.length) return null;
  const wide = xs.some((x) => x.wide), n = xs.length;
  const three = n >= 3 || (n === 2 && wide);
  const span = three && wide && (n + 1) % 3 === 0; // الرسم الزمني على عمودين
  const cols = n === 1 ? '' : n === 4 ? 'md:grid-cols-2 2xl:grid-cols-4' : three ? 'md:grid-cols-2 xl:grid-cols-3' : 'md:grid-cols-2';
  return (
    <div className={cx('grid gap-4 sm:gap-5', cols)}>
      {xs.map((x, i) => <div key={x.key} className={cx('min-w-0', span && x.wide && 'md:col-span-2', n % 2 === 1 && !span && i === 0 && n > 1 && 'md:col-span-2 xl:col-span-1')}>{x.node}</div>)}
    </div>
  );
}

/** الترحيب: الاسم والتاريخ، وأكثر ثلاثة إجراءات استعمالاً لدور المستخدم */
function Welcome() {
  const { user } = useAuth();
  const actions = useQuickActions().filter((a) => a.key !== 'punch').slice(0, 3);
  const first = (user?.fullName || '').split(' ')[0];
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-[240px] flex-col">
        <h1 className="m-0 text-[22px] font-bold leading-snug sm:text-[24px]">{greeting()}{tr("،")} {first}</h1>
        <span className="text-[13px] text-muted">{todayLabel()}</span>
      </div>
      {actions.length > 0 && (
        <div className="no-print flex flex-wrap gap-2">
          {actions.map((a) => <Button key={a.key} variant="secondary" icon={a.icon} onClick={a.run} className="max-sm:flex-1">{a.label}</Button>)}
        </div>
      )}
    </div>
  );
}

/** شريط الحضور: الحالة الآن والإجراء المناسب لها. التسجيل نفسه من صفحة الحضور (يحتاج الموقع) */
function TodayStrip({ c }: { c: HomeCard }) {
  const off = c.dayType === 'holiday' ? tr("عطلة رسمية: {0}", c.detail) : c.dayType === 'leave' ? tr("في إجازة ({0})", c.detail) : c.dayType === 'weekend' ? tr("عطلة أسبوعية") : '';
  const need = !c.isIn && !c.sessions && !off && !!c.shift;
  const title = c.isIn ? tr("داخل الدوام منذ {0}", formatTime(c.openSince)) : c.sessions ? tr("انصرفت · {0} ساعة اليوم", hm(c.closedMinutes)) : off || tr("لم تسجّل حضورك بعد");
  const sub = [c.isIn || c.sessions ? off : '', c.late ? tr("تأخير {0}", duration(c.late)) : ''].filter(Boolean);
  return (
    <section aria-label={tr("حضوري اليوم")} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 sm:gap-4 sm:px-5">
      <span className={cx('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full', c.isIn ? 'bg-ok-bg text-ok' : need ? 'bg-warn-bg text-warn' : 'bg-chip text-muted')}><Icon name={c.isIn ? 'circleCheck' : 'clock'} size={21} /></span>
      <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-3">
        <b className="font-semibold">{title}</b>
        <span className="text-[13px] text-muted">
          {c.shift ? <>{c.shift.name} <span className="ltr num">{c.shift.start}–{c.shift.end}</span></> : tr("بلا وردية")}
          {sub.map((x) => <span key={x}> · {x}</span>)}
        </span>
      </span>
      <Link to="/attendance" className="shrink-0 no-underline">
        <Button tabIndex={-1} variant={need ? 'primary' : 'secondary'} icon={c.isIn ? 'logoutArrow' : 'fingerprint'}>{c.isIn ? <><span className="max-sm:hidden">{tr("تسجيل الانصراف")}</span><span className="sm:hidden">{tr("انصراف")}</span></> : need ? <><span className="max-sm:hidden">{tr("تسجيل الحضور")}</span><span className="sm:hidden">{tr("حضور")}</span></> : tr("فتح الحضور")}</Button>
      </Link>
    </section>
  );
}

const A_ICON: Record<string, IconName> = { 'att.punch': 'clock', 'tsk.overdue': 'tasks', 'tsk.today': 'tasks', 'tsk.review': 'inbox', 'cor.overdue': 'mail', 'cor.soon': 'mail', 'hr.docs': 'idCard', 'crm.overdue': 'money', 'crm.review': 'briefcase', 'cus.alerts': 'wallet', 'cus.mine': 'wallet' };
const A_TONE: Record<Attention['tone'], string> = { bad: 'bg-bad-bg text-bad', warn: 'bg-warn-bg text-warn', info: 'bg-accent-soft text-accent-fg' };
const SHOWN = 6;

/** يحتاج انتباهك: التنبيهات (الأشد أولاً) ثم ما ينتظر قرار المستخدم */
function AttentionCard({ d, error, onRetry, inboxCount = 0, hidePunch }: { d?: HomeDashboard; error: string; onRetry: () => void; inboxCount?: number; hidePunch: boolean }) {
  const [all, setAll] = useState(false);
  // ما يظهر في مكان آخر من الصفحة لا يُكرر: الحضور في شريطه، ومراجعات المهام ضمن الموافقات
  const alerts = (d?.attention || []).filter((a) => !(hidePunch && a.kind === 'att.punch') && a.kind !== 'tsk.review').sort((a, b) => Number(b.tone === 'bad') - Number(a.tone === 'bad'));
  const shown = all ? alerts : alerts.slice(0, SHOWN);
  const total = alerts.length + inboxCount;
  return (
    <Card padded={false}>
      <CardHeader title={<span className="inline-flex items-center gap-2">{tr("يحتاج انتباهك")}{d && total > 0 && <span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-chip px-1.5 text-[12px]">{total}</span>}</span>} />
      {error ? <div className="p-4 pt-0"><ErrorBox message={error} onRetry={onRetry} /></div>
        : !d ? <div className="flex flex-col gap-4 p-5 pt-2">{[0, 1, 2, 3].map((i) => <div key={i} className="flex items-center gap-3"><Skeleton className="h-9 w-9 shrink-0" /><Skeleton className="h-5 flex-1" /></div>)}</div>
        : total === 0 ? <EmptyState icon="circleCheck" title={tr("لا شيء متأخر ولا ينتظر قرارك")} body={tr("تظهر هنا المهام المتأخرة والموافقات والخطابات التي تنتظر ردك.")} />
        : (
          <>
            {shown.map((a, i) => (
              <Link key={a.kind + a.link + i} to={a.kind === 'crm.overdue' ? '/crm/payments?status=overdue' : a.link} className="flex min-h-[60px] items-center gap-3 border-t border-line px-4 py-2.5 text-fg no-underline hover:bg-sunken sm:px-5">
                <span className={cx('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', A_TONE[a.tone])}><Icon name={A_ICON[a.kind] || 'alert'} size={18} /></span>
                <span className="flex min-w-0 flex-1 flex-col"><span className="truncate font-medium">{a.title}</span>{a.detail && <span className={cx('truncate text-[13px]', a.tone === 'bad' && (a.kind === 'tsk.overdue' || a.kind === 'cor.overdue') ? 'text-bad' : 'text-muted')}>{a.detail}</span>}</span>
                <Icon name="chevron" size={17} className="shrink-0 text-muted/70" />
              </Link>
            ))}
            {alerts.length > SHOWN && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 border-t border-line text-[13px] font-semibold text-accent-fg hover:bg-sunken">{all ? tr("عرض أقل") : tr("عرض الباقي ({0})", alerts.length - SHOWN)}<Icon name="chevronDown" size={15} className={cx(all && 'rotate-180')} /></button>}
            {inboxCount > 0 && (
              <>
                <div className="flex items-center justify-between gap-3 border-t border-line bg-sunken px-4 py-2 text-[13px] sm:px-5"><h3 className="m-0 text-[13px] font-semibold">{tr("بانتظار قرارك")} <span className="num font-normal text-muted">{inboxCount}</span></h3><More to="/inbox" label={tr("فتح الموافقات")} /></div>
                {d.inbox.slice(0, alerts.length > 3 ? 3 : 5).map((x) => (
                  <Link key={x.id} to={'/inbox/' + x.kind + '/' + x.refId} className="flex min-h-[60px] items-center gap-3 border-t border-line px-4 py-2.5 text-fg no-underline first-of-type:border-t-0 hover:bg-sunken sm:px-5">
                    <span className="flex min-w-0 flex-1 flex-col"><span className="truncate font-medium">{x.title}</span><span className="truncate text-[13px] text-muted">{[x.moduleLabel, x.who, relativeTime(x.createdAt)].filter(Boolean).join(' · ')}</span></span>
                    <span className="hidden sm:inline"><Badge>{x.status}</Badge></span>
                    <Icon name="chevron" size={17} className="shrink-0 text-muted/70" />
                  </Link>
                ))}
              </>
            )}
          </>
        )}
    </Card>
  );
}

/** حتى أربعة مؤشرات حسب الدور: للوضع العام لا للتنبيه، واللون للمتأخر وحده */
function Kpis({ s, d, cb }: { s: NonNullable<ReturnType<typeof useSummary>['data']>; d?: HomeDashboard; cb?: CrmBoard }) {
  const card = (kind: string) => s.cards.find((c) => c.kind === kind);
  const tasks = card('tsk.mine'), crm = card('crm.home'), cor = card('cor.home'), staff = card('cus.staff'), mine = card('cus.mine')?.custody, docs = card('hr.docs'), leave = d?.my.leave;
  const list: (ReactNode | false | undefined | null)[] = [
    tasks && (tasks.open > 0 || !crm) && <Kpi key="t" label={tr("مهامي المفتوحة")} value={tasks.open} icon="tasks" tone={tasks.overdue ? 'bad' : 'info'} strong to="/tasks"
      foot={tasks.overdue ? tr("{0} متأخرة", tasks.overdue) : tasks.today ? tr("{0} موعدها اليوم", tasks.today) : tasks.week ? tr("{0} خلال أسبوع", tasks.week) : tr("لا مواعيد قريبة")} />,
    cb && <Kpi key="c" label={tr("المحصّل هذا الشهر")} value={<Amount fils={cb.kpis.collectedMonth} />} icon="money" to="/crm/payments" foot={<Change now={cb.kpis.collectedMonth} prev={cb.kpis.collectedPrev} format={(n) => whole(n)} />} />,
    crm && <Kpi key="p" label={tr("المشاريع الجارية")} value={crm.ongoing} icon="briefcase" to="/crm/projects" foot={tr("{0} عميل", crm.clients)} />,
    mine && <Kpi key="m" label={tr("المتبقي في عهدتي")} value={<Amount fils={mine.remaining} />} icon="wallet" tone={mine.overspent ? 'bad' : 'info'} strong to={'/custody/' + mine.id} foot={tr("صُرف {0}% من العهدة", mine.percent)} />,
    staff && <Kpi key="s" label={tr("رصيد العهد المفتوحة")} value={<Amount fils={staff.openBalance} />} icon="wallet" to="/custody/overview" foot={tr("{0} عهدة مفتوحة", staff.openCount)} />,
    cor && <Kpi key="l" label={cor.scope === 'all' ? tr("خطابات بانتظار الرد") : tr("خطاباتي بانتظار الرد")} value={cor.open} icon="mail" tone={cor.overdue ? 'bad' : 'info'} strong to="/correspondence" foot={cor.overdue ? tr("{0} متأخرة عن موعد الرد", cor.overdue) : cor.dueSoon ? tr("{0} يحين موعدها قريباً", cor.dueSoon) : cor.drafts ? tr("{0} مسودة لم تُرسل", cor.drafts) : tr("لا مواعيد قريبة")} />,
    leave && <Kpi key="v" label={leave.name} value={leave.available ?? '∞'} icon="leave" to="/hr/leave" foot={leave.pending ? tr("{0} طلب قيد الموافقة", leave.pending) : tr("يوم متاح · {0} مستخدم", leave.used)} />,
    docs && <Kpi key="h" label={tr("الموظفون")} value={docs.employees} icon="users" to="/hr/employees" foot={docs.count ? tr("{0} مستندات تنتهي قريباً", docs.count) : tr("لا مستندات تنتهي قريباً")} />,
    s.setup && <Kpi key="u" label={tr("مستخدمو البوابة")} value={s.setup.usersCount} icon="shield" to="/settings/users" foot={tr("إدارة المستخدمين والأدوار")} />
  ];
  const shown = list.filter(Boolean).slice(0, 4);
  // عدد فردي: الأخير على عرض الصف
  return <>{shown.map((x, i) => (shown.length % 2 && i === shown.length - 1 ? <div key="last" className="col-span-2 grid">{x}</div> : x))}</>;
}

/** حضور الشهر الحالي باختصار */
function MyMonthCard({ a }: { a: NonNullable<HomeDashboard['my']['attendance']> }) {
  const row = (icon: IconName, label: string, value: ReactNode, tone = '') => <li className="flex items-center gap-2 text-[13px]"><Icon name={icon} size={16} className="text-muted" /><span className="flex-1">{label}</span><b className={cx('num font-semibold', tone)}>{value}</b></li>;
  return (
    <Card className="flex h-full flex-col gap-3">
      <PanelTitle title={tr("حضوري · {0}", monthLabel(a.month))} action={<More to="/attendance/me" label={tr("سجلي")} />} />
      <MiniStats items={[{ label: tr("يوم حضور"), value: a.presentDays }, { label: tr("ساعات"), value: hm(a.totalMinutes) }, { label: tr("إضافي"), value: duration(a.overtimeMin) }]} />
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {row('clock', tr("التأخير"), a.lateDays ? tr("{0} يوم · {1}", a.lateDays, duration(a.lateMin)) : tr("لا يوجد"), a.lateDays ? 'text-warn' : '')}
        {row('calendar', tr("الغياب"), a.absentDays ? tr("{0} يوم", a.absentDays) : tr("لا يوجد"), a.absentDays ? 'text-bad' : '')}
        {a.leaveDays > 0 && row('leave', tr("الإجازة"), tr("{0} يوم", a.leaveDays))}
      </ul>
    </Card>
  );
}

/** حضور اليوم للمدير والموارد البشرية: شريط واحد وأعداده */
function BoardCard({ c }: { c: HomeCard }) {
  const n = c.counts as Record<string, number>;
  const items = [
    { key: 'in', label: tr("حاضرون الآن"), count: n.in, className: 'bg-ok' }, { key: 'out', label: tr("انصرفوا"), count: n.out, className: 'bg-accent' },
    { key: 'none', label: tr("لم يسجّلوا بعد"), count: n.none, className: 'bg-warn' }, { key: 'absent', label: tr("غائبون"), count: n.absent, className: 'bg-bad-solid' }, { key: 'leave', label: tr("إجازة"), count: n.leave, className: 'bg-line-strong' }
  ].filter((x) => x.count);
  const total = items.reduce((a, x) => a + x.count, 0);
  return (
    <Card className="flex flex-col gap-3">
      <PanelTitle title={c.scope === 'team' ? tr("حضور فريقي اليوم") : tr("حضور اليوم")} action={<More to="/attendance/today" label={tr("التفاصيل")} />} />
      {total ? <StackBar label={tr("حضور اليوم")} total={total} items={items} /> : <p className="m-0 text-[13px] text-muted">{tr("لا دوام اليوم")}</p>}
      {n.late > 0 && <p className="m-0 border-t border-line pt-3 text-[13px] text-warn">{tr("{0} حضروا متأخرين", n.late)}</p>}
    </Card>
  );
}

function SetupChecklist({ setup }: { setup: NonNullable<ReturnType<typeof useSummary>['data']>['setup'] }) {
  if (!setup) return null;
  const steps = [
    { done: setup.hasCompany, title: tr("بيانات الشركة"), body: tr("الاسم والعنوان والهاتف، وتظهر في المطبوعات."), to: '/settings/company' },
    { done: setup.usersCount > 1, title: tr("أضف الموظفين"), body: tr("من الموارد البشرية ← الموظفون، ثم أنشئ لكل موظف حساب دخول."), to: '/hr/employees' },
    { done: setup.rolesCount > 0, title: tr("حدّد الصلاحيات"), body: tr("اختر دور كل مستخدم في كل وحدة."), to: '/settings/users' }
  ];
  if (steps.every((x) => x.done)) return null;
  return (
    <Card padded={false}>
      <CardHeader title={tr("تجهيز البوابة")} action={<span className="text-[13px] text-muted">{tr("{0} من {1}", steps.filter((x) => x.done).length, steps.length)}</span>} />
      {steps.map((st) => (
        <Link key={st.title} to={st.to} className="flex items-center gap-3 border-t border-line px-5 py-3.5 text-fg no-underline hover:bg-chip/50">
          <span className={'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ' + (st.done ? 'bg-accent text-on-accent' : 'bg-chip text-muted')}>
            {st.done ? <Icon name="check" size={16} strokeWidth={2.4} /> : <Icon name="chevron" size={16} />}
          </span>
          <span className="flex flex-1 flex-col">
            <span className={'font-semibold ' + (st.done ? 'text-muted line-through' : '')}>{st.title}</span>
            <span className="text-[13px] text-muted">{st.body}</span>
          </span>
        </Link>
      ))}
    </Card>
  );
}

const whole = (f: number) => Math.round(f / 1000).toLocaleString('en-US');
/** مبلغ في مؤشر: الدينار كبير والفلوس والعملة أصغر، بدقة ثلاث خانات */
function Amount({ fils }: { fils: number }) {
  const a = Math.abs(Math.round(fils || 0));
  return <span className="inline-flex items-baseline gap-1 whitespace-nowrap"><span className="ltr">{fils < 0 ? '-' : ''}{Math.floor(a / 1000).toLocaleString('en-US')}<span className="text-[0.62em]">.{String(a % 1000).padStart(3, '0')}</span></span><span className="text-[12px] font-medium text-muted">{tr("د.ك")}</span></span>;
}
