// SPDX-License-Identifier: Apache-2.0
/**
 * The units number fields show and the values typed into them (docs/spec/shell.md, UI
 * consistency › Units inside number fields). The symbols are the same in every UI language;
 * typing a value with a unit (also a localized word, such as the Chinese for point) converts it to the
 * field's unit.
 */
import { typedNumber } from '@gladoffice/platform/digits'

/** A field's unit, as shown inside it. */
export type Unit =
  | 'pt'
  | 'px'
  | 'cm'
  | 'mm'
  | 'm'
  | 'in'
  | 'ft'
  | 'pi'
  | 'em'
  | '°'
  | '°/s'
  | '%'
  | 's'
  | 'ms'
  | '×'
  | 'ch'
  | 'line'

/**
 * The one exception to untranslated symbols (decision 2026-12-10): Docs' characters
 * and lines read as Word writes them in Chinese, Japanese and Korean. The only table of
 * those labels; a change of wording is a change here.
 */
const CJK_LABELS: Record<string, Partial<Record<Unit, string>>> = {
  zh: { ch: '字符', line: '行' },
  'zh-TW': { ch: '字元', line: '行' },
  ja: { ch: '字', line: '行' },
  ko: { ch: '글자', line: '줄' },
}

/** The unit as a field shows it in UI language `lang`: the symbol, or a CJK word for ch and line. */
export function unitLabel(unit: Unit | '', lang = 'en'): string {
  if (unit !== 'ch' && unit !== 'line') return unit
  return (CJK_LABELS[lang] ?? CJK_LABELS[lang.split('-')[0]!])?.[unit] ?? unit
}

/** Lengths per inch (CSS: 96 px, 72 pt to the inch); m and ft for PDF Measure's scale. */
const PER_INCH: Partial<Record<Unit, number>> = {
  in: 1,
  cm: 2.54,
  mm: 25.4,
  m: 0.0254,
  ft: 1 / 12,
  pt: 72,
  pi: 6,
  px: 96,
}
/** Times per second. */
const PER_SECOND: Partial<Record<Unit, number>> = { s: 1, ms: 1000 }

/** What a user may type after a number, lower case, with the unit it means. */
const WORDS: Record<string, Unit> = {
  pt: 'pt',
  pts: 'pt',
  point: 'pt',
  points: 'pt',
  磅: 'pt',
  点: 'pt',
  ポイント: 'pt',
  포인트: 'pt',
  'b.': 'pt',
  pkt: 'pt',
  pto: 'pt',
  пт: 'pt',
  "נק'": 'pt',
  نقطة: 'pt',
  px: 'px',
  pixel: 'px',
  pixels: 'px',
  像素: 'px',
  ピクセル: 'px',
  픽셀: 'px',
  пикс: 'px',
  cm: 'cm',
  厘米: 'cm',
  釐米: 'cm',
  公分: 'cm',
  センチ: 'cm',
  см: 'cm',
  'ס"מ': 'cm',
  سم: 'cm',
  सेमी: 'cm',
  'ซม.': 'cm',
  mm: 'mm',
  毫米: 'mm',
  公厘: 'mm',
  ミリ: 'mm',
  мм: 'mm',
  'מ"מ': 'mm',
  مم: 'mm',
  मिमी: 'mm',
  'มม.': 'mm',
  m: 'm',
  米: 'm',
  メートル: 'm',
  미터: 'm',
  м: 'm',
  ft: 'ft',
  foot: 'ft',
  feet: 'ft',
  英尺: 'ft',
  フィート: 'ft',
  피트: 'ft',
  фут: 'ft',
  in: 'in',
  inch: 'in',
  inches: 'in',
  '"': 'in',
  '″': 'in',
  英寸: 'in',
  吋: 'in',
  インチ: 'in',
  인치: 'in',
  дюйм: 'in',
  pi: 'pi',
  pica: 'pi',
  picas: 'pi',
  派卡: 'pi',
  пк: 'pi',
  פיקה: 'pi',
  بيكا: 'pi',
  ไพกา: 'pi',
  em: 'em',
  '°': '°',
  deg: '°',
  度: '°',
  '%': '%',
  '％': '%',
  s: 's',
  sec: 's',
  秒: 's',
  ms: 'ms',
  毫秒: 'ms',
  '°/s': '°/s',
  'deg/s': '°/s',
  '×': '×',
  x: '×',
  ch: 'ch',
  char: 'ch',
  chars: 'ch',
  字符: 'ch',
  字元: 'ch',
  字: 'ch',
  文字: 'ch',
  글자: 'ch',
  line: 'line',
  lines: 'line',
  li: 'line',
  行: 'line',
  줄: 'line',
}

/**
 * A typed value for a field that can switch units (Docs' indents in characters, spacing in
 * lines): a number with one of `switchTo` keeps that unit, anything else is read in `unit`.
 */
export function parseUnitChoice(
  text: string,
  unit: Unit,
  switchTo: readonly Unit[],
): { value: number; unit: Unit } | null {
  const typed = typedNumber(text)
  const named = typed && unitOf(typed.rest)
  if (named && named !== unit && switchTo.includes(named))
    return { value: typed.value, unit: named }
  const value = parseUnitValue(text, unit)
  return value === null ? null : { value, unit }
}

/** The unit a typed word stands for (in full-width letters too), or null. */
export function unitOf(word: string): Unit | null {
  const typed = word.trim().toLowerCase()
  return WORDS[typed] ?? WORDS[typed.normalize('NFKC')] ?? null
}

/** `value` in `from` as `to`, or null when the two do not convert (em to pt). */
export function convertUnit(value: number, from: Unit, to: Unit): number | null {
  if (from === to) return value
  for (const table of [PER_INCH, PER_SECOND]) {
    const a = table[from]
    const b = table[to]
    if (a !== undefined && b !== undefined) return (value / a) * b
  }
  return null
}

/**
 * A typed value in the field's `unit`: a bare number is in that unit, a number with a unit
 * (`16px`, `2,5 cm`, a localized word) converts to it; null for text that is no value or a unit that does
 * not convert. A field with no unit (`''`) takes a bare number only.
 */
export function parseUnitValue(text: string, unit: Unit | ''): number | null {
  const typed = typedNumber(text)
  if (!typed) return null
  const { value, rest } = typed
  if (rest === '') return value
  const from = unitOf(rest)
  if (!from || !unit) return null
  const converted = convertUnit(value, from, unit)
  return converted === null ? null : Number(converted.toFixed(6))
}

/** A value as the field shows it: at most `decimals` places, trailing zeros dropped. */
export function formatUnitValue(value: number, decimals = 2): string {
  const fixed = value.toFixed(decimals)
  const text = fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed
  return text === '-0' || text === '' ? '0' : text
}
