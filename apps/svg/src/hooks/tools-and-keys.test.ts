// SPDX-License-Identifier: Apache-2.0
// The drawing tools, their letter keys and the canvas gestures, each checked by the node or
// view it leaves (docs/spec/svg-editor.md, Tools and Editing; docs/testing/coverage/svg.json).
import { fireEvent } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadLazyParts } from '../lazy-parts'
import type { SceneNode } from '../model/types'
import { mountApp, stubCanvasLayout } from './test/app-testing'

beforeAll(() => loadLazyParts())
beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

/** The one node the last command added and selected. */
function added(app: ReturnType<typeof mountApp>): SceneNode {
  const ids = app.editor.selection.selectedIds
  expect(ids).toHaveLength(1)
  expect(['a', 'b']).not.toContain(ids[0])
  return app.project().nodes[ids[0]!]!
}

describe('drawing tools', { timeout: 30_000 }, () => {
  it('H chooses Hand and Z the Zoom tool', () => {
    const app = mountApp()
    app.key({ key: 'h' })
    expect(app.editor.tool.active).toBe('hand')
    app.key({ key: 'z' })
    expect(app.editor.tool.active).toBe('zoom')
    // Ctrl+Z stays Undo
    app.key({ key: 'z', ctrlKey: true })
    expect(app.editor.tool.active).toBe('zoom')
  })

  it('the Zoom tool zooms in about the pointer, Alt-click and the Zoom out mode zoom out', () => {
    const app = mountApp()
    const { viewport } = app.editor
    viewport.setViewport(1, 0, 0)
    app.key({ key: 'z' })
    app.click(400, 300)
    expect(viewport.zoom).toBeCloseTo(1.25)
    app.click(400, 300, { altKey: true })
    expect(viewport.zoom).toBeCloseTo(1)
    app.editor.tool.zoomOut = true
    app.click(400, 300)
    expect(viewport.zoom).toBeCloseTo(0.8)
    app.click(400, 300, { altKey: true })
    expect(viewport.zoom).toBeCloseTo(1)
  })

  it('the tool letters pick their tools, the toolbar too', () => {
    const app = mountApp()
    for (const [letter, tool] of [
      ['n', 'node'],
      ['r', 'rect'],
      ['e', 'ellipse'],
      ['l', 'line'],
      ['p', 'pen'],
      ['t', 'text'],
      ['h', 'hand'],
      ['z', 'zoom'],
      ['v', 'select'],
    ] as const) {
      app.key({ key: letter })
      expect(app.editor.tool.active, letter).toBe(tool)
    }
    app.view.getByRole('button', { name: 'Line' }).click()
    flushSync()
    expect(app.editor.tool.active).toBe('line')
  })

  it('the Line tool draws a line from the press to the release, then goes back to Select', () => {
    const app = mountApp()
    app.key({ key: 'l' })
    app.drag([
      [300, 300],
      [350, 320],
      [400, 350],
    ])
    expect(added(app)).toMatchObject({
      type: 'line',
      transform: { x: 300, y: 300 },
      x2: 100,
      y2: 50,
    })
    expect(app.editor.tool.active).toBe('select')
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().rootIds).toEqual(['a', 'b'])
  })

  it('the Rectangle tool draws its box and Shift makes it square', () => {
    const app = mountApp()
    app.key({ key: 'r' })
    app.drag([
      [200, 200],
      [300, 260],
    ])
    expect(added(app)).toMatchObject({
      type: 'rect',
      width: 100,
      height: 60,
      transform: { x: 200, y: 200 },
    })
    app.key({ key: 'r' })
    app.drag(
      [
        [200, 300],
        [300, 360],
      ],
      { shiftKey: true },
    )
    const square = added(app)
    expect(square.type === 'rect' && square.width).toBe(square.type === 'rect' && square.height)
  })

  it('the Ellipse tool with Shift draws a circle', () => {
    const app = mountApp()
    app.key({ key: 'e' })
    app.drag(
      [
        [200, 200],
        [300, 240],
      ],
      { shiftKey: true },
    )
    const node = added(app)
    expect(node.type).toBe('ellipse')
    expect(node.type === 'ellipse' && node.rx).toBe(node.type === 'ellipse' && node.ry)
    // the canvas draws it, and one Undo takes it away
    const drawn = app.viewport.querySelector(`[data-node-id="${node.id}"] ellipse`)!
    expect(drawn.getAttribute('rx')).toBe(drawn.getAttribute('ry'))
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().nodes[node.id]).toBeUndefined()
    expect(app.project().rootIds).toEqual(['a', 'b'])
  })

  it('the Text tool places a text layer with what is typed', () => {
    const app = mountApp()
    app.key({ key: 't' })
    app.click(250, 150)
    const input = app.view.getByRole('textbox', { name: 'Text content' }) as HTMLInputElement
    input.value = 'Hello'
    fireEvent.input(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    flushSync()
    expect(added(app)).toMatchObject({ type: 'text', text: 'Hello', transform: { x: 250, y: 150 } })
    expect(app.editor.tool.active).toBe('select')
  })

  it('the Hand tool, Space-drag and a middle-button drag pan the canvas and change nothing', () => {
    const app = mountApp()
    const before = app.project()
    app.editor.viewport.setViewport(1, 0, 0)
    app.key({ key: 'h' })
    app.drag([
      [100, 100],
      [150, 130],
    ])
    expect([app.editor.viewport.panX, app.editor.viewport.panY]).toEqual([50, 30])
    app.key({ key: 'v' })
    app.key({ code: 'Space', key: ' ' })
    app.drag([
      [100, 100],
      [90, 100],
    ])
    expect(app.editor.viewport.panX).toBe(40)
    app.editor.keyTarget.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' }))
    app.drag(
      [
        [100, 100],
        [100, 80],
      ],
      { button: 1 },
    )
    expect(app.editor.viewport.panY).toBe(10)
    expect(app.project()).toBe(before)
  })

  it('the Pen tool finishes an open path with Enter and a closed one on its first point', () => {
    const app = mountApp()
    app.key({ key: 'p' })
    app.click(100, 100)
    app.click(200, 100)
    app.click(200, 200)
    app.key({ key: 'Enter' })
    const open = added(app)
    expect(open).toMatchObject({
      type: 'path',
      transform: { x: 100, y: 100 },
      fill: { kind: 'none' },
    })
    expect(open.type === 'path' && open.d).toMatch(/^M 0 0 .*100 100$/)
    expect(open.stroke).not.toBeNull()
    app.key({ key: 'p' })
    app.click(300, 300)
    app.click(400, 300)
    app.click(400, 400)
    app.click(301, 301)
    const closed = added(app)
    expect(closed).toMatchObject({ type: 'path', fill: { kind: 'solid' }, stroke: null })
    expect(closed.type === 'path' && closed.d).toMatch(/Z\s*$/i)
    // each path is one undo step
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().nodes[closed.id]).toBeUndefined()
    expect(app.project().nodes[open.id]).toBeDefined()
    app.key({ key: 'y', ctrlKey: true })
    expect(app.project().nodes[closed.id]).toEqual(closed)
  })

  it('G chooses no tool and the rail has no Polygon', () => {
    const app = mountApp()
    app.key({ key: 'g' })
    expect(app.editor.tool.active).toBe('select')
    expect(app.view.container.querySelector('[data-command="svg.tool.polygon"]')).toBeNull()
    expect(app.view.queryByRole('button', { name: /^Polygon/ })).toBeNull()
  })

  it('a double-click with the Pen adds its point and closes the shape', () => {
    const app = mountApp()
    app.key({ key: 'p' })
    app.click(300, 300)
    app.click(400, 300)
    // a double-click: two clicks on one spot, then the dblclick event
    app.click(400, 380)
    app.click(400, 380)
    fireEvent.dblClick(app.viewport, { clientX: 400, clientY: 380 })
    flushSync()
    const closed = added(app)
    expect(closed).toMatchObject({
      type: 'path',
      transform: { x: 300, y: 300 },
      fill: { kind: 'solid' },
      stroke: null,
    })
    const d = closed.type === 'path' ? closed.d : ''
    expect(d).toMatch(/Z\s*$/i)
    // three points and the closing segment: no second point on the double-clicked spot
    expect(d.match(/C/g)).toHaveLength(3)
    expect(app.editor.tool.active).toBe('select')
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().rootIds).toEqual(['a', 'b'])
  })

  it('a double-click keeps one Pen point even when its presses land apart', () => {
    const app = mountApp()
    app.key({ key: 'p' })
    app.click(300, 300)
    app.click(400, 300)
    // the browser counts these as one double-click though they are 12 px apart
    app.click(400, 380)
    app.click(412, 380)
    fireEvent.dblClick(app.viewport, { clientX: 412, clientY: 380 })
    flushSync()
    const closed = added(app)
    const d = closed.type === 'path' ? closed.d : ''
    expect(d.match(/C/g)).toHaveLength(3)
  })

  it('a double-click on the zoom controls leaves the Pen draft open', () => {
    const app = mountApp()
    app.key({ key: 'p' })
    app.click(300, 300)
    app.click(400, 300)
    app.click(400, 380)
    const zoom = app.viewport.querySelector('.zoom-controls')!
    fireEvent.dblClick(zoom.querySelector('button') ?? zoom)
    flushSync()
    expect(app.project().rootIds).toEqual(['a', 'b'])
    expect(app.editor.tool.active).toBe('pen')
    app.key({ key: 'Enter' })
    expect(added(app)).toMatchObject({ type: 'path', fill: { kind: 'none' } })
  })

  it('Enter or Escape with no Pen point goes back to Select', () => {
    const app = mountApp()
    for (const key of ['Enter', 'Escape']) {
      app.key({ key: 'p' })
      app.key({ key })
      expect(app.editor.tool.active, key).toBe('select')
    }
    // and after Backspace took the last point away
    app.key({ key: 'p' })
    app.click(300, 300)
    app.key({ key: 'Backspace' })
    app.key({ key: 'Escape' })
    expect(app.editor.tool.active).toBe('select')
    expect(app.project().rootIds).toEqual(['a', 'b'])
  })

  it('Enter or Escape with one Pen point adds nothing', () => {
    const app = mountApp()
    for (const key of ['Enter', 'Escape']) {
      app.key({ key: 'p' })
      app.click(300, 300)
      app.key({ key })
      expect(app.project().rootIds, key).toEqual(['a', 'b'])
      expect(app.editor.tool.active, key).toBe('select')
    }
    // with two points Escape keeps an open path
    app.key({ key: 'p' })
    app.click(300, 300)
    app.click(400, 300)
    app.key({ key: 'Escape' })
    expect(added(app)).toMatchObject({ type: 'path', fill: { kind: 'none' } })
  })
})

