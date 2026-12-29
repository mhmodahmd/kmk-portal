import { IS_EN, tr } from '../lib/i18n';
import { forwardRef, useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { dmy, kwDate, parseDmy, typingDmy } from '../lib/format';
import { OptionList, SEARCH_FROM, type Option } from './Combo';
import { Icon } from './Icon';
import { cx } from './cx';

// حد الحقل بتباين 3:1 مع السطح (border-control)، والتركيز بحد وهالة زرقاء
const control = 'aria-[invalid=true]:border-bad w-full h-11 sm:h-[38px] rounded-lg border bg-surface px-3 text-fg placeholder:text-muted/80 outline-none transition-[border-color,box-shadow] focus:border-accent focus:ring-3 focus:ring-accent/20 disabled:bg-chip/60 disabled:text-muted [&:is(input,textarea)]:read-only:bg-sunken';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** خصائص تُمرَّر إلى عنصر الإدخال ليربط التحقق المحلي بالحقل */
export interface FieldBind { onInvalid: (e: FormEvent<Control>) => void; onInput: () => void; 'aria-invalid'?: true }

/** رسالة عربية بدل رسائل المتصفح لقيود الإدخال (required/min/max/type) */
function validityText(el: Control): string {
  const v = el.validity;
  const fmt = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? dmy(s) : s);
  if (v.valueMissing) return el instanceof HTMLSelectElement ? tr("اختر قيمة.") : tr("هذا الحقل مطلوب.");
  if (v.customError) return el.validationMessage;
  if (v.rangeUnderflow && 'min' in el) return tr("الحد الأدنى {0}.", fmt(el.min));
  if (v.rangeOverflow && 'max' in el) return tr("الحد الأقصى {0}.", fmt(el.max));
  if (v.typeMismatch) return el instanceof HTMLInputElement && el.type === 'email' ? tr("بريد إلكتروني غير صحيح.") : tr("الصيغة غير صحيحة.");
  if (v.tooShort && 'minLength' in el) return tr("{0} أحرف على الأقل.", el.minLength);
  return tr("القيمة غير صحيحة.");
}

interface FieldProps { label: string; hint?: string; error?: string; required?: boolean; children: (id: string, describedBy: string | undefined, bind: FieldBind) => ReactNode; className?: string }

/**
 * حقل بتسمية ورسالة. `required` يضيف علامة * ويُظهر الخطأ محلياً عند الإرسال (من Dialog onSubmit أو Form)
 * بدل انتظار رسالة الخادم؛ الخطأ من الخادم يُمرَّر عبر `error`.
 */
export function Field({ label, hint, error, required, children, className }: FieldProps) {
  const id = useId();
  const [local, setLocal] = useState('');
  const shown = error || local;
  const msgId = shown || hint ? id + '-msg' : undefined;
  const bind: FieldBind = {
    onInvalid: (e) => { e.preventDefault(); setLocal(validityText(e.currentTarget)); },
    onInput: () => { if (local) setLocal(''); },
    'aria-invalid': shown ? true : undefined
  };
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-medium">{label}{required && <span aria-hidden="true" className="ms-0.5 text-bad">*</span>}</label>
      {children(id, msgId, bind)}
      {(shown || hint) && (
        <span id={msgId} className={cx('flex items-start gap-1 text-[12px] leading-relaxed', shown ? 'font-medium text-bad' : 'text-muted')}>
          {shown && <Icon name="alert" size={14} className="mt-[2px] shrink-0" />}<span>{shown || hint}</span>
        </span>
      )}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string; ltr?: boolean };

export const TextInput = forwardRef<HTMLInputElement, InputProps>(function TextInput({ label, hint, error, ltr, required, className, ...rest }, ref) {
  if (rest.type === 'date' || rest.type === 'datetime-local') return <DateInput ref={ref} label={label} hint={hint} error={error} required={required} className={className} {...rest} />;
  return (
    <Field label={label} hint={hint} error={error} required={required} className={className}>
      {(id, d, bind) => (
        <input ref={ref} id={id} aria-describedby={d} aria-invalid={!!error || undefined} required={required} {...bind}
          className={cx(control, error ? 'border-bad' : 'border-control', ltr && 'ltr text-right')} {...rest} />
      )}
    </Field>
  );
});

