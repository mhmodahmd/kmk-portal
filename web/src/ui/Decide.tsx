import { tr } from '../lib/i18n';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import { Button } from './Button';
import { Textarea } from './Field';
import { Dialog } from './Overlay';

/** تأكيد إجراء مع سبب إلزامي (حذف، إلغاء) */
export function ReasonDialog({ open, onClose, title, label, confirmLabel, danger, onConfirm, children }: {
  open: boolean; onClose: () => void; title: string; label: string; confirmLabel: string; danger?: boolean;
  onConfirm: (reason: string) => Promise<unknown>; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setReason(''); setError(''); setBusy(false); } }, [open]);
  const go = async () => {
    if (!reason.trim()) { setError(tr("اكتب السبب.")); return; }
    setBusy(true); setError('');
    try { await onConfirm(reason.trim()); onClose(); }
    catch (e) { setError(e instanceof ApiError ? e.message : tr("تعذّر تنفيذ الإجراء.")); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={title} onSubmit={go}
      footer={<>
        <Button type="submit" variant={danger ? 'danger' : 'primary'} className="flex-1" loading={busy}>{confirmLabel}</Button>
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
      </>}>
      <div className="flex flex-col gap-4">
        {children}
        <Textarea label={label} required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        {error && <div role="alert" className="rounded-lg bg-bad-bg px-3 py-2.5 text-bad">{error}</div>}
      </div>
    </Dialog>
  );
}
