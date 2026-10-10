// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: cover finite and nonnegative page-setup validation.
import { describe, expect, it } from 'vitest'
import { marginsFitPage } from '../src/renderer/page-setup'

describe('page margins', () => {
  it('rejects margins that do not leave the minimum page body', () => {
    expect(marginsFitPage({ top: 720, right: 5000, bottom: 720, left: 5000 }, 10319, 14572)).toBe(
      false,
    )
    expect(marginsFitPage({ top: 720, right: 720, bottom: 720, left: 720 }, 10319, 14572)).toBe(
      true,
    )
  })
})

it('page margin validation rejects negative and nonfinite dimensions', () => {
  const margins = { top: 720, right: 720, bottom: 720, left: 720 }
  expect(marginsFitPage({ ...margins, left: -1 }, 12240, 15840)).toBe(false)
  expect(marginsFitPage({ ...margins, top: -Infinity }, 12240, 15840)).toBe(false)
  expect(marginsFitPage(margins, Infinity, 15840)).toBe(false)
  expect(marginsFitPage(margins, 12240, NaN)).toBe(false)
})
