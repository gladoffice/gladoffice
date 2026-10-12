// SPDX-License-Identifier: Apache-2.0
import { htmlLang, type Lang } from '@gladoffice/i18n'

/** A number as the app language writes it (group and decimal separators, digits). */
export function formatNumber(
  value: number,
  lang: Lang,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(htmlLang(lang), options).format(value)
}

/**
 * A number typed by the user: plain JavaScript notation ("1.5"), or with the app
 * language's digits, grouping and decimal separator ("1,5" in French).
 * NaN otherwise.
 */
export function parseNumber(text: string, lang: Lang): number {
  const trimmed = text.trim()
  if (trimmed === '') return Number.NaN
  const plain = Number(trimmed)
  if (!Number.isNaN(plain)) return plain
  const formatter = new Intl.NumberFormat(htmlLang(lang))
  const digits = new Intl.NumberFormat(htmlLang(lang), { useGrouping: false })
  const normalize = (value: string): string => {
    let result = value.replace(/[\u061c\u200e\u200f]/g, '')
    for (let digit = 0; digit <= 9; digit++) {
      result = result.replaceAll(digits.format(digit), String(digit))
    }
    return result
  }
  const parts = formatter.formatToParts(-12345.6)
  const decimal = parts.find((part) => part.type === 'decimal')?.value ?? '.'
  const group = parts.find((part) => part.type === 'group')?.value
  const minus = parts.find((part) => part.type === 'minusSign')?.value ?? '-'
  let normalized = normalize(trimmed).replaceAll(minus, '-')
  if (group && normalized.includes(group)) {
    const integer = normalized.split(decimal)[0]!.replace(/^[+-]/, '')
    const ungrouped = integer.replaceAll(group, '')
    const grouped = formatter
      .formatToParts(Number(ungrouped))
      .filter((part) => part.type === 'integer' || part.type === 'group')
      .map((part) => part.value)
      .join('')
    if (integer !== normalize(grouped)) return Number.NaN
    normalized = normalized.replaceAll(group, '')
  }
  return Number(normalized.replace(decimal, '.'))
}
