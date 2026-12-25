// SPDX-License-Identifier: Apache-2.0

/** `text` cut to at most `max` UTF-16 units, never between the halves of a surrogate pair */
export const cutText = (text: string, max: number): string =>
  text.length > max ? text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '') : text

/** The same for a model, which is told how much it does not see. */
export const cutTold = (text: string, max: number): string => {
  const shown = cutText(text, max)
  const left = text.length - shown.length
  return left ? `${shown}… (${left} more characters not shown)` : text
}
