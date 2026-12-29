import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { tr } from '../../lib/i18n';
import { useAction } from '../../lib/useApi';
import type { Review } from '../../lib/types';
import { Icon } from '../../ui/Icon';
import { useToast } from '../../ui/Overlay';
import { ReviewBody, ReviewDecision, type DecisionInput } from '../../ui/Review';
import { ActDialog, CHAIN_KEYS } from '../correspondence/Chain';

const DONE = { approve: tr("سُجّل الاعتماد"), return: tr("أُعيد الطلب للتعديل"), reject: tr("سُجّل الرفض") };

/** الطلب وقراره: في صندوق الموافقات وصفحة السلسلة. onDone بعد حفظ القرار */
export function ReviewPanel({ r, onDone }: { r: Review; onDone: () => void }) {
  const [other, setOther] = useState<'ask' | 'forward' | null>(null);
  const nav = useNavigate();
  const toast = useToast();
  const decide = useAction<Record<string, unknown>>('inbox.decide', { invalidate: ['att.records', 'att.board', ...CHAIN_KEYS], silentError: true });
  const save = async (d: DecisionInput) => {
    await decide.mutateAsync({ kind: r.kind, id: r.refId, ...d });
    toast(DONE[d.action]);
    const then = d.action === 'approve' && r.actions.find((a) => a.id === 'approve')?.then;
    if (then) nav(then); else onDone();
  };
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ReviewBody r={r} />
      {r.link && <Link to={r.link.to} className="inline-flex min-h-11 items-center self-start px-1 font-semibold gap-1 text-accent-fg no-underline sm:min-h-0">{r.link.label}<Icon name="chevron" size={16} /></Link>}
      <ReviewDecision r={r} onDecide={save} onOther={r.chain ? setOther : undefined} />
      {other && r.chain && <ActDialog kind={other} wf={r.chain} approveLabel="" onClose={() => setOther(null)} onDone={() => { setOther(null); onDone(); }} />}
    </div>
  );
}