const DATE_PLACEHOLDER = IS_EN ? 'dd/mm/yyyy' : 'يوم/شهر/سنة';

/**
 * حقل التاريخ: يُكتب ويُعرض يوم/شهر/سنة في كل الأجهزة (أداة المتصفح الأصلية تفرض ترتيب لغة الجهاز)،
 * وزر التقويم يفتح أداة المتصفح للاختيار. القيمة المرسلة إلى onChange تبقى ISO (yyyy-mm-dd أو yyyy-mm-ddThh:mm)
 * كما كانت مع input type=date، فلا تتغير النماذج. min/max/required تعمل وتظهر رسائلها تحت الحقل.
 */
const DateInput = forwardRef<HTMLInputElement, InputProps>(function DateInput({ label, hint, error, required, className, type, value, onChange, min, max, disabled, readOnly, ltr: _ltr, placeholder: _ph, ...rest }, ref) {
  const withTime = type === 'datetime-local';
  const iso = String(value ?? '');
  const own = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState(dmy(iso.slice(0, 10)));
  const [time, setTime] = useState(withTime ? iso.slice(11, 16) : '');
  const [seen, setSeen] = useState(iso);
  const emitted = useRef<string | null>(null);
  // قيمة جديدة من خارج الحقل (تعبئة النموذج أو إعادة ضبطه): تُعرض. ما أرسله الحقل نفسه لا يُعاد تنسيقه أثناء الكتابة
  if (iso !== seen) {
    setSeen(iso);
    if (iso !== emitted.current) { setText(dmy(iso.slice(0, 10))); setTime(withTime ? iso.slice(11, 16) : ''); }
  }
  const day = parseDmy(text);
  const minD = min ? String(min).slice(0, 10) : '', maxD = max ? String(max).slice(0, 10) : '';
  const problem = text.trim() && !day ? tr("اكتب التاريخ يوماً/شهراً/سنة، مثل {0}.", dmy(kwDate()))
    : day && minD && day < minD ? tr("الحد الأدنى {0}.", dmy(minD))
    : day && maxD && day > maxD ? tr("الحد الأقصى {0}.", dmy(maxD)) : '';
  useEffect(() => { own.current?.setCustomValidity(problem); }, [problem]);

  const emit = (d: string, t: string) => {
    const v = withTime ? (d && t ? `${d}T${t}` : '') : d;
    if (v === emitted.current && v === iso) return;
    emitted.current = v;
    onChange?.({ target: { value: v }, currentTarget: { value: v } } as unknown as ChangeEvent<HTMLInputElement>);
  };
  const setRefs = (el: HTMLInputElement | null) => {
    own.current = el;
    if (typeof ref === 'function') ref(el); else if (ref) ref.current = el;
  };
  const openPicker = (el: HTMLInputElement) => { try { el.showPicker(); } catch { /* المتصفح يفتحها بالنقر نفسه */ } };
  const locked = disabled || readOnly;
  return (
    <Field label={label} hint={hint} error={error} required={required} className={className}>
      {(id, d, bind) => (
        <div className={cx('grid gap-2', withTime && 'grid-cols-[minmax(0,1fr)_auto]')}>
          <div className="relative">
            <input ref={setRefs} id={id} type="text" inputMode="numeric" autoComplete="off" dir="ltr" maxLength={10} placeholder={DATE_PLACEHOLDER}
              aria-describedby={d} aria-invalid={!!error || undefined} required={required} disabled={disabled} readOnly={readOnly} {...bind} {...rest}
              value={text}
              onChange={(e) => {
                const v = typingDmy(e.target.value);
                setText(v);
                if (!v.trim()) emit('', time);
                else { const p = parseDmy(v); if (p) emit(p, time); }
              }}
              onBlur={(e) => { if (day) setText(dmy(day)); rest.onBlur?.(e); }}
              className={cx(control, 'num text-right', IS_EN ? 'pr-12' : 'pl-12', error ? 'border-bad' : 'border-control')} />
            <span className="absolute end-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted">
              <Icon name="calendar" size={18} />
              {!locked && (
                <input type="date" tabIndex={-1} aria-label={tr("اختيار من التقويم")} title={tr("اختيار من التقويم")}
                  value={day || ''} min={minD || undefined} max={maxD || undefined}
                  onClick={(e) => openPicker(e.currentTarget)}
                  onChange={(e) => { const p = e.target.value; setText(dmy(p)); emit(p, time); bind.onInput(); }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0 text-[16px]" />
              )}
            </span>
          </div>
          {withTime && (
            <input type="time" dir="ltr" required={required} disabled={disabled} readOnly={readOnly} aria-label={tr("الساعة")} value={time}
              onChange={(e) => { setTime(e.target.value); emit(day, e.target.value); }}
              className={cx(control, 'num w-[130px]', error ? 'border-bad' : 'border-control')} />
          )}
        </div>
      )}
    </Field>
  );
});

export function PasswordInput({ label, hint, error, required, className, ...rest }: Omit<InputProps, 'type'>) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label} hint={hint} error={error} required={required} className={className}>
      {(id, d, bind) => (
        <div className="relative">
          <input id={id} type={show ? 'text' : 'password'} aria-describedby={d} aria-invalid={!!error || undefined} required={required} {...bind}
            className={cx(control, 'ltr text-right', IS_EN ? 'pr-12' : 'pl-12', error ? 'border-bad' : 'border-control')} {...rest} />
          <button type="button" onClick={() => setShow(!show)} aria-label={show ? tr("إخفاء كلمة المرور") : tr("إظهار كلمة المرور")}
            className="absolute end-1 top-1/2 -translate-y-1/2 h-9 w-9 inline-flex items-center justify-center rounded-md text-muted hover:text-fg cursor-pointer">
            <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
          </button>
        </div>
      )}
    </Field>
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string; error?: string; options: Option[] };

