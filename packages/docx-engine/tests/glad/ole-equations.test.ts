// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md (Budgets): the readers of old equations and of SmartArt load on use. The
// mocks' factories run on a module's first import, and the tests run in order.
import { expect, it, vi } from 'vitest'
import { parseDocx } from '../../src/index'
import { isMathTypeProgId, oleBytesToOmml } from '../../src/glad/ole-equations'
import { buildDocx } from '../helpers/build-docx'

const loaded = vi.hoisted(() => [] as string[])
vi.mock('../../src/mtef', async (original) => {
  loaded.push('mtef')
  return original()
})
vi.mock('../../src/glad/diagram-parts', async (original) => {
  loaded.push('diagram-parts')
  return original()
})

it('a document without old equations or SmartArt loads neither reader', async () => {
  const before = loaded.length
  const doc = await parseDocx(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Plain</w:t></w:r></w:p>' }),
  )
  expect(doc.blocks.length).toBeGreaterThan(0)
  expect(loaded.slice(before)).toEqual([])
})

it('the light ProgID check agrees with the reader, which bytes it cannot read leave null', async () => {
  const mtef = await import('../../src/mtef')
  for (const kind of ['2', '3', '4', 'DSMT3', 'dsmt4', 'DSMT7', 'DSMT5', '3x'])
    for (const id of [`Equation.${kind}`, `equation.${kind}`, `x.Equation.${kind}`])
      expect(isMathTypeProgId(id), id).toBe(mtef.isMathTypeProgId(id))
  for (const id of ['Equation', 'Excel.Sheet.12', '', undefined])
    expect(isMathTypeProgId(id), String(id)).toBe(mtef.isMathTypeProgId(id))
  expect(await oleBytesToOmml(new Uint8Array(4))).toBeNull()
})
