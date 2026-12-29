import { createContext, lazy, Suspense, useContext, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { tr } from '../lib/i18n';
import type { IconName } from '../ui/Icon';
import { useAuth } from './auth';

const TaskDialog = lazy(() => import('../modules/tasks/shared').then((m) => ({ default: m.TaskDialog })));
const LetterDialog = lazy(() => import('../modules/correspondence/shared').then((m) => ({ default: m.LetterDialog })));

type Kind = 'task' | 'letter';
const Ctx = createContext<(k: Kind) => void>(() => {});

/** نماذج الإنشاء من أي مكان: تُفتح فوق الصفحة الحالية دون مغادرتها */
export function QuickCreateProvider({ children }: { children: ReactNode }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const close = () => setKind(null);
  return (
    <Ctx.Provider value={setKind}>
      {children}
      <Suspense fallback={null}>
        {kind === 'task' && <TaskDialog open onClose={close} initial={{}} />}
        {kind === 'letter' && <LetterDialog open onClose={close} initial={{ direction: 'in' }} />}
      </Suspense>
    </Ctx.Provider>
  );
}

export interface QuickAction { key: string; label: string; icon: IconName; words: string; run: () => void }

/** الإجراءات السريعة المتاحة لدور المستخدم، بالترتيب الأكثر استعمالاً */
export function useQuickActions(): QuickAction[] {
  const open = useContext(Ctx);
  const nav = useNavigate();
  const { user, roles } = useAuth();
  return useMemo(() => {
    const admin = !!user?.isSuperAdmin;
    const has = (m: string, ...r: string[]) => admin || (r.length ? r.includes(roles[m]) : !!roles[m]);
    const out: (QuickAction | false)[] = [
      has('tasks') && { key: 'task', label: tr("مهمة جديدة"), icon: 'tasks', words: 'task new', run: () => open('task') },
      has('correspondence') && { key: 'letter', label: tr("تسجيل خطاب وارد"), icon: 'mail', words: 'letter مستند incoming', run: () => open('letter') },
      !!roles.hr && !admin && { key: 'leave', label: tr("طلب إجازة"), icon: 'leave', words: 'leave اجازة', run: () => nav('/hr/leave?new=1') },
      !!roles.hr && !admin && { key: 'overtime', label: tr("طلب عمل إضافي"), icon: 'hourglass', words: 'overtime', run: () => nav('/hr/overtime?new=1') },
      has('crm') && { key: 'client', label: tr("عميل جديد"), icon: 'userPlus', words: 'client', run: () => nav('/crm/clients?new=1') },
      has('crm') && { key: 'project', label: tr("مشروع جديد"), icon: 'briefcase', words: 'project', run: () => nav('/crm/projects?new=1') },
      has('attendance') && { key: 'punch', label: tr("تسجيل الحضور أو الانصراف"), icon: 'fingerprint', words: 'بصمة punch attendance', run: () => nav('/attendance') }
    ];
    return out.filter((x): x is QuickAction => !!x);
  }, [user, roles, nav, open]);
}