/**
 * قائمة اختيار. القصيرة بأداة المتصفح، والطويلة (SEARCH_FROM خياراً فأكثر) بقائمة فيها بحث.
 * `onChange` يصل بالشكل نفسه في الحالتين: e.target.value.
 */
export function Select({ label, hint, error, required, options, className, ...rest }: SelectProps) {
  const long = options.length >= SEARCH_FROM && !rest.multiple;
  return (
    <Field label={label} hint={hint} error={error} required={required} className={className}>
      {(id, d, bind) => (long
        ? <LongSelect id={id} describedBy={d} bind={bind} label={label} invalid={!!error} required={required} options={options} {...rest} />
        : (
          <span className="relative">
            <select id={id} aria-describedby={d} aria-invalid={!!error || undefined} required={required} {...bind} className={cx(control, 'cursor-pointer appearance-none pe-9', error ? 'border-bad' : 'border-control')} {...rest}>
              {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
            </select>
            <Icon name="chevronDown" size={16} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted" />
          </span>
        ))}
    </Field>
  );
}

/** زر يفتح قائمة بحث، ومعه select مخفي يحمل القيمة حتى تعمل قيود النموذج (required) ورسائلها كبقية الحقول */
function LongSelect({ id, describedBy, bind, label, invalid, required, options, value, onChange, disabled }: {
  id: string; describedBy?: string; bind: FieldBind; label: string; invalid: boolean; required?: boolean; options: Option[];
} & Pick<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'disabled'>) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const v = String(value ?? '');
  const cur = options.find((o) => o.value === v);
  const pick = (n: string) => {
    onChange?.({ target: { value: n }, currentTarget: { value: n } } as unknown as ChangeEvent<HTMLSelectElement>);
    bind.onInput();
    // يصل إلى الحوار ليعرف أن فيه تعديلاً لم يُحفظ
    btn.current?.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return (
    <span className="relative">
      <button ref={btn} id={id} type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-describedby={describedBy} aria-invalid={invalid || undefined}
        onClick={() => setOpen(!open)} onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); } }}
        className={cx(control, 'flex cursor-pointer items-center gap-2 text-start disabled:cursor-default', invalid ? 'border-bad' : 'border-control', open && 'border-accent ring-3 ring-accent/20')}>
        <span className={cx('min-w-0 flex-1 truncate', !v && 'text-muted')}>{cur?.label || (v ? v : tr("اختر"))}</span>
        <Icon name="chevronDown" size={16} className="shrink-0 text-muted" />
      </button>
      <select tabIndex={-1} aria-hidden="true" required={required} disabled={disabled} value={v} onChange={() => undefined} onInvalid={bind.onInvalid} onFocus={() => btn.current?.focus()}
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0">
        {!cur && <option value={v}>{v}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <OptionList anchor={btn} open={open} onClose={(f) => { setOpen(false); if (f) btn.current?.focus(); }} options={options} value={v} onPick={pick} label={label} />
    </span>
  );
}

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string };

