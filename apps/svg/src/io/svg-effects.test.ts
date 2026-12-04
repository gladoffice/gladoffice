// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createBlankProject, createGroup, createLine, createRect } from '../model/factories'
import type { Project, SceneNode } from '../model/types'
import { forAll, SetNodePropsCommand } from '../store/commands'
import { exportAnimatedSvg } from './animated-svg-export'
import { exportLottie } from './lottie-export'
import { importSvg } from './svg-import'
import { exportStaticSvg } from './svg-export'
import { readSvgFile, serializeSvgFile } from './svg-file'

const SHADOW = { x: 3, y: 5, blur: 2, color: '#112233', opacity: 0.5 }

function drawing(...nodes: SceneNode[]): Project {
  return {
    ...createBlankProject(),
    width: 200,
    height: 100,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
  }
}

const box = (extra: Partial<SceneNode> = {}) =>
  ({
    ...createRect({ id: 'box', width: 40, height: 20, transform: { x: 10, y: 10 } }),
    ...extra,
  }) as SceneNode

function parse(svg: string): Document {
  return new DOMParser().parseFromString(svg, 'image/svg+xml')
}

function filterOf(svg: string): Element {
  const document = parse(svg)
  const reference = document.querySelector('[filter]')!.getAttribute('filter')!
  const id = /url\(#([^)]+)\)/.exec(reference)![1]
  return document.getElementById(id)!
}

describe('blur and drop shadow in SVG', () => {
  it('a blurred layer exports a filter with a Gaussian blur', () => {
    const filter = filterOf(exportStaticSvg(drawing(box({ blur: 4 }))))
    expect(filter.localName).toBe('filter')
    expect(Array.from(filter.children).map((child) => child.localName)).toEqual(['feGaussianBlur'])
    expect(filter.children[0].getAttribute('stdDeviation')).toBe('4')
  })

  it('a drop shadow exports feDropShadow with its offset, blur, colour and opacity', () => {
    const filter = filterOf(exportStaticSvg(drawing(box({ shadow: SHADOW }))))
    const shadow = filter.children[0]
    expect(filter.children).toHaveLength(1)
    expect(shadow.localName).toBe('feDropShadow')
    expect(shadow.getAttribute('dx')).toBe('3')
    expect(shadow.getAttribute('dy')).toBe('5')
    expect(shadow.getAttribute('stdDeviation')).toBe('2')
    expect(shadow.getAttribute('flood-color')).toBe('#112233')
    expect(shadow.getAttribute('flood-opacity')).toBe('0.5')
  })

  it('blur and shadow together export the blur then the shadow', () => {
    const filter = filterOf(
      exportAnimatedSvg(drawing(box({ blur: 2, shadow: SHADOW })), { loop: true }),
    )
    expect(Array.from(filter.children).map((child) => child.localName)).toEqual([
      'feGaussianBlur',
      'feDropShadow',
    ])
  })

  it('the filter region covers the artboard and the layer grown by its blur and offset', () => {
    const far = createRect({ id: 'far', width: 40, height: 20, transform: { x: 0, y: 0 } })
    const filter = filterOf(
      exportStaticSvg(drawing({ ...far, transform: { ...far.transform, x: 900 }, blur: 10 })),
    )
    expect(filter.getAttribute('filterUnits')).toBe('userSpaceOnUse')
    const x = Number(filter.getAttribute('x'))
    const width = Number(filter.getAttribute('width'))
    expect(x).toBeLessThanOrEqual(-200)
    expect(x + width).toBeGreaterThanOrEqual(400)
    // a group's contents far out in its own coordinates are still inside
    const inside = createRect({ id: 'inside', width: 40, height: 20, transform: { x: 5000 } })
    const group = { ...createGroup({ id: 'g', children: ['inside'] }), blur: 10 } as SceneNode
    const project = drawing(group, inside)
    const grouped = filterOf(exportStaticSvg({ ...project, rootIds: ['g'] }))
    const right = Number(grouped.getAttribute('x')) + Number(grouped.getAttribute('width'))
    expect(right).toBeGreaterThanOrEqual(5070)
    // a flat line (no height) still gets a region with height
    const line = createLine({ id: 'flat', x2: 100, y2: 0 })
    const flat = filterOf(exportStaticSvg(drawing({ ...line, shadow: SHADOW } as SceneNode)))
    expect(Number(flat.getAttribute('height'))).toBeGreaterThan(0)
  })

  it('blur and shadow survive save and reopen', () => {
    const saved = serializeSvgFile(drawing(box({ blur: 1.5, shadow: SHADOW })))
    const node = readSvgFile(saved, 'a.svg').project.nodes.box!
    expect(node.blur).toBe(1.5)
    expect(node.shadow).toEqual(SHADOW)
  })

  it('a plain SVG Gaussian blur filter opens as an editable blur', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><filter id="f" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter></defs><rect id="r" width="10" height="10" filter="url(#f)"/></svg>',
    )
    const node = project.nodes.r!
    expect(node.blur).toBe(3)
    expect(node.attrs?.filter).toBeUndefined()
    expect(project.preserved?.defs ?? '').not.toContain('<filter')
  })

  it('a plain SVG feDropShadow filter opens as an editable shadow', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><filter id="s"><feDropShadow dx="2" dy="4" stdDeviation="1" flood-color="#ff0000" flood-opacity="0.25"/></filter></defs><rect id="r" width="10" height="10" style="filter:url(#s)"/></svg>',
    )
    expect(project.nodes.r!.shadow).toEqual({
      x: 2,
      y: 4,
      blur: 1,
      color: '#ff0000',
      opacity: 0.25,
    })
    expect(project.nodes.r!.attrs?.filter).toBeUndefined()
  })

  it('a filter the model cannot hold stays verbatim', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><filter id="f"><feOffset dx="2"/><feGaussianBlur stdDeviation="3"/></filter></defs><rect id="r" width="10" height="10" filter="url(#f)"/></svg>',
    )
    const node = project.nodes.r!
    expect(node.blur).toBeUndefined()
    expect(node.attrs?.filter).toBe('url(#f)')
    expect(project.preserved?.defs).toContain('<filter id="f"')
  })

  it('a filter shared with kept markup stays in the defs', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><filter id="f"><feGaussianBlur stdDeviation="3"/></filter></defs><rect id="r" width="10" height="10" filter="url(#f)"/><foreignObject filter="url(#f)" width="5" height="5"/></svg>',
    )
    expect(project.nodes.r!.blur).toBe(3)
    expect(project.preserved?.defs).toContain('<filter id="f"')
  })

  it('setting a blur replaces a kept filter attribute', () => {
    const node = box({ attrs: { filter: 'url(#kept)' } })
    const project = SetNodePropsCommand(['box'], forAll({ blur: 2 })).apply(drawing(node))
    expect(project.nodes.box!.attrs?.filter).toBeUndefined()
    expect(exportStaticSvg(project)).not.toContain('url(#kept)')
  })

  it('the Lottie export warns once about blur and shadow', () => {
    const second = { ...box({ shadow: SHADOW }), id: 'second' } as SceneNode
    const { warningMessages } = exportLottie(drawing(box({ blur: 2 }), second))
    expect(
      warningMessages.filter((message) => message.key === 'io.lottie.effectsIgnored'),
    ).toHaveLength(1)
  })
})

