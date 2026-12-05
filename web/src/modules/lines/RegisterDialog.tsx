import { useRef, useState } from 'react';
import { tr } from '../../lib/i18n';
import { api } from '../../lib/api';
import { errorText, useAction } from '../../lib/useApi';
import { readSheets } from '../../lib/xlsx';
import { Badge, ErrorBox } from '../../ui/Display';
import { Button } from '../../ui/Button';
import { DataTable } from '../../ui/Controls';
import { Select, TextInput } from '../../ui/Field';
import { Dialog } from '../../ui/Overlay';
import { Icon } from '../../ui/Icon';
import { Money } from '../custody/shared';
import { LIN_KEYS, Phone, fitMethod, methodsFor } from './shared';
import type { HolderChoice, LinLookups, PayChoice, PayMethod, RegisterColumn, RegisterPreview, RegisterResult } from './types';

type Sheet = { name: string; rows: string[][] };
type Choice = { sheet?: string; cols?: Partial<Record<RegisterColumn, number>>; date?: string };

const FILES = '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';

/** قيمة قائمة صاحب الخط ↔ اختياره */
const PREFIX = { employee: 'e:', person: 'x:', department: 'd:' } as const;
const holderValue = (h: HolderChoice) => {
  if (h.holderType === 'person' && !h.holderId) return 'new';
  return h.holderType === 'employee' || h.holderType === 'person' || h.holderType === 'department' ? PREFIX[h.holderType] + h.holderId : h.holderType;
};
const holderFrom = (v: string, name: string): HolderChoice => {
  const type = (Object.keys(PREFIX) as (keyof typeof PREFIX)[]).find((k) => v.startsWith(PREFIX[k]));
  if (type) return { holderType: type, holderId: v.slice(2), holderName: '' };
  if (v === 'new' || v === 'other') return { holderType: v === 'new' ? 'person' : 'other', holderId: '', holderName: name.slice(0, 60) };
  return { holderType: 'none', holderId: '', holderName: '' };
};
/** قيمة قائمة من يدفع: الشركة أو صاحب الخط أو «جهة:الاسم» */
const payerValue = (p: PayChoice) => (p.payer === 'party' ? 'p:' + p.partyName : p.payer);

