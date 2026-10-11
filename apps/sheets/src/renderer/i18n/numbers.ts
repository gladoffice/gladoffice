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
 * language's decimal separator ("1,5" in French). NaN otherwise.
 */
export function parseNumber(text: string, lang: Lang): number {
  const trimmed = text.trim()
  if (trimmed === '') return Number.NaN
  const plain = Number(trimmed)
  if (!Number.isNaN(plain)) return plain
  const decimal =
    new Intl.NumberFormat(htmlLang(lang)).formatToParts(1.5).find((part) => part.type === 'decimal')
      ?.value ?? '.'
  return Number(trimmed.replace(decimal, '.'))
}
