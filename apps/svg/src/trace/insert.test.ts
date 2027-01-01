// SPDX-License-Identifier: Apache-2.0
// Trace image › Trace (docs/spec/svg-editor.md, Trace image): the insert.
import type { TraceResult } from '@gladoffice/trace-wasm'
import { describe, expect, it } from 'vitest'
import { makeProject } from '../bones/testing'
import { createImage, createRect } from '../model/factories'
import type { GroupNode, PathNode, SceneNode } from '../model/types'
import { Editor } from '../store/editor.svelte'
import { traceTarget } from '../store/trace-actions'
import { commitTrace } from './trace-dialog'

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
  editor.selection.select(selected)
  return editor
}

const square = (x: number, y: number, size: number) => [
  { type: 'M' as const, x, y },
  { type: 'L' as const, x: x + size, y },
  { type: 'L' as const, x: x + size, y: y + size },
  { type: 'L' as const, x, y: y + size },
  { type: 'Z' as const },
]

/** a 100 × 50 trace: white background, two red squares and a blue one */
const RESULT: TraceResult = {
  width: 100,
  height: 50,
  palette: [
    [255, 255, 255],
    [255, 0, 0],
    [0, 0, 255],
  ],
  background: 0,
  shapes: [
    { color: 0, subpaths: [square(0, 0, 50)] },
    { color: 1, subpaths: [square(10, 10, 10)] },
    { color: 1, subpaths: [square(30, 10, 10)] },
    {
      color: 2,
      subpaths: [square(60, 20, 10)],
      shape: { type: 'rect', x: 60, y: 20, width: 10, height: 10, r: 2, rotation: 0 },
    },
  ],
}

