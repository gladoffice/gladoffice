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

test('buildStatus marks only items whose branch has a worktree as doing', () => {
  const todo = [
    '状态：第一版只上网页版；其余',
    '## Before launch',
    '- [ ] A (2026-10-25) — branch: feat/a',
    '- [ ] B (2026-10-25) — branch: feat/b',
    '- [x] C (2026-10-24)',
    '## Owner',
    '### Before launch',
    '- [ ] 建仓库 (2026-10-18)',
    '- [ ] 决定：颜色 (2026-10-23)',
    '### After launch',
    '- [ ] 决定：桌面版 (2026-10-17)',
    '## After launch',
    '- [ ] 录音 (2026-10-25)',
    '## Waiting on Codex',
    '- [ ] 古典 (2026-10-25)',
    '## Done',
    '- [x] D (2026-10-25) — commit: abc',
  ].join('\n')
  const s = buildStatus({ todo, decisions: [], liveBranches: new Set(['feat/a']), now: 'n' })
  assert.equal(s.launch.target, '第一版只上网页版')
  assert.deepEqual(
    s.launch.items.map((i) => i.state),
    ['doing', 'todo', 'done', 'waiting', 'waiting', 'waiting'],
  )
  assert.deepEqual(
    s.later.map((i) => i.title),
    ['录音', '决定：桌面版'],
  )
  assert.deepEqual(
    s.doing.map((i) => i.title),
    ['A'],
  )
  assert.deepEqual(
    s.waiting.map((i) => i.who),
    ['等你 · 上线前', '等你 · 上线前', '等 Codex 额度 · 上线前'],
  )
  assert.deepEqual(s.done, [{ date: '2026-10-25', title: 'D', note: 'abc' }])
})

test('parseDecisions joins wrapped lines and lists the newest first', () => {
  const readme = '- 2026-10-12: one\n  more\n- 2026-10-25: two\n\nother'
  assert.deepEqual(parseDecisions(readme), ['2026-10-25：two', '2026-10-12：one more'])
})
