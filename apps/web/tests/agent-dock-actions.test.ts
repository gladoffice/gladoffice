// SPDX-License-Identifier: Apache-2.0
// The agent dock's composer tool buttons (docs/spec/shell.md, Agent dock, Composer tool buttons).
import { expect, it, vi } from 'vitest'
import type { EditorKind } from '@gladoffice/platform'
import { agentDockActions } from '../src/agent-dock-actions'

const strings = { annotate: 'Annotate', annotateHint: 'Mark up this page for the AI' }
const icon = (name: string) => `<svg data-icon="${name}"></svg>`
const tab = (kind: EditorKind, annotate?: { offered: boolean; active: boolean }) => ({
  kind,
  ...(annotate ? { annotate } : {}),
  send: vi.fn(),
})

it('annotate is a composer tool only on an artboard tab that offers it', () => {
  expect(agentDockActions(undefined, strings, icon)).toEqual([])
  for (const kind of ['design', 'slides'] as const) {
    expect(agentDockActions(tab(kind), strings, icon)).toEqual([])
    expect(agentDockActions(tab(kind, { offered: false, active: false }), strings, icon)).toEqual(
      [],
    )
    const [action] = agentDockActions(tab(kind, { offered: true, active: false }), strings, icon)
    expect(action).toMatchObject({
      id: 'annotate',
      label: 'Annotate',
      title: 'Mark up this page for the AI',
      icon: '<svg data-icon="annotate"></svg>',
      pressed: false,
    })
  }
  for (const kind of ['docs', 'sheets', 'pdf', 'music', 'image', 'svg', 'code'] as const)
    expect(agentDockActions(tab(kind, { offered: true, active: false }), strings, icon)).toEqual(
      [],
    )
})

it("the annotate tool toggles the editor's mode and shows it pressed", () => {
  const slides = tab('slides', { offered: true, active: true })
  const [action] = agentDockActions(slides, strings, icon)
  expect(action!.pressed).toBe(true)
  action!.run()
  expect(slides.send).toHaveBeenCalledExactlyOnceWith({ type: 'annotate' })
})
