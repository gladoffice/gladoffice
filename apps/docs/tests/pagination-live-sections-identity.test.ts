// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { expect, it } from 'vitest'
import { sameSectionInfos } from '@gladoffice/docs-core/pagination-sections'

type SectionInfo = Parameters<typeof sameSectionInfos>[0][number]
const section = (last: number, startType = 'nextPage') =>
  ({ firstBlockIndex: 0, lastBlockIndex: last, startType }) as SectionInfo

it('sections made again with the same content are the same list, others are not', () => {
  const sections = [section(9), section(19), section(29)]
  expect(sameSectionInfos(sections, [section(9), section(19), section(29)])).toBe(true)
  expect(sameSectionInfos(sections, [section(9), section(19, 'evenPage'), section(29)])).toBe(false)
  expect(sameSectionInfos(sections, sections.slice(1))).toBe(false)
})