export function Textarea({ label, hint, error, required, className, ...rest }: TextareaProps) {
  return (
    <Field label={label} hint={hint} error={error} required={required} className={className}>
      {(id, d, bind) => <textarea id={id} aria-describedby={d} aria-invalid={!!error || undefined} required={required} {...bind} className={cx(control, 'h-auto py-2.5 min-h-[88px] resize-y', error ? 'border-bad' : 'border-control')} {...rest} />}
    </Field>
  );
}

export function Checkbox({ label, description, checked, onChange, disabled }: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx('flex min-h-11 items-start gap-3 cursor-pointer select-none sm:min-h-0', disabled && 'cursor-default')}>
      <input type="checkbox" className="mt-0.5 h-[18px] w-[18px] accent-accent shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex flex-col">
        <span className={cx('font-medium', disabled && 'text-muted')}>{label}</span>
        {description && <span className="text-[12px] text-muted">{description}</span>}
      </span>
    </label>
  );
}

/**
 * يتحقق من قيود الحقول (required/min/max/type) قبل الإرسال: يُظهر رسالة تحت كل حقل غير صالح
 * وينقل التركيز إلى أوله. يعيد true إن كان النموذج صالحاً.
 */
export function validateForm(form: HTMLFormElement): boolean {
  if (form.checkValidity()) return true;
  const bad = form.querySelector<HTMLElement>(':invalid:not(fieldset)');
  // الحقل الناقص داخل «خيارات إضافية» مطوية: تُفتح ليراه المستخدم
  bad?.closest('details')?.setAttribute('open', '');
  bad?.focus();
  bad?.scrollIntoView?.({ block: 'center' });
  return false;
}

/** نموذج بتحقق محلي: Enter يرسل، والحقول الإلزامية تُعلَّم قبل الوصول إلى الخادم */
export function Form({ onSubmit, children, className }: { onSubmit: () => void; children: ReactNode; className?: string }) {
  return (
    <form noValidate className={className} onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (validateForm(e.currentTarget)) onSubmit(); }}>
      {children}
    </form>
  );
}

/** حقول ثانوية مطوية في نموذج طويل. `summary` يذكر ما بداخلها حتى لا تختفي عن المستخدم */
export function MoreFields({ title = tr("خيارات إضافية"), summary, open, children }: { title?: string; summary?: string; open?: boolean; children: ReactNode }) {
  const [initial] = useState(!!open);
  return (
    <details open={initial} className="group rounded-xl border border-line">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl px-3.5 py-2 hover:bg-chip/50 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-col"><span className="font-semibold">{title}</span>{summary && <span className="text-[12px] text-muted group-open:hidden">{summary}</span>}</span>
        <Icon name="chevronDown" size={18} className="shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-3 border-t border-line p-3.5">{children}</div>
    </details>
  );
}

/** اختيار أكثر من عنصر من قائمة قصيرة (أشخاص غالباً). الزر المختار بعلامة صح لا باللون وحده */
export function ChipPicker({ label, hint, options, value, onChange, legend = true }: { label: string; hint?: string; options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void; legend?: boolean }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className={legend ? 'mb-1.5 text-[13px] font-medium' : 'sr-only'}>{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = value.includes(o.id);
          return (
            <button key={o.id} type="button" aria-pressed={on} onClick={(e) => { onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id]); e.currentTarget.dispatchEvent(new Event('input', { bubbles: true })); }}
              className={cx('inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] transition-colors sm:h-8', on ? 'border-accent bg-accent-soft font-medium text-accent-fg' : 'border-line bg-surface text-fg hover:border-line-strong')}>
              {on && <Icon name="check" size={14} strokeWidth={2.4} />}{o.name}
            </button>
          );
        })}
      </div>
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
    </fieldset>
  );
}
