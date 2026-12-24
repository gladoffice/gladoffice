// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GUIDE_EDITS } from '../../src/glad/guide'
import { OP_DOCS, opGuide } from '../../src/op-docs'

const upstream = (group: string) =>
  readFileSync(new URL(`../../src/prompts/ops/${group}.md`, import.meta.url), 'utf8')

describe('our words in the op guides', () => {
  it("each edit finds upstream's words, once", () => {
    const missed = GUIDE_EDITS.filter(([group, from]) => upstream(group).split(from).length !== 2)
    expect(missed.map(([group, from]) => `${group}: ${from}`)).toEqual([])
  })

  it('no guide names the other product or a tool only it has', () => {
    for (const group of new Set(GUIDE_EDITS.map(([g]) => g)))
      expect(opGuide(group)).not.toMatch(/GenOffice|edit_chart|SPDX/)
  })

  it('charts are edited with setChart, and layouts are added, renamed and removed', () => {
    expect(OP_DOCS.setChart!.aiCallable).toBeUndefined()
    expect(OP_DOCS.addChart!.sig).toContain('"column"')
    expect(Object.keys(OP_DOCS)).toEqual(
      expect.arrayContaining(['addLayout', 'renameLayout', 'removeLayout']),
    )
  })
})
