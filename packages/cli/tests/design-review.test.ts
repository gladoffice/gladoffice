// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Outside agents: CLI and MCP, Design review
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const INCH = 914400
const BRIEF = 'Harbor Notes launch. Solo $6 a month, Team $10 a month.'

interface Facts {
  notInBrief: { page: number; value: string }[]
  missing: { value: string }[]
}

describe('design review in the CLI', () => {
  it('design check with a brief lists facts not in the brief and missing ones with the measures', async () => {
    const dir = tempDir()
    const file = join(dir, 'poster.glad')
    expect(
      (await run(['design', 'create', '--blank', '1080x1080', '--out', file, '--json'])).code,
    ).toBe(0)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'addElement',
          page: 0,
          element: { type: 'text', id: 'a', text: 'Solo $6 a month', y: 100 },
        },
        {
          op: 'addElement',
          page: 0,
          element: { type: 'text', id: 'b', text: 'Unlimited notes on iOS', y: 400 },
        },
      ]),
    )
    expect((await run(['design', 'apply', file, '--ops', ops, '--json'])).code).toBe(0)
    // the brief as a file
    const briefFile = join(dir, 'brief.txt')
    writeFileSync(briefFile, BRIEF)
    const detail = (await run(['design', 'check', file, '--brief', briefFile, '--json'])).json()
      .detail as {
      facts: Facts
      measures: { errors: number; notInBrief: number; missing: number; badness: number }
    }
    expect(detail.facts.notInBrief.map((f) => f.value)).toEqual(
      expect.arrayContaining(['unlimited', 'iOS']),
    )
    expect(detail.facts.missing.map((f) => f.value)).toEqual(['$10', 'Team'])
    expect(detail.measures).toMatchObject({
      notInBrief: detail.facts.notInBrief.length,
      missing: 2,
    })
    expect(detail.measures.badness).toBe(
      detail.measures.errors + detail.measures.notInBrief + 2 * detail.measures.missing,
    )
    // the brief as text; without one, no facts
    const inline = (await run(['design', 'check', file, '--brief', BRIEF, '--json'])).json().detail
    expect(inline.facts).toEqual(detail.facts)
    expect((await run(['design', 'check', file, '--json'])).json().detail.facts).toBeUndefined()
  })

  it("slides audit with a brief lists the facts of the slides' text", async () => {
    const dir = tempDir()
    const create = join(dir, 'create.json')
    writeFileSync(
      create,
      JSON.stringify([
        {
          op: 'addElement',
          target: { slide: 0 },
          kind: 'textbox',
          offset: { x: INCH, y: INCH, cx: 8 * INCH, cy: INCH },
          paragraphs: [{ runs: [{ text: 'Team $10 a month, 50 GB', fontSize: 24 }] }],
        },
      ]),
    )
    const out = join(dir, 'deck.pptx')
    expect((await run(['create', '--type', 'pptx', '--ops', create, '--out', out])).code).toBe(0)
    const detail = (await run(['slides', 'audit', out, '--brief', BRIEF, '--json'])).json()
      .detail as {
      facts: Facts
      measures: { missing: number }
    }
    expect(detail.facts.notInBrief).toEqual([expect.objectContaining({ page: 0, value: '50 GB' })])
    expect(detail.facts.missing.map((f) => f.value)).toEqual(['$6', 'Solo'])
    expect(detail.measures.missing).toBe(2)
  })
})
