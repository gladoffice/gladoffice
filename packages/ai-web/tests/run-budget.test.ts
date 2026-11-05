// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { AgentMessage } from '@gladoffice/agent-core'
import { RUN_BUDGET_NOTE, withRunBudget } from '../src/run-budget'

const turn = (names: string[], i: number): AgentMessage[] => [
  {
    role: 'assistant',
    text: '',
    toolCalls: names.map((name, j) => ({ id: `c${i}-${j}`, name, input: {} })),
  },
  {
    role: 'tool',
    results: names.map((name, j) => ({ id: `c${i}-${j}`, name, output: 'ok' })),
  },
]
const run = (turns: string[][]): AgentMessage[] => [
  { role: 'user', text: 'make it' },
  ...turns.flatMap((names, i) => turn(names, i)),
]
const lastOutput = (messages: AgentMessage[]) => {
  const last = messages.at(-1)!
  return last.role === 'tool' ? last.results.at(-1)!.output : ''
}

describe('a long run is asked to finish and ask the user', () => {
  it('leaves a short run alone, unchanged', () => {
    const messages = run([['a', 'b'], ['render']])
    expect(withRunBudget(messages)).toBe(messages)
  })
  it('asks after 25 tool calls since the user spoke, without changing the history', () => {
    const messages = run(Array.from({ length: 5 }, () => ['a', 'b', 'c', 'd', 'e']))
    const sent = withRunBudget(messages)
    expect(lastOutput(sent)).toContain(RUN_BUDGET_NOTE)
    expect(lastOutput(messages)).toBe('ok')
    expect(sent.slice(0, -1)).toEqual(messages.slice(0, -1))
  })
  it('asks after render or check calls in 3 turns', () => {
    const messages = run([['render'], ['edit'], ['design_check'], ['edit'], ['slides_audit']])
    expect(lastOutput(withRunBudget(messages))).toContain(RUN_BUDGET_NOTE)
    expect(lastOutput(withRunBudget(messages.slice(0, -2)))).toBe('ok')
  })
  it('counts again from the user’s newest message (Continue)', () => {
    const long = run(Array.from({ length: 5 }, () => ['a', 'b', 'c', 'd', 'e']))
    const messages: AgentMessage[] = [
      ...long,
      { role: 'assistant', text: 'Continue?' },
      ...run([['a']]),
    ]
    expect(lastOutput(withRunBudget(messages))).toBe('ok')
  })
})