describe('blend modes', () => {
  it('a blend mode exports as mix-blend-mode after the kept style', () => {
    const svg = exportStaticSvg(drawing(box({ blend: 'multiply', attrs: { style: '-x-kept:1' } })))
    expect(svg).toContain('style="-x-kept:1;mix-blend-mode:multiply"')
  })

  it('a blend mode survives save and reopen', () => {
    const saved = serializeSvgFile(drawing(box({ blend: 'screen' })))
    expect(readSvgFile(saved, 'a.svg').project.nodes.box!.blend).toBe('screen')
  })

  it("a plain SVG mix-blend-mode opens as the layer's blend mode", () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect id="a" width="5" height="5" style="mix-blend-mode:difference"/><rect id="b" width="5" height="5" mix-blend-mode="normal"/><rect id="c" width="5" height="5" style="mix-blend-mode:plus-lighter"/></svg>',
    )
    expect(project.nodes.a!.blend).toBe('difference')
    expect(project.nodes.a!.attrs).not.toHaveProperty('mix-blend-mode')
    expect(project.nodes.b!.blend).toBeUndefined()
    expect(project.nodes.b!.attrs).not.toHaveProperty('mix-blend-mode')
    expect(project.nodes.c!.attrs?.['mix-blend-mode']).toBe('plus-lighter')
  })

  it('the Lottie export warns once about blend modes', () => {
    const second = { ...box({ blend: 'hue' }), id: 'second' } as SceneNode
    const { warningMessages } = exportLottie(drawing(box({ blend: 'multiply' }), second))
    expect(
      warningMessages.filter((message) => message.key === 'io.lottie.blendIgnored'),
    ).toHaveLength(1)
  })
})
