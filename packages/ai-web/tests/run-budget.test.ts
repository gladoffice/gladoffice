// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { REVIEW_PREFIX, type AgentMessage } from '@gladoffice/agent-core'
import { RUN_BUDGET_NOTE, withRunBudget } from '../src/run-budget'
import { LAST_ROUND } from '../src/agent-review'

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

  it('a building run is not cut short before its first version is checked', () => {
    const reads = Array.from({ length: 4 }, () => [
      'guide',
      'measure_text',
      'measure_text',
      'measure_text',
      'measure_text',
    ])
    // 20 reads, the build, then a check, edit, check, edit … rebuild of 7 slides
    const fixes = Array.from({ length: 5 }, () => [
      ['design_check'],
      ['design_apply', 'design_apply'],
    ]).flat()
    const building = run([...reads, ['write_content'], ...fixes])
    expect(lastOutput(withRunBudget(building))).toBe('ok')
    // the same calls without a build are a long run
    expect(lastOutput(withRunBudget(run([...reads, ['design_apply'], ...fixes])))).toContain(
      RUN_BUDGET_NOTE,
    )
  })
  it('a building run is asked after 6 look turns or 40 calls after its first build', () => {
    const fixes = (n: number) =>
      Array.from({ length: n }, () => [['render'], ['design_apply']]).flat()
    expect(lastOutput(withRunBudget(run([['write_design'], ...fixes(5)])))).toBe('ok')
    expect(lastOutput(withRunBudget(run([['write_design'], ...fixes(6)])))).toContain(
      RUN_BUDGET_NOTE,
    )
    const edits = Array.from({ length: 8 }, () => ['a', 'b', 'c', 'd', 'e'])
    expect(lastOutput(withRunBudget(run([['deck_build'], ...edits])))).toContain(RUN_BUDGET_NOTE)
    expect(lastOutput(withRunBudget(run([['deck_build'], ...edits.slice(1)])))).toBe('ok')
    // a second build does not start the count again
    expect(
      lastOutput(
        withRunBudget(run([['write_content'], ...fixes(3), ['write_content'], ...fixes(3)])),
      ),
    ).toContain(RUN_BUDGET_NOTE)
  })
  it('a review round restarts the count in build mode', () => {
    const fixes = (n: number) =>
      Array.from({ length: n }, () => [['render'], ['design_apply']]).flat()
    const review = (turns: string[][]): AgentMessage[] => [
      { role: 'assistant', text: 'Done.' },
      { role: 'user', text: `${REVIEW_PREFIX}\nFindings` },
      ...turns.flatMap((names, i) => turn(names, 100 + i)),
    ]
    // five look turns before and five after the round: neither stretch is over 6
    const built = [...run([['write_design'], ...fixes(5)]), ...review(fixes(5))]
    expect(lastOutput(withRunBudget(built))).toBe('ok')
    expect(lastOutput(withRunBudget([...built, ...turn(['render'], 200)]))).toContain(
      RUN_BUDGET_NOTE,
    )
    // an edit run that never built: after the round the build limits apply (3 looks are fine)
    const edited = [...run([['design_apply'], ['render']]), ...review(fixes(3))]
    expect(lastOutput(withRunBudget(edited))).toBe('ok')
  })
  it('a page built with design ops counts as the first full build', () => {
    const created = (n: number) =>
      JSON.stringify({
        applied: true,
        records: Array.from({ length: n }, (_, i) => ({ op: 'addElement', created: `e${i}` })),
      })
    const adding = (i: number, n: number): AgentMessage[] => [
      {
        role: 'assistant',
        text: '',
        toolCalls: [{ id: `a${i}`, name: 'design_apply', input: {} }],
      },
      { role: 'tool', results: [{ id: `a${i}`, name: 'design_apply', output: created(n) }] },
    ]
    const looks = (n: number) =>
      Array.from({ length: n }, () => [['render'], ['design_apply']]).flat()
    // two batches of 5 new elements, then 5 look turns: built, under the build limit of 6
    const built: AgentMessage[] = [
      { role: 'user', text: 'make a site' },
      ...turn(['render'], 0),
      ...adding(1, 5),
      ...adding(2, 5),
      ...looks(5).flatMap((names, i) => turn(names, 10 + i)),
    ]
    expect(lastOutput(withRunBudget(built))).toBe('ok')
    // small edits that add fewer than 8 elements are not a build: 3 look turns are the limit
    const edits: AgentMessage[] = [
      { role: 'user', text: 'fix it' },
      ...adding(1, 2),
      ...looks(3).flatMap((names, i) => turn(names, 10 + i)),
    ]
    expect(lastOutput(withRunBudget(edits))).toContain(RUN_BUDGET_NOTE)
  })
  it('a deck with empty pages left is still building', () => {
    const result = (n: number, empty: number[]) =>
      JSON.stringify({
        applied: true,
        records: Array.from({ length: n }, (_, i) => ({ op: 'addElement', created: `e${i}` })),
        ...(empty.length ? { emptyPages: empty } : {}),
      })
    const adding = (i: number, n: number, empty: number[]): AgentMessage[] => [
      {
        role: 'assistant',
        text: '',
        toolCalls: [{ id: `a${i}`, name: 'design_apply', input: {} }],
      },
      { role: 'tool', results: [{ id: `a${i}`, name: 'design_apply', output: result(n, empty) }] },
    ]
    const looks = (i: number, n: number) =>
      Array.from({ length: n }, (_, j) => turn(['render'], i + j)).flat()
    // five new pages and slide 1 (10 created), 5 looks; slide 2, 5 looks; ... each slide gets its own count
    const deck: AgentMessage[] = [
      { role: 'user', text: 'make a 5-slide deck' },
      ...adding(1, 10, [2, 3, 4, 5]),
      ...looks(10, 5),
      ...adding(2, 6, [3, 4, 5]),
      ...looks(20, 5),
      ...adding(3, 6, [4, 5]),
      ...looks(30, 5),
    ]
    expect(lastOutput(withRunBudget(deck))).toBe('ok')
    // six looks without an edit while pages are empty: the build limit still holds
    expect(lastOutput(withRunBudget([...deck, ...looks(40, 1)]))).toContain(RUN_BUDGET_NOTE)
    // once no page is empty the count starts and is not restarted by later edits
    const done = [...deck, ...adding(4, 12, []), ...looks(50, 5)]
    expect(lastOutput(withRunBudget(done))).toBe('ok')
    expect(lastOutput(withRunBudget([...done, ...adding(5, 3, []), ...looks(60, 1)]))).toContain(
      RUN_BUDGET_NOTE,
    )
  })
  it('a score written a few bars at a time is still composing', () => {
    const applying = (i: number, empty: number | null): AgentMessage[] => [
      { role: 'assistant', text: '', toolCalls: [{ id: `m${i}`, name: 'music_apply', input: {} }] },
      {
        role: 'tool',
        results: [
          {
            id: `m${i}`,
            name: 'music_apply',
            output: JSON.stringify({
              applied: true,
              issues: 0,
              ...(empty === null ? {} : { emptyBars: empty }),
            }),
          },
        ],
      },
    ]
    const reads = (i: number, n: number) =>
      Array.from({ length: n }, (_, j) =>
        turn(['music_read', 'guide', 'music_harmonize'], i + j),
      ).flat()
    // a 12-bar blues, 4 bars a call: bass, then melody; reads between the batches
    const song: AgentMessage[] = [
      { role: 'user', text: 'write a 12-bar blues' },
      ...reads(0, 6),
      ...applying(1, 8),
      ...reads(10, 8),
      ...applying(2, 4),
      ...reads(20, 8),
      ...applying(3, null),
      ...reads(30, 5),
      ...applying(4, 8),
      ...reads(40, 8),
    ]
    expect(lastOutput(withRunBudget(song))).toBe('ok')
    // the same calls without bars left to write are a long run
    const plain = song.map((message) =>
      message.role === 'tool'
        ? {
            ...message,
            results: message.results.map((r) => ({
              ...r,
              output: r.output.replace(/,"emptyBars":\d+/, ''),
            })),
          }
        : message,
    )
    expect(lastOutput(withRunBudget(plain))).toContain(RUN_BUDGET_NOTE)
    // after the last bar is written the build limit of 40 calls holds
    const done = [...song, ...applying(5, null), ...reads(50, 14)]
    expect(lastOutput(withRunBudget(done))).toContain(RUN_BUDGET_NOTE)
  })
  it('a budget-exempt review round does not restart the count', () => {
    const fixes = (n: number) =>
      Array.from({ length: n }, () => [['render'], ['design_apply']]).flat()
    const over = run([['write_design'], ...fixes(6)])
    expect(lastOutput(withRunBudget(over))).toContain(RUN_BUDGET_NOTE)
    const last: AgentMessage[] = [
      ...over,
      { role: 'assistant', text: 'Shall I continue?' },
      { role: 'user', text: `${REVIEW_PREFIX}\n${LAST_ROUND} Findings` },
      ...turn(['design_apply'], 300),
    ]
    expect(lastOutput(withRunBudget(last))).toContain(RUN_BUDGET_NOTE)
  })
})
