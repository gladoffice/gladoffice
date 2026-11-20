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

  it('Fit width fills the width and starts at the top, Fit width & height shows the whole artboard, both at most 200 %', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
    const editor = new Editor()
    const project = { ...createBlankProject(), width: 400, height: 1000 }
    editor.document.replaceProject(project, true)
    enterMode(editor, 'design')
    render(CanvasStage, { context: editorContext(editor) })
    await nextFrame()
    const [availableWidth, availableHeight] = [1200 - 112, 500 - 194]
    // the fit it comes up with: never above 100 %
    expect(editor.viewport.zoom).toBeCloseTo(availableHeight / 1000)
    editor.viewport.zoomToFit('width')
    const zoom = Math.min(2, availableWidth / 400)
    expect(editor.viewport.zoom).toBe(zoom)
    // the artboard's top sits where a fitted one's would: half its overflow down
    expect(editor.viewport.panY).toBeCloseTo((1000 * zoom - availableHeight) / 2)
    editor.viewport.zoomToFit('page')
    expect(editor.viewport).toMatchObject({ zoom: availableHeight / 1000, panX: 0, panY: 0 })
    // a small artboard: both fits stop at 200 %
    editor.document.replaceProject({ ...project, width: 100, height: 50 }, true)
    flushSync()
    editor.viewport.zoomToFit('page')
    expect(editor.viewport.zoom).toBe(2)
    editor.viewport.zoomToFit('width')
    expect(editor.viewport.zoom).toBe(2)
  })
})
