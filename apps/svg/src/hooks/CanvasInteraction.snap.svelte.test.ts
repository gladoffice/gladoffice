// SPDX-License-Identifier: Apache-2.0
// Snapping and move modifiers of the canvas gestures (docs/spec/svg-editor.md, Editing:
// Snapping, Move modifiers).
import { flushSync } from 'svelte'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadLazyParts } from '../lazy-parts'
import { createBlankProject, createRect } from '../model/factories'
import type { Project, RectNode, SceneNode } from '../model/types'
import { Editor } from '../store/editor.svelte'
import { enterMode } from '../store/mode'
import { CanvasInteraction } from './CanvasInteraction.svelte'

// the shape handles load on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)

type PointerArgs = Parameters<CanvasInteraction['onPointerDown']>[0]
interface Keys {
  shiftKey?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}

function projectOf(...nodes: SceneNode[]): Project {
  return {
    ...createBlankProject(),
    width: 800,
    height: 600,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
  }
}

/** An editor in Design mode, so a move changes the shapes rather than writing keys. */
function editorOf(...nodes: SceneNode[]): Editor {
  const editor = new Editor({ project: projectOf(...nodes) })
  enterMode(editor, 'design')
  return editor
}

const square = (id: string, x: number, y: number) =>
  createRect({ id, width: 100, height: 100, transform: { x, y } })

/** An element the pointer lands on: a shape or a transform handle. */
function target(attribute: string, value: string): Element {
  const element = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  element.setAttribute(attribute, value)
  return element
}

function pointer(x: number, y: number, on: Element | null, keys: Keys = {}): PointerArgs {
  return {
    button: 0,
    pointerId: 1,
    clientX: x,
    clientY: y,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...keys,
    target: on,
    preventDefault() {},
    stopPropagation() {},
    currentTarget: {
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
    },
  } as unknown as PointerArgs
}

/**
 * Runs one drag on a canvas shown at 100 %: the screen point is the artboard point. The
 * guides are read before the pointer goes up and after. The handlers run outside any
 * effect, as the browser's events do.
 */
function drag(
  editor: Editor,
  on: Element,
  from: [number, number],
  to: [number, number] | null,
  keys: Keys = {},
) {
  const svg = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  } as unknown as SVGSVGElement
  let interaction!: CanvasInteraction
  const cleanup = $effect.root(() => {
    interaction = new CanvasInteraction(
      editor,
      () => undefined,
      () => svg,
      () => editor.displayProject,
    )
  })
  interaction.onPointerDown(pointer(...from, on, keys))
  if (to) interaction.onPointerMove(pointer(...to, on, keys))
  const during = interaction.snapGuides
  interaction.onPointerUp(pointer(...(to ?? from), on, keys))
  const after = interaction.snapGuides
  flushSync()
  cleanup()
  return { during, after }
}

const rect = (editor: Editor, id: string) => editor.document.project.nodes[id] as RectNode
const shape = (id: string) => target('data-node-id', id)

