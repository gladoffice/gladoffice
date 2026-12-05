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

/** the fit margin on every side, the image editor's (svg-editor.md, Zoom) */
const MARGIN = 24
/** the viewport's zoom and pan as plain values (a failed match then prints them) */
const view = (editor: Editor) => {
  const { zoom, panX, panY } = editor.viewport
  return { zoom, panX, panY }
}

describe('canvas fit', () => {
  it('a new or opened artboard comes up with fit width & height and a 24 px margin', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
    // a new file: the blank 800 × 600 artboard, its height filling the view less the margin
    const editor = new Editor()
    editor.document.replaceProject(createBlankProject(), true)
    enterMode(editor, 'design')
    render(CanvasStage, { context: editorContext(editor) })
    await nextFrame()
    expect(view(editor)).toEqual({ zoom: (500 - 2 * MARGIN) / 600, panX: 0, panY: 0 })
    // an opened file: a small icon is fitted up to 200 %, as Fit width & height does
    editor.viewport.setViewport(3, 40, -60)
    editor.document.replaceProject({ ...createBlankProject(), width: 64, height: 64 }, true)
    flushSync()
    await nextFrame()
    expect(view(editor)).toEqual({ zoom: 2, panX: 0, panY: 0 })
    // a wide one: its width fills the view less the margin
    editor.document.replaceProject({ ...createBlankProject(), width: 2304, height: 300 }, true)
    flushSync()
    await nextFrame()
    expect(editor.viewport.zoom).toBeCloseTo((1200 - 2 * MARGIN) / 2304)
  })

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

    // Fit width & height, as the artboard came up
    const zoom = Math.min(
      2,
      (1200 - 2 * MARGIN) / project.width,
      (500 - 2 * MARGIN) / project.height,
    )
    expect(view(editor)).toEqual({ zoom, panX: 0, panY: 0 })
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
    const [availableWidth, availableHeight] = [1200 - 2 * MARGIN, 500 - 2 * MARGIN]
    // the fit it comes up with: Fit width & height
    expect(editor.viewport.zoom).toBeCloseTo(availableHeight / 1000)
    editor.viewport.zoomToFit('width')
    const zoom = Math.min(2, availableWidth / 400)
    expect(editor.viewport.zoom).toBe(zoom)
    // the artboard's top sits where a fitted one's would: half its overflow down
    expect(editor.viewport.panY).toBeCloseTo((1000 * zoom - availableHeight) / 2)
    editor.viewport.zoomToFit('page')
    expect(view(editor)).toEqual({ zoom: availableHeight / 1000, panX: 0, panY: 0 })
    // a small artboard: both fits stop at 200 %
    editor.document.replaceProject({ ...project, width: 100, height: 50 }, true)
    flushSync()
    editor.viewport.zoomToFit('page')
    expect(editor.viewport.zoom).toBe(2)
    editor.viewport.zoomToFit('width')
    expect(editor.viewport.zoom).toBe(2)
  })
})
