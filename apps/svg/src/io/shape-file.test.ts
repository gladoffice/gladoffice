// SPDX-License-Identifier: Apache-2.0
// A gallery shape in the saved file: the model, and a plain path with its parameters in the
// markup (docs/spec/svg-editor.md, Basic shapes).
import { describe, expect, it, vi } from 'vitest'
import { createBlankProject } from '../model/factories'
import type { Project, ShapeNode } from '../model/types'
import { newShapeNode, redrawShape } from '../shapes/shape-path'
import { Editor } from '../store/editor.svelte'
import { openSvgText } from '../utils/file-operations'
import { freshOutlines } from '../shapes/fresh-outlines'
import { shapeMarkupAttributes } from './shape-file'
import { importSvg } from './svg-import'
import { readSvgFile, serializeSvgFile } from './svg-file'

// the editor's gallery loader, made to fail on demand (an offline open)
const gallery = vi.hoisted(() => ({ fail: false }))
vi.mock('../shapes/lazy.svelte', async (original) => {
  const actual = await original<typeof import('../shapes/lazy.svelte')>()
  return {
    ...actual,
    loadShapeKit: () =>
      gallery.fail ? Promise.reject(new Error('offline')) : actual.loadShapeKit(),
  }
})

function withShape(shape: ShapeNode): Project {
  return { ...createBlankProject(), nodes: { [shape.id]: shape }, rootIds: [shape.id] }
}

const arrow = () =>
  redrawShape(
    newShapeNode('arrow-right', { x: 40, y: 50, width: 200, height: 80 }, { id: 'arrow' }),
    { adjust: { adj1: 40000, adj2: 30000 } },
  )

