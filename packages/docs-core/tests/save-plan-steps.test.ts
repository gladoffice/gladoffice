// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { readFileSync } from 'node:fs'
import { parseDocx } from '@gladoffice/docx-engine'
import { expect, it } from 'vitest'
import { blocksToPmDoc, pmDocToSavePlan, pmDocToSavePlanInSteps } from '../src/editor/convert'

it('the save plan in steps equals the plan in one go', async () => {
  const bytes = readFileSync(
    new URL('../../../fixtures/docs/03-tables-basic.docx', import.meta.url),
  )
  const parsed = await parseDocx(new Uint8Array(bytes))
  const doc = blocksToPmDoc(parsed.blocks)
  const paragraph = doc.content!.find((node) => node.type === 'docParagraph')!
  paragraph.content = [{ type: 'text', text: 'Edited table introduction' }]
  expect(doc.content!.some((node) => node.type === 'docTable')).toBe(true)
  const elements = parsed.extras.elements
  const plan = pmDocToSavePlan(doc, parsed.blocks, elements)
  expect(plan.changedCount).toBeGreaterThan(0)
  expect(plan.saveBlockIndexByDocx.has(Number(paragraph.attrs!.docxIndex))).toBe(true)
  const between = async () => {}
  expect(
    await pmDocToSavePlanInSteps(doc, parsed.blocks, elements, [], undefined, between, 0),
  ).toEqual(plan)
})

it('the save plan in steps gives the page back between blocks', async () => {
  const planned: string[] = []
  const doc = {
    type: 'doc',
    content: ['first', 'second', 'third'].map((text) => ({
      get type() {
        planned.push(text)
        return 'docParagraph'
      },
    })),
  }
  const slices: string[][] = []
  const plan = await pmDocToSavePlanInSteps(
    doc,
    [],
    undefined,
    [],
    undefined,
    async () => {
      await Promise.resolve()
      slices.push([...new Set(planned)])
    },
    0,
  )
  expect(slices).toEqual([['first'], ['first', 'second'], ['first', 'second', 'third']])
  expect(plan.saveBlocks).toHaveLength(3)
})
