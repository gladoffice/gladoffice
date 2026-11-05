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
      ['design_check', { overlay: true }],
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
      ['design_check', {}],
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
    expect(execute).toHaveBeenCalledTimes(1)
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
    expect(execute).toHaveBeenCalledTimes(1)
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
