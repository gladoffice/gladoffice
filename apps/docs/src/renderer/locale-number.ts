// SPDX-License-Identifier: Apache-2.0
/**
 * A number typed with the locale's group and decimal separators ("1.234,5" in
 * German, "1,234.5" in English); null when the text is empty or not a number.
 */
export function parseLocaleNumber(text: string, locale: string): number | null {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6)
  const group = parts.find((part) => part.type === 'group')?.value ?? ','
  const decimal = parts.find((part) => part.type === 'decimal')?.value ?? '.'
  const digits = new Intl.NumberFormat(locale, { useGrouping: false })
  let raw = text.replace(/[\s\u061c\u200e\u200f]/g, '')
  if (!raw) return null
  for (let digit = 0; digit <= 9; digit++) raw = raw.split(digits.format(digit)).join(String(digit))
  const value = Number(raw.split(group).join('').replace(decimal, '.'))
  return Number.isFinite(value) ? value : null
}