/** استيراد ملف الخطوط: اختيار الملف ← تحديد معنى المستلمين وطرق الدفع ← معاينة ← حفظ */
export function RegisterDialog({ L, onClose }: { L: LinLookups; onClose: () => void }) {
  const [file, setFile] = useState<{ name: string; sheets: Sheet[] } | null>(null);
  const [choice, setChoice] = useState<Choice>({});
  const [preview, setPreview] = useState<RegisterPreview | null>(null);
  const [holders, setHolders] = useState<Record<string, HolderChoice>>({});
  const [pays, setPays] = useState<Record<string, PayChoice>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const commit = useAction<Record<string, unknown>, RegisterResult>('lin.register.commit', {
    invalidate: LIN_KEYS, silentError: true,
    success: (r) => tr("تم الاستيراد. خطوط جديدة: {0} · سُلّمت لأصحابها: {1} · فواتير نُسبت: {2} · مستلمون من خارج الموظفين: {3}", r.added, r.assigned, r.bills, r.people.length),
    onSuccess: onClose
  });

  const run = async (sheets: Sheet[], next: Choice) => {
    const mine = ++seq.current;
    setChoice(next); setError(''); setBusy(true);
    try {
      const r = await api<RegisterPreview>('lin.register.preview', { sheets, ...next });
      if (mine === seq.current) setPreview(r);
    } catch (e) {
      if (mine === seq.current) { setPreview(null); setError(errorText(e)); }
    } finally { if (mine === seq.current) setBusy(false); }
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setPreview(null); setHolders({}); setPays({}); setError('');
    try {
      const sheets = await readSheets(f);
      setFile({ name: f.name, sheets });
      await run(sheets, {});
    } catch {
      setError(tr("تعذّرت قراءة الملف. ارفع ملف Excel (.xlsx) أو CSV."));
    }
  };
  const column = (key: RegisterColumn, value: string) => {
    if (file && preview) run(file.sheets, { ...choice, sheet: preview.sheet, cols: { ...preview.cols, [key]: Number(value) } });
  };

  const holderOf = (key: string): HolderChoice => holders[key] || preview?.holders.find((h) => h.key === key)?.suggest || { holderType: 'none', holderId: '', holderName: '' };
  const payOf = (key: string): PayChoice => pays[key] || preview?.payments.find((p) => p.key === key)?.suggest || { payer: 'company', partyName: '', payMethod: '' };
  const holderName = (key: string) => {
    const h = holderOf(key);
    if (h.holderType === 'employee') return L.employees.find((e) => e.id === h.holderId)?.name || key;
    if (h.holderType === 'department') return L.departments.find((d) => d.id === h.holderId)?.name || key;
    if (h.holderType === 'person' && h.holderId) return L.people.find((x) => x.id === h.holderId)?.name || key;
    return h.holderType === 'none' ? tr("بلا مستلم") : h.holderName;
  };
  /** من سيدفع فعلاً: «صاحب الخط» لقسم أو استخدام باسم حر يصير جهة باسمه */
  const payName = (item: { holderKey: string; payKey: string }) => {
    const p = payOf(item.payKey), h = holderOf(item.holderKey);
    if (p.payer === 'company' || (p.payer === 'holder' && h.holderType === 'none')) return tr("الشركة");
    const who = p.payer === 'party' ? p.partyName : holderName(item.holderKey);
    // لقسم أو استخدام باسم حر لا مخصص: يصير تحصيلاً من جهة باسمه
    const method = p.payer === 'holder' && h.holderType !== 'employee' && h.holderType !== 'person' ? fitMethod(p.payMethod, 'party') : p.payMethod;
    return `${who} · ${L.payMethods.find((m) => m.id === method)?.label || ''}`;
  };

  const count = (state: string) => (preview?.items || []).filter((x) => x.state === state).length;
  const fresh = count('new'), assign = count('assign'), kept = count('keep') + count('cancelled');
  const ready = !!preview && fresh + assign > 0 && !busy;
  const columnOptions = (preview?.columns || []).map((c) => ({ value: String(c.index), label: `${c.label || tr("العمود {0}", c.index + 1)}${c.sample ? ' — ' + c.sample : ''}` }));
  const fields: { key: RegisterColumn; label: string }[] = [
    { key: 'number', label: tr("عمود رقم الهاتف") }, { key: 'holder', label: tr("عمود المستلم (صاحب الخط)") }, { key: 'pay', label: tr("عمود طريقة الدفع") },
    { key: 'usage', label: tr("عمود الجهة (تُحفظ في الملاحظات)") }, { key: 'fee', label: tr("عمود الاشتراك الشهري") }, { key: 'sim', label: tr("عمود رقم الشريحة") }
  ];
  const holderOptions = (key: string) => [
    ...(L.people.some((x) => x.name === key) ? [] : [{ value: 'new', label: tr("خارج الموظفين: {0}", key) }]),
    { value: 'other', label: tr("استخدام باسم «{0}»", key) }, { value: 'none', label: tr("بلا مستلم") },
    ...L.employees.map((e) => ({ value: 'e:' + e.id, label: e.department ? `${e.name} · ${e.department}` : e.name })),
    ...L.people.map((x) => ({ value: 'x:' + x.id, label: tr("خارج الموظفين: {0}", x.name) })),
    ...L.departments.map((d) => ({ value: 'd:' + d.id, label: tr("قسم: {0}", d.name) }))
  ];
  const payerOptions = (key: string, current: PayChoice) => {
    const names = new Set(L.parties.filter((p) => p.active).map((p) => p.name));
    if (key) names.add(key);
    if (current.payer === 'party') names.add(current.partyName);
    return [
      { value: 'company', label: tr("الشركة") }, { value: 'holder', label: tr("صاحب الخط") },
      ...[...names].map((n) => ({ value: 'p:' + n, label: tr("جهة: {0}", n) }))
    ];
  };

  return (
    <Dialog open wide onClose={onClose} title={tr("استيراد ملف الخطوط")}
      footer={<>
        <Button variant="primary" className="flex-1" disabled={!ready} loading={commit.isPending}
          onClick={() => {
            setError('');
            commit.mutate({
              sheets: file!.sheets, sheet: preview!.sheet, cols: preview!.cols, date: preview!.date, fileName: file!.name,
              holders: Object.fromEntries(preview!.holders.map((h) => [h.key, holderOf(h.key)])),
              payments: Object.fromEntries(preview!.payments.map((p) => [p.key, payOf(p.key)]))
            }, { onError: (e) => setError(e.message) });
          }}>{tr("استيراد الخطوط")}</Button>
        <Button variant="ghost" onClick={onClose}>{tr("تراجع")}</Button>
      </>}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line-strong p-4">
          <Icon name="file" />
          <span className="min-w-0 flex-1 text-[13px]">{file ? <b>{file.name}</b> : tr("ملف الخطوط: رقم كل خط ومستلمه (Excel أو CSV)")}</span>
          <Button size="sm" loading={busy} onClick={() => input.current?.click()}>{file ? tr("ملف آخر") : tr("اختيار الملف")}</Button>
          <input ref={input} type="file" accept={FILES} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        {error && <ErrorBox message={error} />}
        {preview && file && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {preview.sheets.length > 1 && (
                <Select label={tr("الورقة")} value={preview.sheet} onChange={(e) => run(file.sheets, { date: preview.date, sheet: e.target.value })}
                  options={preview.sheets.map((s) => ({ value: s.name, label: tr("{0} (الخطوط: {1})", s.name, s.count) }))} />
              )}
              <TextInput label={tr("تاريخ التسليم")} type="date" max={L.today} value={preview.date}
                hint={tr("منه يُحسب صاحب فواتير الأشهر.")} onChange={(e) => { if (e.target.value) run(file.sheets, { ...choice, date: e.target.value }); }} />
              {fields.map((f) => (
                <Select key={f.key} label={f.label} value={String(preview.cols[f.key])} onChange={(e) => column(f.key, e.target.value)}
                  options={f.key === 'number' ? columnOptions : [{ value: '-1', label: tr("لا يوجد") }, ...columnOptions]} />
              ))}
            </div>
            <p className="m-0 rounded-lg bg-chip px-3 py-2 text-[13px]">{tr("خطوط جديدة: {0} · تُسلَّم لأصحابها: {1} · تبقى كما هي: {2}", fresh, assign, kept)}</p>
            {preview.duplicates.length > 0 && (
              <p className="m-0 rounded-lg bg-warn-bg px-3 py-2 text-[13px] text-warn">{tr("أرقام مكررة في الملف، يؤخذ أول سطر لها:")} <span className="num ltr">{preview.duplicates.join(', ')}</span></p>
            )}
            {preview.holders.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="m-0 text-[14px] font-semibold">{tr("المستلمون في الملف ({0})", preview.holders.length)}</h3>
                <p className="m-0 text-[12px] text-muted">{tr("من طابق اسمه موظفاً اختير ملفه، ومن لم يطابق يُسجَّل مستلماً من خارج الموظفين في هذه الوحدة وحدها. راجع الأسماء.")}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {preview.holders.map((h) => (
                    <Select key={h.key} label={tr("{0} (الخطوط: {1})", h.key, h.count)} value={holderValue(holderOf(h.key))}
                      hint={h.similar.length > 0 && holderOf(h.key).holderType === 'person' ? tr("يشبه: {0}. اختره إن كان هو.", h.similar.join('، ')) : undefined}
                      onChange={(e) => setHolders((m) => ({ ...m, [h.key]: holderFrom(e.target.value, h.key) }))} options={holderOptions(h.key)} />
                  ))}
                </div>
              </section>
            )}
            {preview.payments.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="m-0 text-[14px] font-semibold">{tr("طرق الدفع في الملف")}</h3>
                <p className="m-0 text-[12px] text-muted">{tr("حدّد من يدفع في كل قيمة. الجهة غير المسجلة تُنشأ مع الاستيراد.")}</p>
                {preview.payments.map((v) => {
                  const p = payOf(v.key);
                  const set = (next: PayChoice) => setPays((m) => ({ ...m, [v.key]: next }));
                  return (
                    <div key={v.key} className="grid gap-3 sm:grid-cols-2">
                      <Select label={tr("{0} (الخطوط: {1})", v.key || tr("بلا قيمة"), v.count)} value={payerValue(p)} options={payerOptions(v.key, p)}
                        onChange={(e) => {
                          const x = e.target.value, payMethod = p.payMethod || 'recover';
                          set(x === 'company' ? { payer: 'company', partyName: '', payMethod: '' }
                            : x === 'holder' ? { payer: 'holder', partyName: '', payMethod }
                              : { payer: 'party', partyName: x.slice(2), payMethod: fitMethod(payMethod, 'party') });
                        }} />
                      {p.payer !== 'company' && (
                        <Select label={tr("طريقة الدفع")} value={p.payMethod} onChange={(e) => set({ ...p, payMethod: e.target.value as PayMethod })}
                          options={methodsFor(L, p.payer)} />
                      )}
                    </div>
                  );
                })}
              </section>
            )}
            <section className="flex flex-col gap-1">
              <h3 className="m-0 text-[14px] font-semibold">{tr("الخطوط في الملف ({0})", preview.items.length)}</h3>
              <div className="max-h-72 overflow-y-auto rounded-lg border border-line">
                <DataTable minWidth={520} head={[tr("الرقم"), tr("مع من"), tr("من يدفع"), tr("الاشتراك"), tr("الحالة")]}>
                  {preview.items.map((x) => {
                    const work = x.state === 'new' || x.state === 'assign';
                    return (
                      <tr key={x.number}>
                        <td><Phone n={x.number} /></td>
                        <td className="text-[13px]">{work ? holderName(x.holderKey) : x.currentHolder || tr("بلا مستلم")}</td>
                        <td className="text-[13px]">{work ? payName(x) : '—'}</td>
                        <td>{x.fee ? <Money fils={x.fee} /> : '—'}</td>
                        <td>
                          {x.state === 'new' && <Badge tone="ok">{tr("جديد")}</Badge>}
                          {x.state === 'assign' && <Badge tone="info">{tr("يُسلَّم")}</Badge>}
                          {x.state === 'keep' && <Badge tone="neutral">{tr("يبقى كما هو")}</Badge>}
                          {x.state === 'cancelled' && <Badge tone="neutral">{tr("خط ملغى")}</Badge>}
                        </td>
                      </tr>
                    );
                  })}
                </DataTable>
              </div>
            </section>
          </>
        )}
      </div>
    </Dialog>
  );
}
