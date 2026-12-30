// SPDX-License-Identifier: Apache-2.0
// Times as the editor shows and reads them (docs/spec/subtitles.md, 9).
import { readTime, writeTime } from '@gladoffice/subtitles-core/document'

/** `00:01:02.500` */
export const clock = (ms: number): string => writeTime(ms, '.')

/** a typed time in ms: a clock time (`1:02.5`, `00:01:02,500`) or seconds (`62.5`); else NaN */
export function parseClock(typed: string): number {
  const text = typed.trim()
  return /^\d+(?:[.,]\d{1,3})?$/.test(text)
    ? Math.round(Number(text.replace(',', '.')) * 1000)
    : readTime(text)
}