describe('snapping while dragging', () => {
  it("a move snaps to another shape's edge and shows a guide", () => {
    const editor = editorOf(square('a', 100, 100), square('b', 300, 300))
    // 196 to the right puts a's left edge at 296, 4 from b's left edge
    const { during } = drag(editor, shape('a'), [150, 150], [346, 150])
    expect(rect(editor, 'a').transform.x).toBe(300)
    expect(rect(editor, 'a').transform.y).toBe(100)
    expect(during).toContainEqual({ axis: 'x', position: 300, from: 100, to: 400 })
  })

  it('a move snaps to the artboard centre', () => {
    const editor = editorOf(square('a', 100, 100))
    // the centre lands at 398, 2 from the artboard's centre
    const { during } = drag(editor, shape('a'), [150, 150], [398, 150])
    expect(rect(editor, 'a').transform.x).toBe(350)
    expect(during).toContainEqual({ axis: 'x', position: 400, from: 0, to: 600 })
  })

  it('a resize snaps the dragged edge', () => {
    const editor = editorOf(square('a', 100, 100), square('b', 300, 300))
    editor.selection.select(['a'])
    // the right edge dragged to 297 lands on b's left edge at 300: twice as wide (one
    // rectangle resizes, it does not stretch: Shape handles)
    const { during } = drag(editor, target('data-transform-handle', 'e'), [200, 150], [297, 150])
    expect(rect(editor, 'a').width).toBeCloseTo(200)
    expect(rect(editor, 'a').height).toBe(100)
    expect(rect(editor, 'a').transform.scaleX).toBe(1)
    expect(during).toContainEqual({ axis: 'x', position: 300, from: 100, to: 400 })
  })

  it("a rectangle's corner handle snaps the corner it drags", () => {
    const editor = editorOf(square('a', 100, 100), square('b', 300, 300))
    editor.selection.select(['a'])
    // the bottom-right corner dragged to 297, 200 lands on b's left edge at 300
    const { during, after } = drag(
      editor,
      target('data-shape-handle', 'rect-size'),
      [200, 200],
      [297, 203],
    )
    expect(rect(editor, 'a').width).toBe(200)
    expect(rect(editor, 'a').height).toBe(103)
    expect(during).toContainEqual(expect.objectContaining({ axis: 'x', position: 300 }))
    expect(after).toEqual([])
    // Ctrl suspends it
    const held = editorOf(square('a', 100, 100), square('b', 300, 300))
    held.selection.select(['a'])
    drag(held, target('data-shape-handle', 'rect-size'), [200, 200], [297, 203], {
      ctrlKey: true,
    })
    expect(rect(held, 'a').width).toBe(197)
  })

  it('Ctrl suspends snapping and View › Snap turns it off', () => {
    const editor = editorOf(square('a', 100, 100), square('b', 300, 300))
    expect(editor.view.snap).toBe(true)
    const held = drag(editor, shape('a'), [150, 150], [346, 150], { ctrlKey: true })
    expect(rect(editor, 'a').transform.x).toBe(296)
    expect(held.during).toEqual([])

    editor.view.setSnap(false)
    const off = drag(editor, shape('a'), [346, 150], [347, 150])
    expect(rect(editor, 'a').transform.x).toBe(297)
    expect(off.during).toEqual([])
  })

  it('the guides go when the drag ends', () => {
    const editor = editorOf(square('a', 100, 100), square('b', 300, 300))
    const { during, after } = drag(editor, shape('a'), [150, 150], [346, 150])
    expect(during.length).toBeGreaterThan(0)
    expect(after).toEqual([])
  })
})

describe('move modifiers', () => {
  it('Shift constrains a move to its axis', () => {
    const editor = editorOf(square('a', 100, 100))
    drag(editor, shape('a'), [150, 150], [250, 170], { shiftKey: true })
    expect(rect(editor, 'a').transform.x).toBe(200)
    expect(rect(editor, 'a').transform.y).toBe(100)
    // a mostly vertical drag keeps x
    editor.selection.clear()
    drag(editor, shape('a'), [250, 150], [260, 250], { shiftKey: true })
    expect([rect(editor, 'a').transform.x, rect(editor, 'a').transform.y]).toEqual([200, 200])
    // each move is one undo step
    editor.document.undo()
    expect([rect(editor, 'a').transform.x, rect(editor, 'a').transform.y]).toEqual([200, 100])
    editor.document.undo()
    expect([rect(editor, 'a').transform.x, rect(editor, 'a').transform.y]).toEqual([100, 100])
  })

  it('Shift-dragging a shape that is already selected moves it along its axis', () => {
    const editor = editorOf(square('a', 100, 100))
    editor.selection.select(['a'])
    drag(editor, shape('a'), [150, 150], [160, 250], { shiftKey: true })
    expect([rect(editor, 'a').transform.x, rect(editor, 'a').transform.y]).toEqual([100, 200])
    expect(editor.selection.selectedIds).toEqual(['a'])
    // one undo step
    editor.document.undo()
    expect([rect(editor, 'a').transform.x, rect(editor, 'a').transform.y]).toEqual([100, 100])
  })

  it('Alt-drag duplicates and moves the copies as one undo step', () => {
    const editor = editorOf(square('a', 100, 100))
    drag(editor, shape('a'), [150, 150], [250, 150], { altKey: true })
    const project = editor.document.project
    expect(project.rootIds).toHaveLength(2)
    const copyId = project.rootIds.find((id) => id !== 'a')!
    expect(rect(editor, 'a').transform.x).toBe(100)
    expect(rect(editor, copyId).transform.x).toBe(200)
    expect(rect(editor, copyId).transform.y).toBe(100)
    expect(editor.selection.selectedIds).toEqual([copyId])

    editor.document.undo()
    expect(editor.document.project.rootIds).toEqual(['a'])
    expect(rect(editor, 'a').transform.x).toBe(100)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('an Alt-click without a drag copies nothing', () => {
    const editor = editorOf(square('a', 100, 100))
    drag(editor, shape('a'), [150, 150], null, { altKey: true })
    expect(editor.document.project.rootIds).toEqual(['a'])
    expect(editor.document.canUndo()).toBe(false)
  })
})