describe('Trace image', () => {
  it('is offered for one selected image only', () => {
    const image = createImage({ id: 'img', width: 200, height: 100, href: 'data:,' })
    const rect = createRect({ id: 'rect' })
    expect(traceTarget(editorWith([image, rect], ['img']))).toBe('img')
    expect(traceTarget(editorWith([image, rect], ['rect']))).toBeNull()
    expect(traceTarget(editorWith([image, rect], ['img', 'rect']))).toBeNull()
  })

  it('Trace image inserts one group per colour as one undo step', () => {
    const image = createImage({
      id: 'img',
      width: 200,
      height: 100,
      href: 'data:,',
      transform: { x: 30, y: 40 },
    })
    const above = createRect({ id: 'above' })
    const editor = editorWith([image, above], ['img'])
    const before = editor.document.project
    const id = commitTrace(editor, 'img', RESULT, {
      keepOriginal: false,
      decimals: 2,
      name: 'Traced image',
    })!
    const project = editor.document.project
    expect(project.rootIds).toEqual(['img', id, 'above'])
    const outer = project.nodes[id] as GroupNode
    expect(outer.name).toBe('Traced image')
    expect(outer.transform.x).toBe(30)
    expect(outer.transform.y).toBe(40)
    const groups = outer.children.map((c) => project.nodes[c] as GroupNode)
    expect(groups.map((g) => g.name)).toEqual(['#ffffff', '#ff0000', '#0000ff'])
    expect(groups.map((g) => g.children.length)).toEqual([1, 2, 1])
    // picture pixels scale to the image's size (200 × 100 for a 100 × 50 trace)
    const red = project.nodes[groups[1]!.children[0]!] as PathNode
    expect(red.d).toBe('M20 20 L40 20 L40 40 L20 40 Z')
    expect(red.fill).toEqual({ kind: 'solid', color: '#ff0000' })
    // a perfect shape is the editor's own rectangle
    expect(project.nodes[groups[2]!.children[0]!]).toMatchObject({
      type: 'rect',
      width: 20,
      height: 20,
      rx: 4,
    })
    expect(project.nodes.img!.visible).toBe(false)
    expect(editor.selection.selectedIds).toEqual([id])
    editor.document.undo()
    expect(editor.document.project).toBe(before)
  })

  it('a line kept as text is a text layer above the colours, at its size, place, turn and colour', () => {
    const texts = [
      {
        text: 'Summer 24',
        family: 'Source Serif 4',
        weight: 600,
        size: 10,
        color: '#20407a',
        x: 5,
        y: 30,
        rotation: -90,
        outline: [],
      },
    ]
    const insert = (attrs: Record<string, string>) => {
      const image = createImage({ id: 'img', width: 400, height: 100, href: 'data:,', attrs })
      const editor = editorWith([image], ['img'])
      const options = { keepOriginal: false, decimals: 2, name: 'Traced image' }
      const id = commitTrace(editor, 'img', { ...RESULT, texts }, options)!
      const { nodes } = editor.document.project
      return nodes[(nodes[id] as GroupNode).children.at(-1)!]
    }
    // the trace lies in the middle of the box at twice its size
    expect(insert({})).toMatchObject({
      type: 'text',
      text: 'Summer 24',
      fontFamily: '"Source Serif 4"',
      fontWeight: 600,
      fontSize: 20,
      fill: { kind: 'solid', color: '#20407a' },
      stroke: null,
      transform: { x: 110, y: 60, rotation: -90, scaleX: 1, scaleY: 1 },
    })
    // stretched to its box, four times across and twice down: the line runs upwards, so its
    // height is what grows four times
    expect(insert({ preserveAspectRatio: 'none' })).toMatchObject({
      fontSize: 40,
      transform: { x: 20, y: 60, rotation: -90, scaleX: 0.5, scaleY: 1 },
    })
  })

  it("a shine's opacity stops are drawn, written as stop-opacity and reach the editor's gradient", () => {
    const editor = editorWith(
      [createImage({ id: 'img', width: 100, height: 50, href: 'data:,' })],
      ['img'],
    )
    const white: [number, number, number] = [255, 255, 255]
    const id = commitTrace(
      editor,
      'img',
      {
        ...RESULT,
        shapes: [
          {
            color: 0,
            subpaths: [square(0, 0, 50)],
            gradient: {
              type: 'linear',
              x1: 0,
              y1: 0,
              x2: 0,
              y2: 50,
              stops: [
                { offset: 0, color: white, opacity: 0.45 },
                { offset: 1, color: white, opacity: 0 },
              ],
            },
          },
        ],
      },
      { keepOriginal: true, decimals: 2, name: 'Traced image' },
    )!
    const { nodes } = editor.document.project
    const [group] = (nodes[id] as GroupNode).children
    const [path] = (nodes[group!] as GroupNode).children
    expect((nodes[path!] as PathNode).fill).toMatchObject({
      kind: 'linear-gradient',
      stops: [
        { offset: 0, color: '#ffffff', opacity: 0.45 },
        { offset: 1, color: '#ffffff', opacity: 0 },
      ],
    })
  })

  it('a letter with counters is one path with even-odd holes', () => {
    const editor = editorWith(
      [createImage({ id: 'img', width: 100, height: 50, href: 'data:,' })],
      ['img'],
    )
    const letter = { color: 1, subpaths: [square(10, 10, 30), square(20, 20, 10)], evenOdd: true }
    const id = commitTrace(
      editor,
      'img',
      { ...RESULT, shapes: [RESULT.shapes[0]!, letter] },
      { keepOriginal: false, decimals: 2, name: 'Traced image' },
    )!
    const project = editor.document.project
    const red = (project.nodes[id] as GroupNode).children
      .map((c) => project.nodes[c] as GroupNode)
      .find((g) => g.name === '#ff0000')!
    const path = project.nodes[red.children[0]!] as PathNode
    expect(path.attrs?.['fill-rule']).toBe('evenodd')
    expect(path.d.match(/M/g)).toHaveLength(2)
  })

  it('a trace lies over its picture as the image box draws it: one scale, centred', () => {
    const traced = (attrs?: Record<string, string>) => {
      const image = createImage({ id: 'img', width: 200, height: 200, href: 'data:,', attrs })
      const editor = editorWith([image], ['img'])
      const id = commitTrace(editor, 'img', RESULT, {
        keepOriginal: true,
        decimals: 2,
        name: 'Traced image',
      })!
      const { nodes } = editor.document.project
      const groups = (nodes[id] as GroupNode).children.map((c) => nodes[c] as GroupNode)
      return {
        red: (nodes[groups[1]!.children[0]!] as PathNode).d,
        rect: nodes[groups[2]!.children[0]!]!,
      }
    }
    // a 100 × 50 trace in a 200 × 200 box: twice its size, 50 down (xMidYMid meet)
    const meet = traced()
    expect(meet.red).toBe('M20 70 L40 70 L40 90 L20 90 Z')
    expect(meet.rect).toMatchObject({ width: 20, height: 20, rx: 4 })
    expect(meet.rect.transform).toMatchObject({ x: 120, y: 90 })
    // slice fills the box: four times, the overflow cut at the right (xMinYMin)
    expect(traced({ preserveAspectRatio: 'xMinYMin slice' }).red).toBe(
      'M40 40 L80 40 L80 80 L40 80 Z',
    )
    // none stretches it to the box, as the picture is drawn
    expect(traced({ preserveAspectRatio: 'none' }).red).toBe('M20 40 L40 40 L40 80 L20 80 Z')
  })

  it('keeps the original visible when asked to', () => {
    const editor = editorWith(
      [createImage({ id: 'img', width: 100, height: 50, href: 'data:,' })],
      ['img'],
    )
    commitTrace(editor, 'img', RESULT, { keepOriginal: true, decimals: 2, name: 'Traced image' })
    expect(editor.document.project.nodes.img!.visible).toBe(true)
  })
})
