// SPDX-License-Identifier: Apache-2.0
// A rectangle's ry and a partial ellipse in the file (docs/spec/svg-editor.md, Shape handles).
import { describe, expect, it } from 'vitest'
import { arcPathData, isPartialEllipse } from '../model/arc'
import { createBlankProject, createEllipse, createRect } from '../model/factories'
import { getNodeLocalBBox, getNodeWorldBBox } from '../model/geometry'
import { arcFromPath } from './svg-arc'
import { clipShapeMarkup } from './svg-serialization'
import type { EllipseNode, Project, RectNode, SceneNode } from '../model/types'
import { shapeToPathData } from '../engine/to-path'
import { exportStaticSvg } from './svg-export'
import { readSvgFile, serializeSvgFile } from './svg-file'
import { importSvg } from './svg-import'

function projectOf(...nodes: SceneNode[]): Project {
  return {
    ...createBlankProject(),
    width: 400,
    height: 300,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
  }
}

const pie = (extra: Partial<EllipseNode> = {}) =>
  createEllipse({
    id: 'pie',
    rx: 80,
    ry: 50,
    startAngle: 30,
    endAngle: 300,
    arcType: 'slice',
    transform: { x: 200, y: 150 },
    ...extra,
  })

const only = (project: Project) => project.nodes[project.rootIds[0]!]!

describe('rectangle corner radii', () => {
  it("a rectangle's ry round-trips and an absent ry equals rx", () => {
    const markup = exportStaticSvg(
      projectOf(
        createRect({ id: 'a', width: 100, height: 60, rx: 10, ry: 20 }),
        createRect({ id: 'b', width: 100, height: 60, rx: 10 }),
      ),
    )
    expect(markup).toMatch(/<rect[^>]* id="a"|<rect[^>]*rx="10" ry="20"/)
    expect(markup).toContain('rx="10" ry="20"')
    // only a differing ry is written
    expect(markup.match(/ry="/g)).toHaveLength(1)
    const back = importSvg(markup).project
    const [a, b] = back.rootIds.map((id) => back.nodes[id] as RectNode)
    expect(a).toMatchObject({ rx: 10, ry: 20 })
    expect(b!.rx).toBe(10)
    expect(b!.ry).toBeUndefined()

    // either radius alone rounds both axes, as in SVG
    const one = (attributes: string) =>
      only(
        importSvg(
          `<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" ${attributes}/></svg>`,
        ).project,
      ) as RectNode
    expect(one('ry="3"')).toMatchObject({ rx: 3 })
    expect(one('ry="3"').ry).toBeUndefined()
    expect(one('rx="2" ry="3"')).toMatchObject({ rx: 2, ry: 3 })
    // a percentage is of the viewport: ry of its height, rx of its width
    const percent = only(
      importSvg(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect width="120" height="120" rx="4" ry="20%"/><rect width="9" height="9" rx="1%"/></svg>',
      ).project,
    ) as RectNode
    expect(percent).toMatchObject({ rx: 4, ry: 40 })
    // a physical or font unit becomes user units, never a bare number
    const units = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="120" height="120" rx="4" ry="1cm"/><rect width="99" height="99" rx="1in" ry="1em"/></svg>',
    ).project
    const [cm, inch] = Object.values(units.nodes) as RectNode[]
    expect(cm.ry).toBeCloseTo(96 / 2.54, 3)
    expect(inch).toMatchObject({ rx: 96, ry: 16 })
    // em and ex are of the element's own font size, itself in its parent's em
    const inherited = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><g font-size="10"><rect width="99" height="99" font-size="2em" rx="1em" ry="1ex"/></g></svg>',
    ).project
    const [em] = Object.values(inherited.nodes).filter((node) => node.type === 'rect')
    expect(em).toMatchObject({ rx: 20, ry: 10 })
    // an elliptical corner converts to a path with elliptical corners
    expect(shapeToPathData(createRect({ width: 100, height: 60, rx: 10, ry: 20 }))).toMatch(
      /^M\s*10 0/,
    )
  })
})

