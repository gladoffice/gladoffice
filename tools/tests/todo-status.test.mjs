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

test('buildStatus lists every release with its groups, open items only outside Done', () => {
  const todo = [
    'Updated 2026-10-25.',
    '## Alpha release',
    '### Not started',
    '- [ ] B (2026-10-25)',
    '### In progress',
    '- [ ] A (2026-10-25) — branch: feat/a',
    '### Waiting on the owner',
    '- [ ] Create the repo (2026-10-18)',
    '- [ ] Decide: colours (2026-10-23)',
    '- [x] Closed but not moved (2026-10-23)',
    '### Waiting on Codex quota',
    '- [ ] Classical (2026-10-25)',
    '### Waiting on Claude quota',
    '### Done',
    '- [x] D (2026-10-25) — commit: abc',
    '## Beta release',
    '### Not started',
    '- [ ] Recording (2026-10-25)',
    '## Stable',
    '### Not started',
    '- [ ] F (2026-10-25)',
  ].join('\n')
  const s = buildStatus({ todo, decisions: ['x'], now: 'n' })
  assert.deepEqual(
    s.releases.map((r) => r.label),
    ['Alpha 发布', 'Beta 发布', 'Stable 1.0.0'],
  )
  const alpha = Object.fromEntries(s.releases[0].groups.map((g) => [g.state, g.items]))
  assert.deepEqual(
    s.releases[0].groups.map((g) => g.state),
    ['doing', 'owner', 'codex', 'claude', 'todo', 'done'],
  )
  assert.deepEqual(alpha.doing, [{ title: 'A', decide: false, note: '2026-10-25 · 分支 feat/a' }])
  assert.deepEqual(
    alpha.owner.map((i) => [i.title, i.decide]),
    [
      ['Create the repo', false],
      ['colours', true],
    ],
  )
  assert.deepEqual(alpha.claude, [])
  assert.deepEqual(alpha.done, [{ title: 'D', decide: false, note: '2026-10-25 · 提交 abc' }])
  assert.equal(s.releases[1].groups.find((g) => g.state === 'todo').items[0].title, 'Recording')
  assert.equal(s.releases[2].groups.find((g) => g.state === 'todo').items[0].title, 'F')
  assert.deepEqual(s.decided, ['x'])
})

test('parseDecisions joins wrapped lines and lists the newest first', () => {
  const readme = '- 2026-10-12: one\n  more\n- 2026-10-25: two\n\nother'
  assert.deepEqual(parseDecisions(readme), ['2026-10-25：two', '2026-10-12：one more'])
})
