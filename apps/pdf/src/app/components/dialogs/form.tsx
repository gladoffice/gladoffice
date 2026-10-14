import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { parsePageRanges } from '@/engine/pdfium/pages';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';

const input =
  'h-7 min-w-0 w-full rounded border border-slate-300 bg-white px-2 text-[13px] text-slate-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-400';

export function Field({
  label,
  children,
  hint,
  className,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <label className={clsx('block min-w-0 text-[12px] text-slate-600', className)}>
      <span className="mb-1 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">{children}</div>;
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(input, props.className)} />;
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  ...rest
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <input
      {...rest}
      type="number"
      className={clsx(input, rest.className)}
      value={Number.isFinite(value) ? value : ''}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

export function SelectInput<T extends string>({
  value,
  onChange,
  options,
  ...rest
}: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] } & Omit<
  React.SelectHTMLAttributes<HTMLSelectElement>,
  'value' | 'onChange'
>) {
  return (
    <select
      {...rest}
      className={clsx(input, rest.className)}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  testId,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  testId?: string;
}) {
  return (
    <label className="flex items-center gap-2 text-[13px] text-slate-700">
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5"
      />
      {label}
    </label>
  );
}

export function Radio<T extends string>({
  name,
  value,
  current,
  onChange,
  label,
}: {
  name: string;
  value: T;
  current: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <label className="flex items-center gap-2 text-[13px] text-slate-700">
      <input
        type="radio"
        name={name}
        checked={current === value}
        onChange={() => onChange(value)}
        className="h-3.5 w-3.5"
      />
      {label}
    </label>
  );
}

export function ColorInput({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (hex: string) => void;
  label: string;
}) {
  return (
    <Field label={label}>
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-14 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
      />
    </Field>
  );
}

export type PageScope = 'current' | 'selected' | 'all' | 'range';

export interface PageScopeValue {
  scope: PageScope;
  range: string;
}

/** Resolve a scope choice to page indices (null when the range text is invalid). */
export function resolveScope(v: PageScopeValue): number[] | null {
  const pages = useDocumentStore.getState().pages.length;
  const { currentPage, selectedPages } = useViewStore.getState();
  switch (v.scope) {
    case 'current':
      return [currentPage];
    case 'selected':
      return selectedPages.length ? selectedPages : [currentPage];
    case 'all':
      return Array.from({ length: pages }, (_, i) => i);
    case 'range':
      return parsePageRanges(v.range, pages);
  }
}

/** Which pages an operation applies to. */
export function PageScopeField({
  value,
  onChange,
  allowSelected = true,
}: {
  value: PageScopeValue;
  onChange: (v: PageScopeValue) => void;
  allowSelected?: boolean;
}) {
  const { t } = useTranslation();
  const pages = useDocumentStore((s) => s.pages.length);
  const selected = useViewStore((s) => s.selectedPages.length);
  const valid = value.scope !== 'range' || parsePageRanges(value.range, pages) !== null;
  return (
    <fieldset className="rounded border border-slate-200 p-2">
      <legend className="px-1 text-[12px] text-slate-600">{t('dialogs.scope.title')}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Radio
          name="scope"
          value="all"
          current={value.scope}
          onChange={(scope) => onChange({ ...value, scope })}
          label={t('dialogs.scope.all', { count: pages })}
        />
        <Radio
          name="scope"
          value="current"
          current={value.scope}
          onChange={(scope) => onChange({ ...value, scope })}
          label={t('dialogs.scope.current')}
        />
        {allowSelected && selected > 0 && (
          <Radio
            name="scope"
            value="selected"
            current={value.scope}
            onChange={(scope) => onChange({ ...value, scope })}
            label={t('dialogs.scope.selected', { count: selected })}
          />
        )}
        <Radio
          name="scope"
          value="range"
          current={value.scope}
          onChange={(scope) => onChange({ ...value, scope })}
          label={t('dialogs.scope.range')}
        />
      </div>
      {value.scope === 'range' && (
        <input
          className={clsx(input, 'mt-2', !valid && 'border-red-400')}
          placeholder={t('dialogs.scope.rangePlaceholder')}
          value={value.range}
          data-testid="scope-range"
          onChange={(e) => onChange({ ...value, range: e.target.value })}
        />
      )}
    </fieldset>
  );
}

/** Initial scope: the selection when there is one, else the current page. */
export function defaultScope(prefer: PageScope = 'current'): PageScopeValue {
  const selected = useViewStore.getState().selectedPages;
  const current = useViewStore.getState().currentPage;
  return { scope: selected.length ? 'selected' : prefer, range: String(current + 1) };
}

export const BASE14_OPTIONS = [
  { value: 'Helvetica', label: 'Helvetica' },
  { value: 'Helvetica-Bold', label: 'Helvetica Bold' },
  { value: 'Helvetica-Oblique', label: 'Helvetica Oblique' },
  { value: 'Times-Roman', label: 'Times' },
  { value: 'Times-Bold', label: 'Times Bold' },
  { value: 'Times-Italic', label: 'Times Italic' },
  { value: 'Courier', label: 'Courier' },
  { value: 'Courier-Bold', label: 'Courier Bold' },
] as const;

export function hexToRgba(hex: string, alpha = 255) {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: alpha };
}
