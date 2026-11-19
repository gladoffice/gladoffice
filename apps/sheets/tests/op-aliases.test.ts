// SPDX-License-Identifier: Apache-2.0
// propose_operations reads op names as the CLI does (docs/spec/agent-editors.md, Op aliases
// and unknown fields): another casing is confirmed and applied as the DSL op it stands for.
import { afterEach, expect, it } from 'vitest'
import { canonicalSheetOps } from '../src/renderer/ai/op-aliases'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})

it('the in-app sheets apply accepts the same aliases', async () => {
  expect(canonicalSheetOps([{ op: 'setCell' }, { op: 'deleteSheet' }, { op: 'nope' }])).toEqual([
    { op: 'set_cell' },
    { op: 'delete_sheet' },
    { op: 'nope' },
  ])
  const f = workbookFixture()
  fixtures.push(f)
  await f.begin()
  const notice = value(
    await f.surface.assess!({
      runId: 'run',
      call: {
        id: 'call',
        name: 'propose_operations',
        input: { summary: 'Edit', operations: [{ op: 'deleteSheet', sheetId: 'total' }] },
      },
    }),
  )
  expect(notice).toEqual({ kind: 'delete-sheets', count: 1 })
  await f.end()
})
