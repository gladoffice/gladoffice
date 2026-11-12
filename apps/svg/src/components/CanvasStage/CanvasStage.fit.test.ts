// SPDX-License-Identifier: Apache-2.0
// The view refits when the mode changes (docs/spec/svg-editor.md, Editing and animation).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBlankProject } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import CanvasStage from './CanvasStage.svelte'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

describe('canvas fit', () => {
  it('a mode change fits the artboard into the view', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
    const editor = new Editor()
    const project = createBlankProject()
    editor.document.replaceProject(project, true)
    enterMode(editor, 'design')
    render(CanvasStage, { context: editorContext(editor) })
    await nextFrame()
    editor.viewport.setViewport(3, 40, -60)

    enterMode(editor, 'animate')
    flushSync()
    await nextFrame()

    const zoom = Math.min(1, (1200 - 112) / project.width, (500 - 194) / project.height)
    expect(editor.viewport).toMatchObject({ zoom, panX: 0, panY: 0 })
  })
})
