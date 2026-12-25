// SPDX-License-Identifier: Apache-2.0
/**
 * What Acrobat's own number formats show for a stored value (docs/spec/editors/pdf.md, Text in
 * any script). The call is read, never run: a form's scripts need the user's leave.
 */

/** AFNumber_Format(decimals, separators, negative, –, currency, before) or AFPercent_Format(decimals, separators). */
const CALL =
  /^\s*AF(Number|Percent)_Format\s*\(\s*(\d{1,2})\s*,\s*([0-4])\s*(?:,\s*([0-3])\s*,\s*\d+\s*,\s*("(?:\\.|[^"\\])*")\s*,\s*(true|false)\s*)?\)\s*;?\s*$/;
/** The thousands and decimal marks of each separator style. */
const MARKS = [',.', ' .', '.,', ' ,', "'."] as const;

/** A format script that writes 1.234,56 or 1234,56, also among other code. */
export const DECIMAL_COMMA = /AF(?:Number|Percent)_Format\s*\(\s*\d+\s*,\s*[23]\b/;

/**
 * What a person who types `value` into a field with the format `script` means: with a decimal comma
 * 1.500 is 1500, though a calculated result written so is one and a half. 0.500 groups nothing.
 */
export const typedNumber = (value: string, script: string): string =>
  DECIMAL_COMMA.test(script)
    ? value.replace(/^([^\d.,]*[1-9]\d{0,2})\.(\d{3}[^\d.,]*)$/, '$1$2')
    : value;

/** `value` as the format `script` shows it; `value` itself when either is anything else. */
export function formattedNumber(value: string, script: string): string {
  const call = CALL.exec(script);
  if (!call) return value;
  const [, kind, decimals, style, negative, quoted = '""', before] = call;
  const [thousands, decimal] = MARKS[Number(style)]!;
  // with a decimal comma, 1.500 may be either amount
  if (decimal === ',' && /^-?\d{1,3}\.\d{3}$/.test(value)) return value;
  const plain = decimal === ',' ? value.replace(',', '.') : value;
  if (!/^-?\d+(\.\d+)?$/.test(plain)) return value;
  let currency: string;
  try {
    currency = JSON.parse(quoted) as string;
  } catch {
    return value;
  }
  const percent = kind === 'Percent';
  const digits = Number(decimals);
  const amount = new Intl.NumberFormat('en-US', {
    style: percent ? 'percent' : 'decimal',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
    .format(Math.abs(Number(plain)))
    .replace(/[,.]/g, (mark) => (mark === ',' ? thousands!.trim() : decimal!));
  const shown = before === 'true' ? currency + amount : amount + currency;
  if (Number(plain) >= 0) return shown;
  // the red of the other styles is lost, so the minus says it
  return negative === '2' || negative === '3' ? `(${shown})` : `-${shown}`;
}
