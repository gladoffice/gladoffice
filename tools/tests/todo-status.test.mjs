// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import test from 'node:test'
import { buildStatus, parseDecisions, parseItem } from '../todo-status.mjs'

test('parseItem reads the title, date and references of a TODO line', () => {
  assert.deepEqual(parseItem('- [ ] Ship `x` (2026-10-25) — spec: a.md — branch: feat/x'), {
    done: false,
    title: 'Ship x',
    date: '2026-10-25',
    refs: { spec: 'a.md', branch: 'feat/x' },
  })
  assert.equal(parseItem('plain text'), null)
})

test('buildStatus reads the Alpha groups for the launch list and the rest as later', () => {
  const todo = [
    'Updated 2026-10-25. Status: the Alpha release is the web app only.',
    '## Alpha release',
    '### Not started',
    '- [ ] B (2026-10-25)',
    '### In progress',
    '- [ ] A (2026-10-25) — branch: feat/a',
    '### Waiting on the owner',
    '- [ ] Create the repo (2026-10-18)',
    '- [ ] Decide: colours (2026-10-23)',
    '### Waiting on Codex quota',
    '- [ ] Classical (2026-10-25)',
    '### Waiting on Claude quota',
    '- [ ] Translations (2026-10-25)',
    '### Done',
    '- [x] D (2026-10-25) — commit: abc',
    '## Beta release',
    '### Not started',
    '- [ ] Recording (2026-10-25)',
    '### Waiting on the owner',
    '- [ ] Decide: desktop app (2026-10-17)',
    '### Done',
    '- [x] E (2026-10-25)',
    '## Stable',
    '### Not started',
    '- [ ] F (2026-10-25)',
  ].join('\n')
  const s = buildStatus({ todo, decisions: [], now: 'n' })
  assert.match(s.launch.target, /Alpha/)
  assert.deepEqual(
    s.launch.items.map((i) => [i.title, i.state]),
    [
      ['D', 'done'],
      ['A', 'doing'],
      ['Create the repo', 'waiting'],
      ['1 个决定等你拍板（TODO.md → Waiting on the owner）', 'waiting'],
      ['Classical', 'waiting'],
      ['Translations', 'waiting'],
      ['B', 'todo'],
    ],
  )
  assert.deepEqual(
    s.doing.map((i) => i.title),
    ['A'],
  )
  assert.deepEqual(
    s.waiting.map((i) => i.who),
    ['等你', '等你', '等 Codex 额度', '等 Claude 额度'],
  )
  assert.deepEqual(s.later, [
    { title: 'Recording', who: 'Beta' },
    { title: 'Decide: desktop app', who: 'Beta' },
    { title: 'F', who: 'Stable' },
  ])
  assert.deepEqual(s.done, [{ date: '2026-10-25', title: 'D', note: 'abc' }])
})

test('parseDecisions joins wrapped lines and lists the newest first', () => {
  const readme = '- 2026-10-12: one\n  more\n- 2026-10-25: two\n\nother'
  assert.deepEqual(parseDecisions(readme), ['2026-10-25：two', '2026-10-12：one more'])
})