describe('shape layers in the file', () => {
  it('a shape layer round-trips through the saved file', () => {
    const shape = arrow()
    const text = serializeSvgFile(withShape(shape))
    // the markup is a plain path with its parameters beside it
    expect(text).toMatch(/<path[^>]* d="M[^"]+"/)
    expect(text).toContain('data-gladoffice-shape="arrow-right"')
    expect(text).toContain('data-gladoffice-shape-size="200 80"')
    expect(text).toContain('data-gladoffice-shape-adjust="adj1=40000;adj2=30000"')
    const opened = readSvgFile(text, 'arrow.svg')
    expect(opened.fromMetadata).toBe(true)
    expect(opened.project.nodes.arrow).toEqual(shape)
  })

  it('a shape path opens as the shape without the model', () => {
    const shape = arrow()
    const text = serializeSvgFile(withShape(shape))
    const markup = text.replace(/<metadata>[\s\S]*?<\/metadata>/, '')
    expect(markup).not.toContain('<metadata>')
    const { project } = importSvg(markup)
    const node = Object.values(project.nodes).find((candidate) => candidate.type === 'shape')
    expect(node).toMatchObject({
      type: 'shape',
      shapeId: 'arrow-right',
      width: 200,
      height: 80,
      adjust: { adj1: 40000, adj2: 30000 },
      d: shape.d,
    })
    // the parameters are not kept twice as unknown attributes, and it sits where it was
    expect(node!.attrs?.['data-gladoffice-shape']).toBeUndefined()
    expect(node!.transform.x).toBeCloseTo(40)
    expect(node!.transform.y).toBeCloseTo(50)
    expect(node!.transform.anchorX).toBeCloseTo(100)
  })

  it('a path whose shape attributes are broken stays a plain path', () => {
    const path = (attributes: string) =>
      Object.values(
        importSvg(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0H10V10Z" ${attributes}/></svg>`,
        ).project.nodes,
      )[0]!
    const node = path('data-gladoffice-shape="star-5" data-gladoffice-shape-size="ten 10"')
    expect(node.type).toBe('path')
    expect(node.attrs?.['data-gladoffice-shape']).toBe('star-5')
    // a size beyond the numbers, a zero size or an adjustment beyond the numbers
    const huge = `1${'0'.repeat(400)}`
    for (const attributes of [
      `data-gladoffice-shape="star-5" data-gladoffice-shape-size="${huge} 10"`,
      'data-gladoffice-shape="star-5" data-gladoffice-shape-size="0 10"',
      // beyond MAX_SHAPE_SIZE
      'data-gladoffice-shape="star-5" data-gladoffice-shape-size="20000000 10"',
      // an adjustment with two values
      'data-gladoffice-shape="arrow-right" data-gladoffice-shape-size="10 10" data-gladoffice-shape-adjust="adj1=25000=bad"',
      `data-gladoffice-shape="arrow-right" data-gladoffice-shape-size="10 10" data-gladoffice-shape-adjust="adj1=${huge}"`,
    ])
      expect(path(attributes).type, attributes).toBe('path')
  })

  it('a file with a shape layer is marked as the newer model it is', () => {
    // an older editor that cannot read a shape layer opens such a file read-only
    const text = serializeSvgFile(withShape(arrow()))
    expect(text).toMatch(/"format":\s*"glad-svg",\s*"schema":\s*1,\s*"minor":\s*1/)
    expect(serializeSvgFile(createBlankProject())).not.toMatch(/"minor"/)
  })

  it('a model shape with no size or a size beyond the numbers does not open', () => {
    const text = serializeSvgFile(withShape(arrow()))
    for (const broken of [
      text.replace(/"width":\s*200/, '"width": 0'),
      text.replace(/"width":\s*200/, '"width": 1e160'),
      text.replace(/"adj1":\s*40000/, '"adj1": "wide"'),
    ]) {
      expect(broken).not.toBe(text)
      // the model is refused, the drawing opens from its markup
      expect(readSvgFile(broken, 'arrow.svg').fromMetadata).toBe(false)
    }
  })

  it('a clean save of adjustments in any order matches its markup', () => {
    const shape = redrawShape(arrow(), { adjust: { adj2: 30000, adj1: 40000 } })
    const text = serializeSvgFile(withShape(shape))
    expect(text).toContain('data-gladoffice-shape-adjust="adj1=40000;adj2=30000"')
    const opened = readSvgFile(text, 'arrow.svg')
    expect(opened.fromMetadata).toBe(true)
    expect(opened.markupDiffers).toBe(false)
  })

  it("a path morph track on a shape is dropped on open: the outline follows the shape's parameters", async () => {
    const { shape, text } = staleFile()
    const opened = readSvgFile(text, 'arrow.svg')
    expect(opened.fromMetadata).toBe(true)
    expect(opened.project.tracks).toEqual([])
    expect(opened.staleShapes).toEqual([shape.id])
    // drawn again from its parameters once the gallery is there
    const fresh = await freshOutlines(opened.project, opened.staleShapes!)
    expect((fresh.nodes[shape.id] as ShapeNode).d).toBe(shape.d)
  })

  it('the open waits for the redraw: nothing is edited or saved before it', async () => {
    const { shape, text } = staleFile()
    const editor = new Editor()
    const blank = editor.document.project
    const opening = openSvgText(editor, text, 'arrow.svg', {})
    // until the gallery has drawn the outline, the stale drawing is not in the document
    expect(editor.document.project).toBe(blank)
    await opening
    const opened = editor.document.project.nodes[shape.id] as ShapeNode
    expect(opened.d).toBe(shape.d)
    // it opened clean, with no undo or redo of its own
    expect(editor.document.isDirty()).toBe(false)
    expect(editor.document.canUndo()).toBe(false)
    expect(editor.document.canRedo()).toBe(false)
  })

  it('a stale outline whose gallery cannot load fails the open', async () => {
    const { text } = staleFile()
    const editor = new Editor()
    const blank = editor.document.project
    gallery.fail = true
    try {
      await expect(openSvgText(editor, text, 'arrow.svg', {})).rejects.toThrow()
    } finally {
      gallery.fail = false
    }
    expect(editor.document.project).toBe(blank)
  })

  it('a tiny size is written as a size the markup reader takes', () => {
    const attributes = shapeMarkupAttributes({ ...arrow(), width: 0.0004 })
    expect(attributes['data-gladoffice-shape-size']).toBe('0.001 80')
  })
})

/** A file an early build saved: an arrow keyed as a path morph, its base d stale. */
function staleFile(): { shape: ShapeNode; text: string } {
  const shape = arrow()
  const stale = 'M0 0H10V10H0Z'
  const morph = (d: string, index: number) => ({
    id: `k${index}`,
    time: index * 500,
    value: d,
    easing: { kind: 'linear' as const },
  })
  const project: Project = {
    ...withShape({ ...shape, d: stale }),
    tracks: [
      {
        id: 'legacy-d',
        nodeId: shape.id,
        property: 'pathD',
        keyframes: [stale, shape.d].map(morph),
      },
    ],
  }
  return { shape, text: serializeSvgFile(project) }
}
