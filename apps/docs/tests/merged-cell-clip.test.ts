// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 9: a vertically merged cell over exact-height rows is
// clipped at the rows' total height, as Word does (corpus tdf128959).
import { expect, it } from 'vitest'
import type { TableCell, TableModel } from '@gladoffice/docx-engine'
import { cellClipTwips } from '@gladoffice/docs-core/editor/convert'

const merged: TableCell = { paras: ['four lines of text'], vMerge: 'restart' } as TableCell
const continued: TableCell = { paras: [''], vMerge: 'continue' } as TableCell

function model(rules: Array<'exact' | 'atLeast'>): TableModel {
  return {
    rows: rules.map((_, i) => [i === 0 ? merged : continued]),
    rowHeightsTwips: rules.map(() => 340),
    rowHeightRules: rules,
  } as TableModel
}

it('a merged cell over exact-height rows clips at their summed height', () => {
  expect(cellClipTwips(model(['exact', 'exact', 'exact']), 0, merged, 3)).toBe(1020)
})

it('a merged cell spanning a row that is not exact grows as before', () => {
  expect(cellClipTwips(model(['exact', 'atLeast', 'exact']), 0, merged, 3)).toBeNull()
})
