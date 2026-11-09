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
} from '../src/agent-review'

vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))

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
      ['design_check', { brief: '', snapshot: true, sheet: true, overlay: true }],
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
    expect(execute.mock.calls[0]![0].input).toMatchObject({ sheet: true, overlay: true })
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

  it('a round whose fixes lower the badness is kept', async () => {
    const { review, execute } = setup(
      { design_check: checks(measured(m(2, 1, 0)), measured(m(0, 1, 0))) },
      false,
    )
    await review(1)
    expect(await review(3)).toBeNull()
    expect(names(execute)).toEqual(['design_check', 'design_check'])
  })

  it('the blind comparison keeps the version the vision model prefers', async () => {
    // random 0: A is the version before the fixes, B the one after
    const prefer = (letter: string) =>
      vi.fn(async (text: string) => (/A or B/.test(text) ? letter : ''))
    const lookAfter = prefer('B')
    const after = setup(
      { design_check: checks(measured(m(0, 1, 0), 'P'), measured(m(0, 1, 0), 'Q')) },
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
      { design_check: checks(measured(m(0, 2, 0), 'P'), measured(m(0, 1, 0), 'Q')) },
      true,
      false,
      { look: prefer('A'), random: () => 0 },
    )
    await before.review(1)
    await before.review(3)
    expect(names(before.execute)).toEqual(['design_check', 'design_check', 'restore'])
  })

  it('the measures veto a preferred version with more errors or missing facts', async () => {
    const look = vi.fn(async (text: string) => (/A or B/.test(text) ? 'B' : ''))
    const { review, execute } = setup(
      { design_check: checks(measured(m(0, 0, 0), 'P'), measured(m(0, 0, 1), 'Q')) },
      true,
      false,
      { look, random: () => 0 },
    )
    await review(1)
    await review(3)
    expect(names(execute)).toEqual(['design_check', 'design_check', 'restore'])
  })
})
