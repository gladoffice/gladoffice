// SPDX-License-Identifier: Apache-2.0
// The text apply reads aliases as the CLI does (docs/spec/agent-editors.md, Op aliases and
// unknown fields): the in-app agent and live_tab_execute run through it.
import { expect, it } from 'vitest'
import { applyTextOps } from '../src/agent/text-apply'
import type { TextFile } from '../src/agent/text-ops'

const file = (): TextFile => ({ lines: ['one', 'two'], eol: '\n', bom: false, finalNewline: true })

it('the in-app text apply accepts the same aliases', () => {
  const r = applyTextOps(file(), [{ op: 'replace_text', find: 'two', replace: '2' }])
  expect(r).toMatchObject({ file: { lines: ['one', '2'] }, records: [{ op: 'replaceText' }] })
  const bad = applyTextOps(file(), [{ op: 'replaceText', find: 'two', replace: '2', colour: 1 }])
  expect(bad).toMatchObject({
    failure: { op: 'replaceText', reason: 'unknown_field', field: 'colour' },
  })
})
