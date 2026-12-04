// SPDX-License-Identifier: Apache-2.0
// A gallery shape in the saved file: the model, and a plain path with its parameters in the
// markup (docs/spec/svg-editor.md, Basic shapes).
import { describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import type { Project, ShapeNode } from '../model/types'
import { newShapeNode, redrawShape } from '../shapes/shape-path'
import { importSvg } from './svg-import'
import { readSvgFile, serializeSvgFile } from './svg-file'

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
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0H10V10Z" data-gladoffice-shape="star-5" data-gladoffice-shape-size="ten 10"/></svg>`
    const { project } = importSvg(svg)
    const node = Object.values(project.nodes)[0]!
    expect(node.type).toBe('path')
    expect(node.attrs?.['data-gladoffice-shape']).toBe('star-5')
  })
})