describe('partial ellipses', () => {
  it('a partial ellipse saves as a plain path with its arc data and reopens as an ellipse', () => {
    const project = projectOf(pie())
    const markup = exportStaticSvg(project)
    const path = /<path [^>]*>/.exec(markup)![0]
    expect(path).toContain('data-gladoffice-arc="30 300 slice"')
    expect(path).toContain('data-gladoffice-cx="200"')
    expect(path).toContain('data-gladoffice-rx="80"')
    expect(path).not.toContain('transform=')
    expect(markup).not.toContain('<ellipse')
    // a plain SVG path that any browser draws: its outline around the centre
    expect(path).toContain(`d="${arcPathData(pie() as never, { x: 200, y: 150 })}"`)

    // the markup alone opens as the editable ellipse
    const imported = only(importSvg(markup).project) as EllipseNode
    expect(imported).toMatchObject({
      type: 'ellipse',
      name: 'Ellipse',
      rx: 80,
      ry: 50,
      startAngle: 30,
      endAngle: 300,
      arcType: 'slice',
      transform: { x: 200, y: 150 },
    })
    expect(imported.attrs?.['data-gladoffice-arc']).toBeUndefined()

    // and the saved file through its model, with the markup matching it
    const opened = readSvgFile(serializeSvgFile(project), 'pie.svg')
    expect(opened.markupDiffers).toBe(false)
    expect(only(opened.project)).toMatchObject({ startAngle: 30, endAngle: 300, arcType: 'slice' })

    // each type closes its own way
    expect(arcPathData(pie({ arcType: 'arc' }) as never)).not.toMatch(/Z$/)
    expect(arcPathData(pie({ arcType: 'chord' }) as never)).toMatch(/A [^L]*Z$/)
    expect(arcPathData(pie() as never)).toMatch(/L 0 0 Z$/)
    // a whole ellipse stays an ellipse
    expect(exportStaticSvg(projectOf(createEllipse({ rx: 5, ry: 5 })))).toContain('<circle')
  })

  it('a path whose d no longer matches its arc data opens as a path', () => {
    const markup = exportStaticSvg(projectOf(pie())).replace(/d="M /, 'd="M 1 1 L ')
    const imported = only(importSvg(markup).project)
    expect(imported.type).toBe('path')
    expect(imported.attrs?.['data-gladoffice-arc']).toBeUndefined()
    // malformed data the same
    const odd = exportStaticSvg(projectOf(pie())).replace('30 300 slice', '30 300 wedge')
    expect(only(importSvg(odd).project).type).toBe('path')
  })

  it('a nearly whole arc never collapses on export: it draws as two halves', () => {
    const almost = pie({ startAngle: 0, endAngle: 359.99, arcType: 'chord', rx: 1, ry: 1 })
    const d = arcPathData(almost as never)
    // two arc commands, neither of them over 180°: their ends never meet
    expect(d.match(/A /g)).toHaveLength(2)
    expect(d).not.toMatch(/ 0 1 1 /)
    const back = only(importSvg(exportStaticSvg(projectOf(almost))).project)
    expect(back).toMatchObject({ type: 'ellipse', endAngle: 359.99, arcType: 'chord' })
    // closer to 360° than the file's precision: the whole ellipse, on the canvas as in the file
    expect(isPartialEllipse(pie({ startAngle: 0, endAngle: 359.9999999 }))).toBe(false)
  })

  it("a rotated arc's box reaches the outline's extremes", () => {
    const quarter = createEllipse({
      id: 'q',
      rx: 100,
      ry: 100,
      startAngle: 0,
      endAngle: 90,
      arcType: 'arc',
      transform: { rotation: 45 },
    })
    const box = getNodeWorldBBox(projectOf(quarter), 'q')
    // the 45° point of the arc turns to straight down: y reaches 100
    expect(box.y + box.height).toBeCloseTo(100)
    expect(box.height).toBeCloseTo(100 - 70.7107, 3)
  })

  it('a clipping slice keeps its arc data in a plain SVG', () => {
    const markup = clipShapeMarkup(pie({ id: 'mask' }), 'translate(200 150)')
    expect(markup).toContain('data-gladoffice-arc="30 300 slice"')
    expect(markup).toContain('data-gladoffice-rx="80"')
    const path = new DOMParser()
      .parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml')
      .querySelector('path')!
    expect(arcFromPath(path)?.ellipse).toMatchObject({ startAngle: 30, endAngle: 300 })
  })

  it("an arc's box is its own outline, and it converts to its outline", () => {
    const box = getNodeLocalBBox(pie({ startAngle: 0, endAngle: 90, arcType: 'arc' }))!
    expect(box.x).toBeCloseTo(0)
    expect(box.y).toBeCloseTo(0)
    expect(box.width).toBeCloseTo(80)
    expect(box.height).toBeCloseTo(50)
    const d = shapeToPathData(pie({ startAngle: 0, endAngle: 90, arcType: 'slice' }))
    expect(d).toMatch(/^M\s*80 0 C/)
    expect(d).toMatch(/Z$/)
  })
})
