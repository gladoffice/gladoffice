// SPDX-License-Identifier: Apache-2.0
// Boolean operations from the Edit menu and Properties (docs/spec/svg-editor.md, Editing).
import { describe, expect, it, vi } from 'vitest'
import { makeProject } from '../bones/testing'
import { createEllipse, createImage, createRect, createText } from '../model/factories'
import type { PathNode, SceneNode } from '../model/types'
import { booleanSelection, booleanShapeIds } from './boolean-actions'
import { Editor } from './editor.svelte'
import { enterMode } from './mode'

const red = { kind: 'solid', color: '#ff0000' } as const
const blue = { kind: 'solid', color: '#0000ff' } as const

function editorWith(nodes: SceneNode[], selected: string[]) {
  const editor = new Editor()
  editor.document.replaceProject(
    {
      ...makeProject({ bones: [] }),
      nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
      rootIds: nodes.map((n) => n.id),
    },
    true,
  )
  enterMode(editor, 'design')
  editor.selection.select(selected)
  return editor
}

// two 100 × 100 squares overlapping by half, under and over two others
const under = createRect({ id: 'under', width: 10, height: 10 })
const low = createRect({ id: 'low', name: 'Low', width: 100, height: 100, fill: red })
const high = createRect({
  id: 'high',
  name: 'High',
  width: 100,
  height: 100,
  fill: blue,
  transform: { x: 50 },
})
const over = createRect({ id: 'over', width: 10, height: 10 })

describe('boolean operations', () => {
  it("union of two overlapping shapes is one path with the bottom-most shape's style and place, as one undo step", async () => {
    // selected top first: the layer order decides, not the selection order
    const editor = editorWith([under, low, high, over], ['high', 'low'])
    expect(booleanShapeIds(editor.document.project, editor.selection.selectedIds)).toEqual([
      'low',
      'high',
    ])
    await booleanSelection(editor, 'union')
    const project = editor.document.project
    expect(project.nodes.low).toBeUndefined()
    expect(project.nodes.high).toBeUndefined()
    const [, id] = project.rootIds
    expect(project.rootIds).toEqual(['under', id, 'over'])
    expect(project.nodes[id!]).toMatchObject({ type: 'path', name: 'Low', fill: red })
    editor.document.undo()
    expect(editor.document.project.rootIds).toEqual(['under', 'low', 'high', 'over'])
    editor.document.redo()
    expect(editor.document.project.rootIds).toEqual(['under', id, 'over'])
  })

  it('subtract takes the upper shapes from the bottom-most one', async () => {
    const editor = editorWith([low, high], ['low', 'high'])
    await booleanSelection(editor, 'subtract')
    const path = editor.document.project.nodes[editor.document.project.rootIds[0]!] as PathNode
    // what is left of the low square (0 to 100) is its left half, 0 to 50
    const xs = [...path.d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]))
    expect(Math.min(...xs)).toBeCloseTo(0)
    expect(Math.max(...xs)).toBeCloseTo(50)
    expect(path.fill).toEqual(red)
  })

  it('text and images do not take part and stay', async () => {
    const text = createText({ id: 'label', text: 'Hi' })
    const image = createImage({ id: 'pic', href: 'data:image/png;base64,' })
    const editor = editorWith([low, text, high, image], ['low', 'label', 'high', 'pic'])
    expect(booleanShapeIds(editor.document.project, editor.selection.selectedIds)).toEqual([
      'low',
      'high',
    ])
    await booleanSelection(editor, 'intersect')
    const project = editor.document.project
    expect(project.rootIds).toHaveLength(3)
    expect(project.rootIds.slice(1)).toEqual(['label', 'pic'])
    // one shape with text is not enough
    expect(booleanShapeIds(project, ['label', project.rootIds[0]!])).toHaveLength(1)
  })

  it('the result alone is selected', async () => {
    const editor = editorWith([low, high, createEllipse({ id: 'dot' })], ['low', 'high'])
    await booleanSelection(editor, 'exclude')
    const id = editor.document.project.rootIds[0]!
    expect(editor.document.project.nodes[id]?.type).toBe('path')
    expect(editor.selection.selectedIds).toEqual([id])
  })

  it('a bottom shape whose colour is kept from the file refuses and says so', async () => {
    const kept = createRect({
      id: 'kept',
      width: 100,
      height: 100,
      fill: { kind: 'none' },
      attrs: { fill: 'currentColor' },
    })
    const editor = editorWith([kept, high], ['kept', 'high'])
    const toasts = vi.spyOn(editor, 'showToasts')
    const before = editor.document.project
    await booleanSelection(editor, 'union')
    expect(editor.document.project).toBe(before)
    expect(toasts.mock.calls).toEqual([
      [[expect.objectContaining({ key: 'boolean.keptPaint' })], 'error'],
    ])
  })

  it('an empty intersection changes nothing and says so', async () => {
    const far = createRect({ id: 'far', width: 10, height: 10, transform: { x: 500 } })
    const editor = editorWith([low, far], ['low', 'far'])
    const toasts = vi.spyOn(editor, 'showToasts')
    const before = editor.document.project
    await booleanSelection(editor, 'intersect')
    expect(editor.document.project).toBe(before)
    expect(editor.document.canUndo()).toBe(false)
    expect(toasts.mock.calls).toEqual([
      [[expect.objectContaining({ key: 'boolean.empty' })], 'info'],
    ])
  })
})
