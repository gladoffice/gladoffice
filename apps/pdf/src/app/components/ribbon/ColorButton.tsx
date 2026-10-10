// Modified by GladOffice: the hidden colour input stays inside the scrolling ribbon band.
import { useId } from 'react';
import clsx from 'clsx';

export interface ColorButtonProps {
  label: string;
  /** CSS hex colour; null means unset / mixed. */
  value: string | null;
  onChange: (hex: string) => void;
  disabled?: boolean;
  testId?: string;
}

/** A small swatch that opens the native colour picker. */
export function ColorButton({ label, value, onChange, disabled, testId }: ColorButtonProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      title={label}
      // `relative` keeps the visually hidden input inside the label, so the scrolling
      // ribbon band contains it instead of widening the page (docs/spec/pdf-reading-ui.md).
      className={clsx(
        'relative flex h-6 cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-1.5 text-[12px] text-slate-700',
        disabled && 'pointer-events-none opacity-50',
      )}
    >
      <span
        className="h-3.5 w-3.5 rounded-sm border border-slate-400"
        style={{
          background:
            value ?? 'linear-gradient(45deg,#ddd 25%,#fff 25%,#fff 50%,#ddd 50%,#ddd 75%,#fff 75%)',
        }}
      />
      <span className="whitespace-nowrap">{label}</span>
      <input
        id={id}
        data-testid={testId}
        type="color"
        className="sr-only"
        value={value ?? '#000000'}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
