// SPDX-License-Identifier: Apache-2.0
// Opacity masks (docs/spec/svg-effects.md, Opacity masks).
import { describe, expect, it } from 'vitest'
import {
  createBlankProject,
  createEllipse,
  createGroup,
  createLine,
  createRect,
} from '../model/factories'
import { maskLayerOf, maskRegion } from '../model/clip'
import type { Project, SceneNode } from '../model/types'
import { MakeMaskCommand, ReleaseMaskCommand } from '../store/clip-actions'
import { importSvg } from './svg-import'
import { exportStaticSvg } from './svg-export'
import { readSvgFile, serializeSvgFile } from './svg-file'

function drawing(...nodes: SceneNode[]): Project {
  return {
    ...createBlankProject(),
    width: 200,
    height: 100,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
  }
}

function masked(mode: 'luminance' | 'alpha' = 'luminance'): Project {
  const photo = createRect({ id: 'photo', width: 100, height: 80 })
  const fade = createEllipse({
    id: 'fade',
    rx: 30,
    ry: 30,
    transform: { x: 50, y: 40 },
    fill: { kind: 'solid', color: '#ffffff' },
  })
  return MakeMaskCommand(
    ['photo', 'fade'],
    createGroup({ id: 'm', name: 'Mask group' }),
    mode,
  ).apply(drawing(photo, fade))
}

