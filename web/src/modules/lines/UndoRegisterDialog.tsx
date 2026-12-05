import { tr } from '../../lib/i18n';
import { useAction, useApi } from '../../lib/useApi';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Overlay';
import { ErrorBox, Loader } from '../../ui/Display';
import { LIN_KEYS } from './shared';

type UndoLine = { number: string; holderName: string };
type UndoPlan = { lines: UndoLine[]; kept: UndoLine[]; people: string[]; parties: string[] };

/** يعرض ما سيحذفه التراجع عن استيراد ملف الخطوط، ثم يحذفه بعد التأكيد */
export function UndoRegisterDialog({ onClose }: { onClose: () => void }) {
  const q = useApi<UndoPlan>('lin.register.undo.preview', {}, { gcTime: 0 });
  const undo = useAction<{ expect: number }, UndoPlan>('lin.register.undo', {
    invalidate: LIN_KEYS, success: (r) => tr("حُذفت الخطوط: {0}", r.lines.length), onSuccess: onClose
  });
  const plan = q.data;
  const count = plan?.lines.length || 0;
  return (
    <Dialog open onClose={onClose} title={tr("التراجع عن استيراد ملف الخطوط")}
      footer={<>
        {count > 0 && <Button variant="danger" className="flex-1" loading={undo.isPending} onClick={() => undo.mutate({ expect: count })}>{tr("حذف الخطوط: {0}", count)}</Button>}
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
      </>}>
      {q.isError ? <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} /> : !plan ? <Loader /> : (
        <div className="flex flex-col gap-3">
          {count === 0 ? <p className="m-0">{tr("لا خطوط من ملف الخطوط يمكن حذفها.")}</p> : <>
            <p className="m-0">{tr("تُحذف نهائياً الخطوط التي أضافها ملف الخطوط ولم تتغير بعده، مع سجل أصحابها. لا يمكن استرجاعها إلا باستيراد الملف من جديد.")}</p>
            <Lines title={tr("ستُحذف: {0}", count)} lines={plan.lines} />
            {plan.people.length > 0 && <p className="m-0 text-[14px]">{tr("ويُحذف من المستلمين: {0}", plan.people.join('، '))}</p>}
            {plan.parties.length > 0 && <p className="m-0 text-[14px]">{tr("ويُحذف من الجهات: {0}", plan.parties.join('، '))}</p>}
          </>}
          {plan.kept.length > 0 && <>
            <Lines title={tr("ستبقى: {0}", plan.kept.length)} lines={plan.kept} />
            <p className="m-0 text-[13px] text-muted">{tr("يبقى الخط إن كان له فواتير، أو تغيّر بعد الاستيراد، أو لم يُضفه ملف الخطوط.")}</p>
          </>}
        </div>
      )}
    </Dialog>
  );
}

function Lines({ title, lines }: { title: string; lines: UndoLine[] }) {
  return (
    <section>
      <h3 className="m-0 mb-1 text-[14px] font-semibold">{title}</h3>
      <ul className="m-0 max-h-48 list-none overflow-y-auto rounded-lg border border-line p-0 text-[14px]">
        {lines.map((l) => (
          <li key={l.number} className="flex justify-between gap-3 border-b border-line px-3 py-1.5 last:border-b-0">
            <bdi dir="ltr" className="tabular-nums">{l.number}</bdi>
            <span className="min-w-0 truncate text-muted">{l.holderName || tr("بلا مستلم")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
