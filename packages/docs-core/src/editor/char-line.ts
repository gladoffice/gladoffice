// SPDX-License-Identifier: Apache-2.0
import { typedNumber } from '@gladoffice/platform/digits'
import { unitOf } from '@gladoffice/ui/units'
import type { CharLine } from './para-units'

/** the most characters or lines a side takes, as the Paragraph dialog's fields do */
const MOST = 100 * 100

/** "2ch" or the CJK word -> { chars: 200 }, "1line" or the CJK word -> { lines: 100 }; anything else, or more than 100 of them, undefined */
export function parseCharLine(value: string): CharLine | undefined {
  const typed = typedNumber(value)
  if (!typed) return undefined
  const hundredths = Math.round(typed.value * 100)
  if (Math.abs(hundredths) > MOST) return undefined
  const unit = unitOf(typed.rest)
  return unit === 'ch' ? { chars: hundredths } : unit === 'line' ? { lines: hundredths } : undefined
}
