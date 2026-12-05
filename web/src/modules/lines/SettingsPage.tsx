import { useState } from 'react';
import { tr } from '../../lib/i18n';
import { useAction } from '../../lib/useApi';
import { Badge, Card, CardHeader, DangerZone, EmptyState, ListRow } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { Checkbox, Form, TextInput, Textarea } from '../../ui/Field';
import { Dialog } from '../../ui/Overlay';
import { kwd } from '../custody/shared';
import { LIN_KEYS, WithLookups } from './shared';
import { UndoRegisterDialog } from './UndoRegisterDialog';
import type { LinLookups, Party, Person } from './types';

/** المستلمون من خارج الموظفين، والجهات الدافعة، وبيانات العقد مع زين */
export default function LinSettingsPage() {
  return <WithLookups>{(L) => <Settings L={L} />}</WithLookups>;
}

function Settings({ L }: { L: LinLookups }) {
  const [editing, setEditing] = useState<{ party: Party | null } | null>(null);
  const [person, setPerson] = useState<{ person: Person | null } | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [contractNo, setContractNo] = useState(L.settings?.contractNo || '');
  const [accountNo, setAccountNo] = useState(L.settings?.accountNo || '');
  const save = useAction('lin.settings.save', { invalidate: LIN_KEYS, success: tr("تم الحفظ") });
  const remove = useAction('lin.party.remove', { invalidate: LIN_KEYS, success: tr("حُذفت الجهة") });
  const removePerson = useAction('lin.person.remove', { invalidate: LIN_KEYS, success: tr("حُذف المستلم") });
  return (
    <div className="flex flex-col gap-3">
      <Card padded={false}>
        <CardHeader title={tr("المستلمون من خارج الموظفين")} action={<Button size="sm" icon="plus" onClick={() => setPerson({ person: null })}>{tr("مستلم")}</Button>} />
        {L.people.length === 0 ? <EmptyState title={tr("لا مستلمين من خارج الموظفين")} body={tr("من يستلم خطاً وليس في الموارد البشرية يُسجَّل هنا، عند تسجيل الخط أو من ملف الخطوط.")} /> : L.people.map((x) => (
          <ListRow key={x.id} title={x.name}
            sub={[tr("الخطوط: {0}", x.lines), x.due ? tr("المستحق عليه {0}", kwd(x.due)) : '', x.phone].filter(Boolean).join(' · ')}
            note={x.notes}
            actions={<>
              <Button size="sm" variant="ghost" icon="edit" aria-label={tr("تعديل {0}", x.name)} onClick={() => setPerson({ person: x })} />
              {x.lines === 0 && x.due === 0 && <Button size="sm" variant="ghost" icon="trash" aria-label={tr("حذف {0}", x.name)} onClick={() => removePerson.mutate({ id: x.id })} />}
            </>} />
        ))}
      </Card>
      <Card padded={false}>
        <CardHeader title={tr("الجهات الدافعة")} action={<Button size="sm" icon="plus" onClick={() => setEditing({ party: null })}>{tr("جهة")}</Button>} />
        {L.parties.length === 0 ? <EmptyState title={tr("لا جهات بعد")} body={tr("أضف الجهات التي تدفع فواتير بعض الخطوط، لتختارها عند تسجيل الخط.")} /> : L.parties.map((p) => (
          <ListRow key={p.id} title={p.name}
            sub={[tr("الخطوط: {0}", p.lines), p.due ? tr("المستحق عليها {0}", kwd(p.due)) : '', p.phone].filter(Boolean).join(' · ')}
            note={p.notes} badge={!p.active ? <Badge>{tr("موقوفة")}</Badge> : undefined}
            actions={<>
              <Button size="sm" variant="ghost" icon="edit" aria-label={tr("تعديل {0}", p.name)} onClick={() => setEditing({ party: p })} />
              {p.lines === 0 && p.due === 0 && <Button size="sm" variant="ghost" icon="trash" aria-label={tr("حذف {0}", p.name)} onClick={() => remove.mutate({ id: p.id })} />}
            </>} />
        ))}
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-[16px] font-semibold">{tr("العقد مع زين")}</h2>
        <Form className="flex flex-col gap-3" onSubmit={() => save.mutate({ contractNo, accountNo })}>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput label={tr("رقم العقد")} ltr maxLength={60} value={contractNo} onChange={(e) => setContractNo(e.target.value)} />
            <TextInput label={tr("رقم الحساب")} ltr maxLength={60} value={accountNo} onChange={(e) => setAccountNo(e.target.value)} />
          </div>
          <div><Button type="submit" variant="primary" loading={save.isPending}>{tr("حفظ")}</Button></div>
        </Form>
      </Card>
      <DangerZone label={tr("التراجع عن استيراد ملف الخطوط")} onClick={() => setUndoing(true)} />
      {undoing && <UndoRegisterDialog onClose={() => setUndoing(false)} />}
      {editing && <PartyDialog party={editing.party} onClose={() => setEditing(null)} />}
      {person && <PersonDialog person={person.person} onClose={() => setPerson(null)} />}
    </div>
  );
}

function PartyDialog({ party, onClose }: { party: Party | null; onClose: () => void }) {
  const [name, setName] = useState(party?.name || '');
  const [phone, setPhone] = useState(party?.phone || '');
  const [notes, setNotes] = useState(party?.notes || '');
  const [active, setActive] = useState(party ? party.active : true);
  const save = useAction('lin.party.save', { invalidate: LIN_KEYS, success: tr("تم الحفظ"), onSuccess: onClose });
  return (
    <Dialog open onClose={onClose} title={party ? tr("تعديل الجهة") : tr("جهة جديدة")} onSubmit={() => save.mutate({ id: party?.id, name, phone, notes, active })}
      footer={<><Button type="submit" variant="primary" className="flex-1" loading={save.isPending}>{tr("حفظ")}</Button><Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button></>}>
      <div className="flex flex-col gap-3">
        <TextInput label={tr("اسم الجهة")} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <TextInput label={tr("الهاتف")} ltr inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Textarea label={tr("ملاحظات")} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
        {party && <Checkbox label={tr("فعالة")} description={tr("الموقوفة لا تُختار لخط جديد.")} checked={active} onChange={setActive} />}
      </div>
    </Dialog>
  );
}

function PersonDialog({ person, onClose }: { person: Person | null; onClose: () => void }) {
  const [name, setName] = useState(person?.name || '');
  const [phone, setPhone] = useState(person?.phone || '');
  const [notes, setNotes] = useState(person?.notes || '');
  const save = useAction('lin.person.save', { invalidate: LIN_KEYS, success: tr("تم الحفظ"), onSuccess: onClose });
  return (
    <Dialog open onClose={onClose} title={person ? tr("تعديل المستلم") : tr("مستلم جديد")} onSubmit={() => save.mutate({ id: person?.id, name, phone, notes })}
      footer={<><Button type="submit" variant="primary" className="flex-1" loading={save.isPending}>{tr("حفظ")}</Button><Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button></>}>
      <div className="flex flex-col gap-3">
        <TextInput label={tr("اسم مستلم الخط")} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <TextInput label={tr("الهاتف")} ltr inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Textarea label={tr("ملاحظات")} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
    </Dialog>
  );
}
