// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Style and self-review in the dock
import { describe, expect, it, vi } from 'vitest'
import type { AgentToolCall, ToolExecution } from '@gladoffice/agent-core'
import {
  MAX_REVIEW_ROUNDS,
  LAST_ROUND,
  REVIEW_STEP,
  agentStyleLine,
  createDocumentReview,
  critiqueDefects,
} from '../src/agent-review'

const png = (fill: string) => ({ base64: fill.repeat(8), mime: 'image/png' })
const clean = JSON.stringify({
  valid: true,
  errors: [],
  warnings: [],
  counts: { error: 0, warn: 0, info: 1 },
  issues: [],
})
const issues = JSON.stringify({
  valid: true,
  errors: [],
  warnings: [],
  counts: { error: 0, warn: 2, info: 0 },
  issues: [{ n: 1, page: 0, severity: 'warn', message: 'text overlaps' }],
})

function setup(
  tools: Record<string, (call: AgentToolCall) => ToolExecution>,
  pictures: boolean,
  overBudget = false,
  extra: Partial<Parameters<typeof createDocumentReview>[0]> = {},
) {
  const execute = vi.fn((call: AgentToolCall) => {
    const tool = tools[call.name]
    if (!tool) throw new Error(`no ${call.name}`)
    return tool(call)
  })
  const steps: { call: AgentToolCall; execution?: ToolExecution }[] = []
  const review = createDocumentReview({
    execute,
    pictures,
    overBudget: () => overBudget,
    onStep: (call, execution) => steps.push({ call, ...(execution ? { execution } : {}) }),
    ...extra,
  })
  return { review, execute, steps }
}

describe('review before finishing', () => {
  it('the review runs design_check with overlays and renders the first page when it drew none', async () => {
    const { review, execute, steps } = setup(
      {
        design_check: () => ({ output: clean, summary: 'Design is valid' }),
        render: () => ({ output: 'Rendered page 0', summary: 'Rendered', images: [png('B')] }),
      },
      true,
    )
    const turn = await review(1)
    expect(execute.mock.calls.map(([call]) => [call.name, call.input])).toEqual([
      ['design_check', { brief: '', snapshot: true, sheet: true, views: true }],
      ['render', { pages: [0] }],
    ])
    expect(turn?.images).toEqual([png('B')])
    expect(turn?.text).toContain('1 of 2')
    expect(turn?.text).toContain(clean)
    // one Review step: running, then holding the findings
    expect(steps.map((step) => step.call.name)).toEqual([REVIEW_STEP, REVIEW_STEP])
    expect(steps[1]!.execution?.output).toContain(clean)
  })

  it('overlay pictures of problem pages replace the render', async () => {
    const { review, execute } = setup(
      {
        design_check: () => ({ output: issues, summary: '2 issues', images: [png('C'), png('D')] }),
        render: () => ({ output: '', summary: '', images: [png('B')] }),
      },
      true,
    )
    const turn = await review(1)
    expect(execute).toHaveBeenCalledTimes(1)
    expect(turn?.images).toEqual([png('C'), png('D')])
    expect(turn?.text).toContain('text overlaps')
  })

  it('a text-only model gets the findings without pictures', async () => {
    const { review, execute } = setup(
      { design_check: () => ({ output: issues, summary: '2 issues' }) },
      false,
    )
    const turn = await review(1)
    expect(execute.mock.calls.map(([call]) => [call.name, call.input])).toEqual([
      ['design_check', { brief: '', snapshot: true }],
    ])
    expect(turn).not.toBeNull()
    expect(turn?.images).toBeUndefined()
    expect(turn?.text).toContain('text overlaps')
  })

  it('a clean check is skipped for a text-only model', async () => {
    const { review, steps } = setup(
      { design_check: () => ({ output: clean, summary: 'Design is valid' }) },
      false,
    )
    expect(await review(1)).toBeNull()
    // the step still closes
    expect(steps.at(-1)?.execution).toBeDefined()
  })

  it('at most two review rounds run', async () => {
    const { review, execute } = setup(
      { design_check: () => ({ output: issues, summary: '2 issues' }) },
      false,
    )
    expect(MAX_REVIEW_ROUNDS).toBe(2)
    expect(await review(2)).not.toBeNull()
    expect(await review(3)).toBeNull()
    // the third call only checks round 2's result again (to keep the better version)
    expect(execute).toHaveBeenCalledTimes(2)
    expect(execute.mock.calls[1]![0].input).not.toHaveProperty('snapshot')
  })

  it('over the budget one last round runs, then none', async () => {
    const { review, execute } = setup(
      { design_check: () => ({ output: issues, summary: '2 issues' }) },
      false,
      true,
    )
    const turn = await review(1)
    expect(turn?.final).toBe(true)
    expect(turn?.text.startsWith(LAST_ROUND)).toBe(true)
    expect(await review(2)).toBeNull()
    // no second round: only the check that keeps the better version
    expect(execute).toHaveBeenCalledTimes(2)
  })

  it('no round when neither tool gives a result', async () => {
    const { review } = setup(
      {
        design_check: () => ({ output: 'failed', summary: 'failed', isError: true }),
        render: () => ({ output: 'failed', summary: 'failed', isError: true }),
      },
      true,
    )
    expect(await review(1)).toBeNull()
  })

  it('a chosen style is named by id for style_prompt', () => {
    const line = agentStyleLine({ id: 'bauhaus', name: 'Bauhaus' })
    expect(line).toContain('bauhaus')
    expect(line).toContain('Bauhaus')
    expect(line).toContain('style_prompt')
  })
})

