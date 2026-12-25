// SPDX-License-Identifier: Apache-2.0
/**
 * What Acrobat's own number, date and special formats show for a stored value (docs/spec/editors/pdf.md, Text in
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

const DATE = /^\s*AFDate_FormatEx\s*\(\s*(["'])([^"'\\]+)\1\s*\)\s*;?\s*$/;
const SPECIAL = /^\s*AFSpecial_Format\s*\(\s*([0-3])\s*\)\s*;?\s*$/;
/** ZIP code, ZIP+4, telephone (seven digits or ten) and social security number. */
const SPECIALS = [
  /^()(\d{5})$/,
  /^(\d{5})(\d{4})$/,
  /^(?:(\d{3}))?(\d{3})(\d{4})$/,
  /^(\d{3})(\d\d)(\d{4})$/,
] as const;

/** `value` as the format `script` shows it; `value` itself when either is anything else. */
export function formattedValue(value: string, script: string): string {
  const date = DATE.exec(script);
  if (date) return formattedDate(value, date[2]!);
  const kind = SPECIAL.exec(script)?.[1];
  if (!kind) return formattedNumber(value, script);
  const parts =
    /^[\d\s(][\d\s().-]*$/.test(value) && SPECIALS[+kind]!.exec(value.replace(/\D/g, ''));
  if (!parts) return value;
  const [first, ...rest] = parts.slice(1);
  if (kind === '2') return (first ? `(${first}) ` : '') + rest.join('-');
  return [first, ...rest].filter(Boolean).join('-');
}

/** A date of numbers, in the order of the format's day, month and year, or year first, with the
 * time when the format has one. */
function formattedDate(value: string, format: string): string {
  const parts = format.match(/m+|d+|y+|H+|h+|M+|s+|t+|[^mdyHhMst]+/g)!;
  // ddd and dddd are the day of the week
  const order = parts.flatMap((part) => (/^([my]+|dd?)$/.test(part) ? [part[0]!] : []));
  const numbers =
    /^(\d{1,4})([-./ ]+)(\d{1,2})\2(\d{1,4})(?: +(\d{1,2}):(\d\d)(?::(\d\d))?(?: *([ap])m)?)?$/i.exec(
      value.trim(),
    );
  // in Acrobat M is a minute; a word in the format is not read here
  const timed = /[HhMst]/.test(format);
  if (
    !numbers ||
    [...order].sort().join('') !== 'dmy' ||
    parts.some(
      (part) => /[a-z]/i.test(part) && !/^(m{1,4}|d{1,4}|yy|yyyy|HH?|hh?|MM?|ss?|tt?)$/.test(part),
    ) ||
    timed !== !!numbers[5]
  )
    return value;
  const [typed, minute, second] = [numbers[5], numbers[6], numbers[7]].map(Number) as [
    number,
    number,
    number,
  ];
  const half = numbers[8]?.toLowerCase();
  if (half && (typed < 1 || typed > 12)) return value;
  const hour = half ? (typed % 12) + (half === 'p' ? 12 : 0) : typed;
  if (hour > 23 || minute > 59 || second > 59) return value;
  const iso = numbers[1]!.length > 2;
  const at = (letter: string) =>
    Number(numbers[[1, 3, 4][(iso ? ['y', 'm', 'd'] : order).indexOf(letter)]!]);
  const [day, month, short] = [at('d'), at('m'), at('y')];
  // Acrobat's turn of the century
  const year = short < 50 ? short + 2000 : short < 100 ? short + 1900 : short;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return value;
  const named = (options: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
  const two = (number: number) => String(number).padStart(2, '0');
  const shown: Record<string, string> = {
    d: String(day),
    dd: two(day),
    ddd: named({ weekday: 'short' }),
    dddd: named({ weekday: 'long' }),
    m: String(month),
    mm: two(month),
    mmm: named({ month: 'short' }),
    mmmm: named({ month: 'long' }),
    yy: two(year % 100),
    yyyy: String(year),
    H: String(hour),
    HH: two(hour),
    h: String(hour % 12 || 12),
    hh: two(hour % 12 || 12),
    M: String(minute),
    MM: two(minute),
    s: String(second || 0),
    ss: two(second || 0),
    t: hour < 12 ? 'a' : 'p',
    tt: hour < 12 ? 'am' : 'pm',
  };
  return parts.map((part) => shown[part] ?? part).join('');
}

function formattedNumber(value: string, script: string): string {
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
