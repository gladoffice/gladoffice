// SPDX-License-Identifier: Apache-2.0
// The empty-canvas card (docs/spec/svg-editor.md, Empty canvas).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { NO_BACKGROUND } from '../../model/background'
import { createBlankProject } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import CanvasStage from './CanvasStage.svelte'

afterEach(() => document.body.replaceChildren())

describe('the empty canvas card', () => {
  it('the empty canvas card hides while a drawing tool is active', () => {
    const editor = new Editor({ project: createBlankProject() })
    const view = render(CanvasStage, { context: editorContext(editor) })
    const card = () => view.container.querySelector('.canvas-empty-state')
    expect(card()?.textContent).toContain('Empty canvas')
    for (const tool of ['pen', 'rect', 'polygon', 'hand'] as const) {
      editor.tool.setTool(tool)
      flushSync()
      expect(card(), tool).toBeNull()
    }
    editor.tool.setTool('select')
    flushSync()
    expect(card()).not.toBeNull()
  })

  it('shows a checkerboard for a background of None', () => {
    const editor = new Editor({ project: { ...createBlankProject(), background: NO_BACKGROUND } })
    const view = render(CanvasStage, { context: editorContext(editor) })
    expect(view.container.querySelector('svg.artboard.is-transparent')).not.toBeNull()
  })
})