/** A design_check result with these measures; its first picture is the contact sheet. */
function measured(
  measures: { errors: number; notInBrief: number; missing: number; badness: number },
  sheet = 'S',
): ToolExecution {
  return {
    output: JSON.stringify({
      valid: true,
      errors: [],
      warnings: [],
      counts: { error: measures.errors, warn: 0, info: 0 },
      issues: [],
      facts: { notInBrief: [], missing: [] },
      measures,
      sheet: 'the first picture: every page, numbered',
    }),
    summary: 'checked',
    images: [png(sheet)],
  }
}
const m = (errors: number, notInBrief: number, missing: number) => ({
  errors,
  notInBrief,
  missing,
  badness: errors + notInBrief + 2 * missing,
})

/** design_check answering with each result in turn (restore answers on its own). */
function checks(...results: ToolExecution[]) {
  let index = 0
  return (call: AgentToolCall): ToolExecution =>
    call.input.restore
      ? { output: '{"restored":true}', summary: 'Restored', mutated: true }
      : results[Math.min(index++, results.length - 1)]!
}
const names = (execute: ReturnType<typeof vi.fn>) =>
  execute.mock.calls.map(([call]) => (call.input.restore ? 'restore' : call.name))

describe('design review in the dock', () => {
  it("the review sends the user's words and asks for the Review line", async () => {
    const { review, execute } = setup(
      { design_check: () => ({ output: issues, summary: '2 issues' }) },
      false,
      false,
      { brief: () => 'A deck for Harbor Notes: Solo $6 a month.' },
    )
    const turn = await review(1)
    expect(execute.mock.calls[0]![0].input).toMatchObject({
      brief: 'A deck for Harbor Notes: Solo $6 a month.',
      snapshot: true,
    })
    expect(turn?.text).toContain('section 11')
    expect(turn?.text).toContain('Review line')
  })

  it("a text-only model gets the vision sibling's critique of the contact sheet", async () => {
    const look = vi.fn(async () => 'Slide 2: the lower half is empty.')
    const { review, execute } = setup({ design_check: () => measured(m(0, 0, 0)) }, false, false, {
      look,
      brief: () => 'Harbor Notes',
    })
    const turn = await review(1)
    expect(execute.mock.calls[0]![0].input).toMatchObject({ sheet: true, views: true })
    expect(look).toHaveBeenCalledOnce()
    const [prompt, images] = look.mock.calls[0]! as unknown as [string, unknown[]]
    expect(prompt).toContain('Harbor Notes')
    expect(images).toEqual([png('S')])
    // the main model reads no pictures: it gets the critique as text
    expect(turn?.images).toBeUndefined()
    expect(turn?.text).toContain('Slide 2: the lower half is empty.')
  })

  it('a round whose fixes raise the badness is restored', async () => {
    const { review, execute, steps } = setup(
      { design_check: checks(measured(m(1, 1, 0)), measured(m(1, 2, 1)), measured(m(1, 1, 0))) },
      false,
    )
    await review(1)
    const second = await review(2)
    expect(names(execute)).toEqual(['design_check', 'design_check', 'restore', 'design_check'])
    expect(second?.text).toMatch(/restored/i)
    expect(steps.some((step) => /restored/i.test(step.execution?.output ?? ''))).toBe(true)
  })

  it.each([
    ['edited', 'the user edited the document meanwhile'],
    ['unchanged', 'they changed nothing'],
    [undefined, 'could not be restored'],
  ])('a restore the editor refuses is said as it is (%s)', async (reason, why) => {
    const answers = checks(measured(m(1, 1, 0)), measured(m(1, 2, 1)), measured(m(1, 1, 0)))
    const { review, steps } = setup(
      {
        design_check: (call) =>
          call.input.restore
            ? { output: JSON.stringify({ restored: false, reason }), summary: '' }
            : answers(call),
      },
      false,
    )
    await review(1)
    const second = await review(2)
    for (const text of [second?.text, steps.at(-1)?.execution?.output]) {
      expect(text).toContain(
        "Round 1's fixes made it worse (badness 2 before, 5 after), but they stay",
      )
      expect(text).toContain(why)
    }
  })

  it('a round whose fixes lower the badness is kept', async () => {
    const { review, execute } = setup(
      { design_check: checks(measured(m(2, 1, 0)), measured(m(0, 1, 0))) },
      false,
    )
    await review(1)
    expect(await review(3)).toBeNull()
    expect(names(execute)).toEqual(['design_check', 'design_check'])
  })

  it('a fix that lowers the badness is kept with one more error', async () => {
    // blind round 23, NEWREV2: 16 invented facts removed, one error added (17 -> 2)
    const look = vi.fn(async (text: string) => (/A or B/.test(text) ? 'A' : ''))
    const { review, execute } = setup(
      { design_check: checks(measured(m(1, 16, 0), 'P'), measured(m(2, 0, 0), 'Q')) },
      true,
      false,
      { look, random: () => 0 },
    )
    await review(1)
    await review(3)
    expect(names(execute)).toEqual(['design_check', 'design_check'])
    // the badness decided: no blind comparison was asked
    expect(look.mock.calls.some(([text]) => /A or B/.test(text as string))).toBe(false)
  })

  it('on equal badness the blind comparison keeps the version the vision model prefers', async () => {
    // random 0: A is the version before the fixes, B the one after
    const prefer = (letter: string) =>
      vi.fn(async (text: string) => (/A or B/.test(text) ? letter : ''))
    const lookAfter = prefer('B')
    const after = setup(
      { design_check: checks(measured(m(1, 0, 0), 'P'), measured(m(0, 1, 0), 'Q')) },
      true,
      false,
      { look: lookAfter, random: () => 0 },
    )
    await after.review(1)
    await after.review(3)
    expect(names(after.execute)).toEqual(['design_check', 'design_check'])
    const [question, pictures] = lookAfter.mock.calls.at(-1)! as unknown as [string, unknown[]]
    expect(question).toMatch(/A or B/)
    expect(pictures).toEqual([png('P'), png('Q')])
    const before = setup(
      { design_check: checks(measured(m(0, 1, 0), 'P'), measured(m(0, 1, 0), 'Q')) },
      true,
      false,
      { look: prefer('A'), random: () => 0 },
    )
    await before.review(1)
    await before.review(3)
    expect(names(before.execute)).toEqual(['design_check', 'design_check', 'restore'])
    // equal badness and no model that can look: the earlier version stays
    const blind = setup({ design_check: checks(measured(m(0, 1, 0)), measured(m(1, 0, 0))) }, false)
    await blind.review(1)
    await blind.review(3)
    expect(names(blind.execute)).toEqual(['design_check', 'design_check', 'restore'])
  })

  it('the vision sibling gets close views of pages with findings or lines near text', async () => {
    const look = vi.fn(async () => 'Slide 5: the dashed route crosses "GENERAL AVAILABILITY".')
    const views = (pictures: boolean) =>
      setup(
        {
          design_check: () => ({
            ...measured(m(1, 0, 0), 'S'),
            images: [png('S'), png('T'), png('U'), png('V'), png('W'), png('X')],
          }),
        },
        pictures,
        false,
        { look },
      )
    const blind = views(false)
    const turn = await blind.review(1)
    const [, images] = look.mock.calls[0]! as unknown as [string, unknown[]]
    expect(images).toHaveLength(6)
    expect(turn?.text).toContain('GENERAL AVAILABILITY')
    // a model that reads pictures gets them as tool pictures, at most 4
    const seeing = views(true)
    expect((await seeing.review(1))?.images).toHaveLength(4)
  })

  it('the critique asks for defects first and at most one small move a page', async () => {
    const look = vi.fn(async () => 'none')
    const { review } = setup({ design_check: () => measured(m(0, 0, 0)) }, false, false, { look })
    await review(1)
    const [prompt] = look.mock.calls[0]! as unknown as [string]
    expect(prompt).toMatch(/defects/i)
    expect(prompt).toMatch(/at most one small/i)
    expect(prompt).toMatch(/never rebuild/i)
  })

  it('the round and the critique ask to tidy the space a removal leaves', async () => {
    // owner decision, 2026-11-09, after blind round 24: deleted facts left empty boxes
    const look = vi.fn(async () => 'none')
    const { review } = setup({ design_check: () => measured(m(0, 1, 0)) }, false, false, { look })
    const turn = await review(1)
    const [prompt] = look.mock.calls[0]! as unknown as [string]
    for (const text of [prompt, turn?.text ?? '']) {
      expect(text).toMatch(/tidy the space/i)
      expect(text).toMatch(/shrink or remove the emptied card, row or box/i)
      expect(text).toMatch(/only a (label or )?heading/i)
    }
  })

  it('a crossing is fixed by moving or scaling, never by deleting the drawing', async () => {
    // owner decision, 2026-11-09, design bench r34/r35: reviews deleted the drawings that
    // carried a page; the emptied area is used again
    const keep = /moving or scaling it or the text, never by deleting the drawing/
    for (const counts of [m(0, 1, 0), m(0, 0, 0)]) {
      const look = vi.fn(async () => 'Defects:\n- p2: a line crosses "Bikes"\nSuggestions:')
      const { review } = setup({ design_check: () => measured(counts) }, false, false, { look })
      const turn = await review(1)
      const [prompt] = look.mock.calls[0]! as unknown as [string]
      for (const text of [prompt, turn?.text ?? '']) {
        expect(text).toMatch(keep)
        expect(text).toMatch(/enlarge the main visual or the facts left to use it again/)
      }
    }
  })

  it('the critique separates defects from suggestions', async () => {
    const look = vi.fn(async () => 'Defects: none')
    const { review } = setup({ design_check: () => measured(m(0, 0, 0)) }, false, false, { look })
    await review(1)
    const [prompt] = look.mock.calls[0]! as unknown as [string]
    expect(prompt).toContain('Defects:')
    expect(prompt).toContain('"Defects: none" alone on its line')
    expect(prompt).toContain('Suggestions:')
    expect(critiqueDefects('Defects: none\nSuggestions:\n- p2: enlarge the title')).toBe('')
    expect(critiqueDefects('**Defects:**\n- none\n\n**Suggestions:**\n- p3: one move')).toBe('')
    expect(
      critiqueDefects('Defects:\n- p2: "Bikes" is clipped\nSuggestions:\n- p4: one move'),
    ).toBe('- p2: "Bikes" is clipped')
    // an answer without the Defects line counts as all defects
    expect(critiqueDefects('p2: "Bikes" is clipped')).toBe('p2: "Bikes" is clipped')
    expect(critiqueDefects('none')).toBe('')
    // r29 REV2b: the reason on the same line is not a defect
    expect(
      critiqueDefects(
        'Defects: none. I checked all six pages: no text is crossed.\n\nSuggestions:\n1. Cover: drop the rule',
      ),
    ).toBe('')
    expect(critiqueDefects('Defects:\nnone on p1\n- p2: "Bikes" is clipped')).not.toBe('')
  })

  it('with badness 0 and no defect named no fix turn is asked', async () => {
    // blind round 28: clean drafts were rearranged and got worse
    const look = vi.fn(
      async () => 'Defects: none\n\nSuggestions:\n- p2: move the cards down to fill the page',
    )
    const { review, execute, steps } = setup(
      { design_check: () => measured(m(0, 0, 0)) },
      false,
      false,
      { look },
    )
    expect(await review(1)).toBeNull()
    expect(names(execute)).toEqual(['design_check'])
    expect(steps.at(-1)?.execution?.output).toMatch(/no defect/i)
  })

  it('with badness 0 a named defect is fixed without design moves', async () => {
    const look = vi.fn(
      async () =>
        'Defects:\n- p2: "Bikes" is clipped at the right edge\n\nSuggestions:\n- p4: set "41%" larger',
    )
    const { review } = setup({ design_check: () => measured(m(0, 0, 0)) }, false, false, { look })
    const turn = await review(1)
    expect(turn?.text).toContain('"Bikes" is clipped at the right edge')
    // suggestions are left out when the badness is 0
    expect(turn?.text).not.toContain('set "41%" larger')
    expect(turn?.text).toMatch(/only the defects/i)
    expect(turn?.text).toMatch(/no design moves/i)
    expect(turn?.text).not.toMatch(/at most one small move/i)
    // a model that reads pictures itself is asked the same
    const seeing = setup({ design_check: () => measured(m(0, 0, 0)) }, true)
    const own = await seeing.review(1)
    expect(own?.text).toMatch(/no design moves/i)
    expect(own?.text).not.toMatch(/at most one small move/i)
  })

  it('on equal badness a fix that only rearranged a clean page is not kept', async () => {
    // blind round 28, REV2: a clean slide's cards shrank into a thin strip, kept on a tie
    const prefersAfter = (critique: string) =>
      vi.fn(async (text: string) => (/A or B/.test(text) ? 'B' : critique))
    // a seeing model, a clean check and no critique: no defect was named
    const own = prefersAfter('')
    const seeing = setup(
      { design_check: checks(measured(m(0, 0, 0), 'P'), measured(m(0, 0, 0), 'Q')) },
      true,
      false,
      { look: own, random: () => 0 },
    )
    await seeing.review(1)
    await seeing.review(3)
    expect(names(seeing.execute)).toEqual(['design_check', 'design_check', 'restore'])
    expect(own.mock.calls.some(([text]) => /A or B/.test(text as string))).toBe(false)
    // a critique that named a defect: the comparison decides, and sees the defect
    const look = prefersAfter('Defects:\n- p2: "Bikes" is clipped\nSuggestions: none')
    const fixed = setup(
      { design_check: checks(measured(m(0, 0, 0), 'P'), measured(m(0, 0, 0), 'Q')) },
      false,
      false,
      { look, random: () => 0 },
    )
    await fixed.review(1)
    await fixed.review(3)
    expect(names(fixed.execute)).toEqual(['design_check', 'design_check'])
    const question = look.mock.calls.find(([text]) => /A or B/.test(text as string))?.[0]
    expect(question).toContain('"Bikes" is clipped')
  })

  // models named design_check's overlaps in their Review line and left them (FAQ text
  // overlap, résumé duplicates on the 1080×1080 canvas; 2026-11-05)
  it('an overlap left from the last round is named as an unresolved defect with its fix op', async () => {
    const overlap = (n: number) => ({
      n,
      check: 'overlap',
      severity: 'warn',
      page: 0,
      ids: ['a1', 'q2'],
      message: 'text "Yes. Every plan" and "Can I cancel" overlap by 600×11 px',
      fix: 'move {"id":"q2","dy":22} clears a1',
    })
    const withOverlap = (n: number): ToolExecution => ({
      output: JSON.stringify({
        valid: true,
        errors: [],
        warnings: [],
        counts: { error: 0, warn: 1, info: 0 },
        issues: [overlap(n)],
        facts: { notInBrief: [], missing: [] },
        measures: m(1, 0, 0),
      }),
      summary: '1 design issue(s)',
    })
    const { review } = setup(
      { design_check: checks(withOverlap(1), withOverlap(1), withOverlap(3)) },
      false,
    )
    const first = await review(1)
    // every overlap is a defect to fix in this turn, with the op its finding names
    expect(first?.text).toMatch(/overlap or crossing finding is a defect/i)
    expect(first?.text).not.toMatch(/unresolved/i)
    const second = await review(2)
    expect(second?.text).toMatch(/unresolved/i)
    expect(second?.text).toContain('move {"id":"q2","dy":22}')
    expect(second?.text).toContain('a1')
  })

  it('a clean draft whose only issue is label-only boxes gets no fix turn', async () => {
    // blind round 28/29, REV2: label boxes squashed into strips scored lower than the originals
    const look = vi.fn(
      async () =>
        'Defects: none\n\nSuggestions:\n- Slide 2: the three dark boxes hold only the labels "Small appliances", "Clothes", "Bikes"',
    )
    const { review, execute } = setup({ design_check: () => measured(m(0, 0, 0)) }, false, false, {
      look,
    })
    expect(await review(1)).toBeNull()
    expect(names(execute)).toEqual(['design_check'])
    const [prompt, images] = look.mock.calls[0]! as unknown as [string, unknown[]]
    expect(prompt).toMatch(/only a label or heading, or otherwise hollow, is a suggestion/i)
    // nothing was fixed yet: no earlier version to compare with
    expect(images).toEqual([png('S')])
  })

  it('after kept fixes the critique sees the version before them and counts a box they emptied as a defect', async () => {
    const look = vi.fn(async () => 'Defects:\n- p2: the card the fixes emptied holds only "Bikes"')
    const { review } = setup(
      { design_check: checks(measured(m(1, 0, 0), 'P'), measured(m(0, 0, 0), 'Q')) },
      false,
      false,
      { look },
    )
    await review(1)
    const turn = await review(2)
    const [prompt, images] = look.mock.calls.at(-1)! as unknown as [string, unknown[]]
    // the round's own picture first, the version before the kept fixes last
    expect(images).toEqual([png('Q'), png('P')])
    expect(prompt).toMatch(/last picture/i)
    expect(prompt).toMatch(/emptied[^.]*is a defect/i)
    expect(turn?.text).toContain('the card the fixes emptied')
  })
})
