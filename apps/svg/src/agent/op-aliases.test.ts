// SPDX-License-Identifier: Apache-2.0
// The SVG apply reads aliases as the CLI does (docs/spec/agent-editors.md, Op aliases and
// unknown fields): the in-app agent and live_tab_execute run through it.
import { expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import { applySvgOpsWith } from './svg-ops'

it('the in-app svg apply accepts the same aliases', () => {
  const rect = { id: 'r', x: 1, y: 1, width: 10, height: 10 }
  const r = applySvgOpsWith(createBlankProject(), [{ op: 'add_rect', ...rect }])
  expect(r).toMatchObject({ records: [{ op: 'addRect', created: ['r'] }] })
  const bad = applySvgOpsWith(createBlankProject(), [{ op: 'addRect', ...rect, widht: 3 }])
  expect(bad).toMatchObject({
    failure: { op: 'addRect', reason: 'unknown_field', field: 'widht', did_you_mean: 'width' },
  })
})

it('svg takes null for a fill or stroke as none', () => {
  const rect = { id: 'r', x: 1, y: 1, width: 10, height: 10 }
  const r = applySvgOpsWith(createBlankProject(), [
    { op: 'addRect', ...rect, fill: null, stroke: null },
  ])
  expect('failure' in r).toBe(false)
})