describe('opacity masks', () => {
  it('make opacity mask groups the layers and masks them with the top layer', () => {
    const project = masked()
    expect(project.rootIds).toEqual(['m'])
    expect(project.nodes.m).toMatchObject({ mask: 'luminance', children: ['photo', 'fade'] })
  })

  it('release opacity mask draws the mask layer again', () => {
    const released = ReleaseMaskCommand('m').apply(masked())
    expect(released.nodes.m).not.toHaveProperty('mask')
    const svg = exportStaticSvg(released)
    expect(svg).not.toContain('<mask')
    expect(svg).toContain('<circle')
  })

  it('a masked group exports a mask with the top layer and leaves it out of the content', () => {
    const svg = exportStaticSvg(masked('alpha'))
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const group = document.querySelector('g[mask]')!
    const id = /url\(#([^)]+)\)/.exec(group.getAttribute('mask')!)![1]
    const mask = document.getElementById(id!)!
    expect(mask.localName).toBe('mask')
    expect(mask.getAttribute('mask-type')).toBe('alpha')
    expect(mask.firstElementChild!.localName).toBe('circle')
    expect(Array.from(group.children).map((child) => child.localName)).toEqual(['rect'])
  })

  it('a masked straight line keeps its mask region and opens as a masked group again', () => {
    const line = createLine({ id: 'line', x2: 180, y2: 0, transform: { x: 10, y: 50 } })
    const cover = createRect({ id: 'cover', width: 200, height: 100 })
    const project = MakeMaskCommand(
      ['line', 'cover'],
      createGroup({ id: 'm', name: 'Mask group' }),
      'luminance',
    ).apply(drawing(line, cover))
    // a line's box has no height, so a region in fractions of it would hide the line
    const svg = exportStaticSvg(project)
    const mask = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('mask')!
    expect(mask.getAttribute('maskUnits')).toBe('userSpaceOnUse')
    expect(Number(mask.getAttribute('height'))).toBeGreaterThan(1000)
    const [id] = importSvg(svg).project.rootIds
    expect(importSvg(svg).project.nodes[id!]).toMatchObject({ mask: 'luminance' })
  })

  it('a masked group survives save and reopen in both modes', () => {
    for (const mode of ['luminance', 'alpha'] as const) {
      const reopened = readSvgFile(serializeSvgFile(masked(mode)), 'a.svg').project
      expect(reopened.nodes.m).toMatchObject({ mask: mode, children: ['photo', 'fade'] })
    }
  })

  it('a plain SVG group mask opens as a masked group', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><mask id="k" style="mask-type:alpha"><circle cx="50" cy="50" r="20" fill="#fff"/><rect width="10" height="10"/></mask></defs><g id="g" mask="url(#k)"><rect width="100" height="100"/></g></svg>',
    )
    const node = project.nodes.g!
    expect(node).toMatchObject({ type: 'group', mask: 'alpha' })
    const children = node.type === 'group' ? node.children : []
    expect(children).toHaveLength(2)
    const layer = project.nodes[children[1]!]!
    expect(layer.type).toBe('group')
    expect(layer.type === 'group' && layer.children).toHaveLength(2)
    expect(node.attrs?.mask).toBeUndefined()
    expect(project.preserved?.defs ?? '').not.toContain('<mask')
    expect(exportStaticSvg(project)).toMatch(/<mask id="mask-1" mask-type="alpha" /)
  })

  it('a mask on an empty group stays verbatim and draws nothing', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><mask id="k"><circle r="5" fill="#fff"/></mask></defs><g id="g" mask="url(#k)"/></svg>',
    )
    expect(project.nodes.g).toMatchObject({ children: [], attrs: { mask: 'url(#k)' } })
    expect(project.preserved?.defs).toContain('id="k"')
  })

  it('a mask whose content does not import stays in the definitions', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><mask id="k"><script/></mask></defs><g id="g" mask="url(#k)"><rect width="100" height="100"/></g></svg>',
    )
    expect(project.nodes.g!.attrs?.mask).toBe('url(#k)')
    expect(project.preserved?.defs).toContain('id="k"')
  })

  it('a mask on a single shape or with its own region stays verbatim', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><mask id="one"><circle r="5" fill="#fff"/></mask><mask id="two" x="0" y="0" width="5" height="5" maskUnits="userSpaceOnUse"><circle r="5"/></mask></defs><rect id="r" width="10" height="10" mask="url(#one)"/><g id="g" mask="url(#two)"><rect width="5" height="5"/></g></svg>',
    )
    expect(project.nodes.r!.attrs?.mask).toBe('url(#one)')
    expect(project.nodes.g!.attrs?.mask).toBe('url(#two)')
    expect(project.preserved?.defs).toContain('id="one"')
    expect(project.preserved?.defs).toContain('id="two"')
  })

  it('a mask that inherits styles stays verbatim and takes them along', () => {
    const art = '<g id="g" mask="url(#k)"><rect width="100" height="100" fill="#f00"/></g>'
    const mask = '<mask id="k"><circle r="30"/></mask>'
    const svg = (attributes: string, body: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" ${attributes}>${body}</svg>`
    for (const [file, kept] of [
      [svg('fill="#fff"', mask + art), 'fill="#fff"'],
      [svg('style="fill:#fff"', `<defs>${mask}</defs>${art}`), 'fill="#fff"'],
      [svg('', `<defs fill="#fff">${mask}</defs>${art}`), 'fill="#fff"'],
      [
        svg('', `<g fill="#000"><g stroke="#fff" fill="#fff">${mask}</g></g>${art}`),
        'stroke="#fff"',
      ],
      [svg('', `<style>defs{fill:#fff}</style><defs>${mask}</defs>${art}`), 'fill="#fff"'],
    ] as const) {
      const { project } = importSvg(file)
      expect(project.nodes.g!.attrs?.mask, file).toBe('url(#k)')
      // on the mask itself: the canvas and a save draw it outside the elements it had them from
      const kept_ = /<mask[^>]*>/.exec(project.preserved!.defs)![0]
      expect(kept_, file).toContain(kept)
      expect(kept_, file).not.toContain('#000')
      expect(/<mask[^>]*>/.exec(exportStaticSvg(project))![0], file).toContain(kept)
    }
  })

  it('a mask that says inherit takes the value it inherits', () => {
    for (const own of ['fill="inherit"', 'style="fill:inherit"', '']) {
      const { project } = importSvg(
        `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><g fill="#fff"><defs fill="inherit"><mask id="k" ${own}><circle r="30"/></mask></defs></g><g id="g" mask="url(#k)"><rect width="100" height="100"/></g></svg>`,
      )
      const kept = new DOMParser()
        .parseFromString(exportStaticSvg(project), 'image/svg+xml')
        .querySelector('mask')!
      expect(kept.getAttribute('fill'), own).toBe('#fff')
      // the last declaration wins
      expect(kept.getAttribute('style') ?? 'fill:#fff', own).toMatch(/fill:\s*#fff$/)
    }
  })

  it('a mask takes a relative font size once', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" font-size="2em"><g font-size="50%"><mask id="k" maskUnits="userSpaceOnUse" width="1em" height="1em"><rect width="1em" height="1em" fill="#fff"/></mask></g><g id="g" mask="url(#k)"><rect width="100" height="100"/></g></svg>',
    )
    // 16 px × 2 × 50 %: an em of the kept mask is what it was
    expect(/<mask[^>]*>/.exec(exportStaticSvg(project))![0]).toContain('font-size="16"')
  })

  it('a masked group far from the origin keeps its artwork inside the mask region', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="500000 0 100 100"><mask id="k"><rect x="500000" width="100" height="100" fill="#fff"/></mask><g id="g" mask="url(#k)"><rect x="500000" width="100" height="100"/></g></svg>',
    )
    const svg = exportStaticSvg(project)
    const mask = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('mask')!
    const [x, width] = ['x', 'width'].map((name) => Number(mask.getAttribute(name)))
    expect(x!).toBeLessThan(500_000)
    expect(x! + width!).toBeGreaterThan(500_100)
    // the canvas draws the same region, and the file opens as a masked group again
    expect(maskRegion(project, maskLayerOf(project, project.nodes.g)!)).toMatchObject({ x, width })
    expect(importSvg(svg).project.nodes.g).toMatchObject({ mask: 'luminance' })
  })

  it('a mask two groups share, or on a clipping group, stays verbatim', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><mask id="both"><circle r="5" fill="#fff"/></mask><mask id="one"><circle r="5" fill="#fff"/></mask><clipPath id="c"><rect width="9" height="9"/></clipPath></defs><g id="a" mask="url(#both)"><rect width="5" height="5"/></g><g id="b" mask="url(#both)"><rect width="5" height="5"/></g><g id="cut" clip-path="url(#c)" mask="url(#one)"><rect width="5" height="5"/></g></svg>',
    )
    for (const id of ['a', 'b']) expect(project.nodes[id]!.attrs?.mask).toBe('url(#both)')
    expect(project.nodes.cut).toMatchObject({ clip: true, attrs: { mask: 'url(#one)' } })
    expect(project.nodes.cut).not.toHaveProperty('mask')
    expect(project.preserved?.defs).toContain('id="both"')
    expect(project.preserved?.defs).toContain('id="one"')
  })
})
