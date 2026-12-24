// SPDX-License-Identifier: Apache-2.0
// The view refits when the mode changes (docs/spec/svg-editor.md, Editing and animation).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBlankProject, createRect } from '../../model/factories'
import { serializeSvgFile } from '../../io/svg-file'
import { openSvgText } from '../../utils/file-operations'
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

/** a canvas of `w` × `h` whose zoom controls float 14 px above its bottom, 28 px tall */
function canvasOf(w: number, h: number) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(w)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(h)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const top = this.classList.contains('zoom-controls') ? h - 14 - 28 : 0
    const height = this.classList.contains('zoom-controls') ? 28 : h
    return {
      x: 0,
      y: top,
      left: 0,
      top,
      width: w,
      height,
      right: w,
      bottom: top + height,
    } as DOMRect
  })
}

describe('canvas fit', () => {
  it('a fitted artboard fits again as the canvas resizes; a zoom by hand stays', async () => {
    let size = { w: 1200, h: 500 }
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.w)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.h)
    let resize = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize = cb
        }
        observe() {}
        disconnect() {}
      },
    )
    const editor = new Editor()
    editor.document.replaceProject(createBlankProject(), true)
    enterMode(editor, 'design')
    render(CanvasStage, { context: editorContext(editor) })
    await nextFrame()
    expect(editor.viewport.zoom).toBeCloseTo((500 - 2 * MARGIN) / 600)
    // the inspector opens: the canvas is lower, and the still fitted artboard fits it
    size = { w: 1200, h: 300 }
    resize()
    expect(view(editor)).toEqual({ zoom: (300 - 2 * MARGIN) / 600, panX: 0, panY: 0 })
    // zoomed by hand: a resize leaves the zoom
    editor.viewport.setViewport(1.5, 0, 0)
    size = { w: 1200, h: 500 }
    resize()
    expect(editor.viewport.zoom).toBe(1.5)
    vi.unstubAllGlobals()
  })

  it('Open the markup instead fits the drawing it opens', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
    const editor = new Editor()
    editor.document.replaceProject(createBlankProject(), true)
    enterMode(editor, 'design')
    render(CanvasStage, { context: editorContext(editor) })
    await nextFrame()
    // a saved drawing of the same size whose markup was edited elsewhere
    const rect = createRect({ id: 'r', name: 'Box', width: 20, height: 10 })
    const project = { ...createBlankProject(), nodes: { r: rect }, rootIds: ['r'] }
    const edited = serializeSvgFile(project).replace('width="20"', 'width="35"')
    let action: { onClick: () => void } | undefined
    vi.spyOn(editor, 'showToast').mockImplementation((_m, _k, a) => {
      action = a as typeof action
    })
    await openSvgText(editor, edited, 'box.svg', {})
    editor.viewport.setViewport(3, 40, -60)
    action!.onClick()
    flushSync()
    await nextFrame()
    expect(view(editor)).toEqual({ zoom: (500 - 2 * MARGIN) / 600, panX: 0, panY: 0 })
  })

  it('a fitted artboard keeps clear of the zoom controls', async () => {
    canvasOf(1200, 500)
    const editor = new Editor()
    editor.document.replaceProject(createBlankProject(), true)
    enterMode(editor, 'design')
    render(CanvasStage, { context: editorContext(editor) })
    await nextFrame()
    // the controls' 28 px and their 14 px offset are kept below the area the fit uses
    const reserve = 42
    const zoom = (500 - reserve - 2 * MARGIN) / 600
    expect(view(editor)).toEqual({ zoom, panX: 0, panY: -reserve / 2 })
    // the artboard's bottom edge sits the margin above the controls' top
    const bottom = 500 / 2 - reserve / 2 + (600 * zoom) / 2
    expect(bottom).toBeCloseTo(500 - reserve - MARGIN)
  })

  it('a small canvas shrinks the margin to a tenth of its size', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(120)
    const editor = new Editor()
    editor.document.replaceProject({ ...createBlankProject(), width: 100, height: 100 }, true)
    enterMode(editor, 'design')
    render(CanvasStage, { context: editorContext(editor) })
    await nextFrame()
    // 12 px above and below a 120 px canvas, not 24 px: 96 px are left for the drawing
    expect(editor.viewport.zoom).toBeCloseTo(96 / 100)
  })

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