describe('canvas gestures and keys', { timeout: 30_000 }, () => {
  it('Shift-click adds a layer to the selection and takes it out again', () => {
    const app = mountApp()
    const shape = (id: string) => app.viewport.querySelector(`[data-node-id="${id}"]`)!
    app.click(20, 15, {}, shape('a'))
    expect(app.editor.selection.selectedIds).toEqual(['a'])
    app.click(110, 105, { shiftKey: true }, shape('b'))
    expect(app.editor.selection.selectedIds).toEqual(['a', 'b'])
    app.click(20, 15, { shiftKey: true }, shape('a'))
    expect(app.editor.selection.selectedIds).toEqual(['b'])
  })

  it('a drag on empty canvas selects the layers its box touches', () => {
    const app = mountApp()
    app.drag([
      [0, 0],
      [30, 20],
      [60, 40],
    ])
    expect(app.editor.selection.selectedIds).toEqual(['a'])
    app.drag([
      [500, 500],
      [600, 550],
    ])
    expect(app.editor.selection.selectedIds).toEqual([])
  })

  it('the rotate handle turns the selection about its centre in one undo step', () => {
    const app = mountApp()
    app.editor.selection.select(['a'])
    flushSync()
    const handle = app.viewport.querySelector('[data-transform-handle="rotate"]')!
    expect(handle).not.toBeNull()
    // a at (10, 10), 40 × 20: centre (30, 20); from straight above to straight right is 90°
    app.drag(
      [
        [30, -20],
        [60, 0],
        [70, 20],
      ],
      {},
      handle,
    )
    expect(app.project().nodes.a!.transform.rotation).toBeCloseTo(90, 0)
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().nodes.a!.transform.rotation).toBe(0)
  })

  it('Ctrl while rotating turns in 15° steps', () => {
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      const app = mountApp()
      app.editor.selection.select(['a'])
      flushSync()
      const handle = app.viewport.querySelector('[data-transform-handle="rotate"]')!
      // centre (30, 20): from straight above to atan2(-30, 50), about 59°, snaps to 60°
      app.drag(
        [
          [30, -20],
          [80, -10],
        ],
        modifier,
        handle,
      )
      expect(app.project().nodes.a!.transform.rotation).toBeCloseTo(60, 6)
      // without the modifier the angle is free
      app.drag(
        [
          [30, -20],
          [80, -10],
        ],
        {},
        app.viewport.querySelector('[data-transform-handle="rotate"]')!,
      )
      expect(app.project().nodes.a!.transform.rotation % 15).not.toBeCloseTo(0, 1)
      document.body.replaceChildren()
    }
  })

  it('Ctrl pressed just before the release still snaps the rotation', () => {
    const app = mountApp()
    app.editor.selection.select(['a'])
    flushSync()
    const handle = app.viewport.querySelector('[data-transform-handle="rotate"]')!
    const pointer = { pointerId: 1, button: 0 }
    fireEvent.pointerDown(handle, { ...pointer, clientX: 30, clientY: -20 })
    fireEvent.pointerMove(app.viewport, { ...pointer, clientX: 80, clientY: -10 })
    flushSync()
    expect(app.project().nodes.a!.transform.rotation % 15).not.toBeCloseTo(0, 1)
    fireEvent.pointerUp(app.viewport, { ...pointer, clientX: 80, clientY: -10, ctrlKey: true })
    flushSync()
    expect(app.project().nodes.a!.transform.rotation).toBeCloseTo(60, 6)
    // still one undo step
    app.key({ key: 'z', ctrlKey: true })
    expect(app.project().nodes.a!.transform.rotation).toBe(0)
  })

  it('Escape clears the selection, and leaves the Node tool once no anchor is selected', () => {
    const app = mountApp()
    app.editor.selection.select(['a'])
    app.key({ key: 'Escape' })
    expect(app.editor.selection.selectedIds).toEqual([])
    app.key({ key: 'n' })
    app.key({ key: 'Escape' })
    expect(app.editor.tool.active).toBe('select')
  })

  it('Shift+A switches between Design and Animate', () => {
    const app = mountApp()
    app.key({ key: 'A', shiftKey: true })
    expect(app.editor.mode.mode).toBe('animate')
    app.key({ key: 'A', shiftKey: true })
    expect(app.editor.mode.mode).toBe('design')
  })

  it('Ctrl+- zooms out one step', async () => {
    const app = mountApp()
    // the zoom group and its keys load after the editor's first open
    await vi.waitFor(() => expect(app.view.getByLabelText(/^Zoom level/)).toBeTruthy())
    app.editor.viewport.setViewport(1, 0, 0)
    app.key({ key: '-', ctrlKey: true })
    expect(app.editor.viewport.zoom).toBeCloseTo(0.8, 6)
    // the zoom group's percentage says so
    expect(app.view.getByLabelText(/^Zoom level/).textContent?.trim()).toBe('80%')
  })

  it('the toolbar Bone button picks the bone tool, a drag makes a bone, and Undo removes it', () => {
    const app = mountApp()
    app.view.getByRole('button', { name: /^Bone/ }).click()
    flushSync()
    expect(app.editor.tool.active).toBe('bone')
    const artboard = app.viewport.querySelector('.artboard-background')!
    app.drag(
      [
        [100, 100],
        [150, 100],
        [200, 100],
      ],
      {},
      artboard,
    )
    const bones = Object.values(app.project().bones ?? {})
    expect(bones).toEqual([
      expect.objectContaining({ parentId: null, x: 100, y: 100, length: 100 }),
    ])
    expect(app.viewport.querySelectorAll('.bone-overlay [data-bone-part="joint"]')).toHaveLength(1)
    app.key({ key: 'z', ctrlKey: true })
    expect(Object.keys(app.project().bones ?? {})).toEqual([])
  })

  it('in Animate, Space plays and pauses, comma and period step a frame, Home and End jump', () => {
    const app = mountApp(undefined, 'animate')
    const playback = app.editor.playback
    const at = app.viewport
    playback.seek(500)
    app.key({ key: '.' }, at)
    expect(playback.currentTime).toBeCloseTo(500 + 1000 / 30, 6)
    app.key({ key: ',' }, at)
    app.key({ key: ',' }, at)
    expect(playback.currentTime).toBeCloseTo(500 - 1000 / 30, 6)
    app.key({ key: 'End' }, at)
    expect(playback.currentTime).toBe(1000)
    app.key({ key: 'Home' }, at)
    expect(playback.currentTime).toBe(0)
    app.key({ code: 'Space', key: ' ' }, at)
    expect(playback.playing).toBe(true)
    app.key({ code: 'Space', key: ' ' }, at)
    expect(playback.playing).toBe(false)
    // at the end, Space starts again from the start
    playback.seek(1000)
    app.key({ code: 'Space', key: ' ' }, at)
    expect(playback.playing).toBe(true)
    expect(playback.currentTime).toBe(0)
    playback.pause()
  })
})

describe('Ctrl+S in a field', { timeout: 30_000 }, () => {
  it('saves nothing while an input method composes in a layer rename', async () => {
    const app = mountApp()
    const request = vi.spyOn(app.editor.host, 'request')
    app.view.getAllByRole('tab')[1]!.click()
    flushSync()
    const name = await vi.waitFor(() => {
      const button = app.view.container.querySelector<HTMLElement>('.layer-name')
      if (!button) throw new Error('the Layers tab is still loading')
      return button
    })
    fireEvent.keyDown(name, { key: 'F2' })
    flushSync()
    const input = app.view.getByRole('textbox', { name: 'Layer name' }) as HTMLInputElement
    input.value = 'sky'
    fireEvent.input(input)
    // keys are separate tasks: the field's own input handling ends first
    await tick()
    // the key is the composition's: no save, the rename goes on
    fireEvent.keyDown(input, { key: 's', ctrlKey: true, isComposing: true })
    flushSync()
    expect(request).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input)
    // once composed, Ctrl+S keeps the name and saves, once
    fireEvent.keyDown(input, { key: 's', ctrlKey: true })
    flushSync()
    expect(Object.values(app.project().nodes).map((node) => node.name)).toContain('sky')
    expect(request).toHaveBeenCalledExactlyOnceWith('save')
  })
})
