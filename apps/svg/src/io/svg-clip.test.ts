// SPDX-License-Identifier: Apache-2.0
// Clipping groups (docs/spec/svg-effects.md, Clipping).
import { describe, expect, it } from 'vitest'
import {
  createBlankProject,
  createEllipse,
  createGroup as group,
  createImage,
  createRect,
} from '../model/factories'
import type { Project, SceneNode } from '../model/types'
import { MakeClipCommand, ReleaseClipCommand } from '../store/clip-actions'
import { exportLottie } from './lottie-export'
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

const photo = () =>
  createRect({ id: 'photo', width: 100, height: 80, fill: { kind: 'solid', color: '#ff0000' } })
const lens = () => createEllipse({ id: 'lens', rx: 30, ry: 30, transform: { x: 50, y: 40 } })

function clipped(): Project {
  return MakeClipCommand(['photo', 'lens'], group({ id: 'clip', name: 'Clip group' })).apply(
    drawing(photo(), lens()),
  )
}

describe('clipping groups', () => {
  it('make clipping mask groups the layers and clips them with the top shape', () => {
    const project = clipped()
    expect(project.rootIds).toEqual(['clip'])
    expect(project.nodes.clip).toMatchObject({
      type: 'group',
      clip: true,
      children: ['photo', 'lens'],
    })
  })

  it('make clipping mask is refused when the top layer is no clip shape', () => {
    const picture = createImage({ id: 'pic', width: 10, height: 10 })
    const before = drawing(photo(), picture)
    const after = MakeClipCommand(['photo', 'pic'], group({ id: 'clip' })).apply(before)
    expect(after).toBe(before)
  })

  it('release clipping mask draws the shape again as one undo step', () => {
    const released = ReleaseClipCommand('clip').apply(clipped())
    const node = released.nodes.clip!
    expect(node.type === 'group' && node.clip).toBeFalsy()
    expect(exportStaticSvg(released)).not.toContain('clip-path')
    expect(exportStaticSvg(released)).toContain('<circle')
  })

  it('a clipping group exports a clipPath with the top shape and leaves it out of the content', () => {
    const svg = exportStaticSvg(clipped())
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const clipGroup = document.querySelector('g[clip-path]')!
    const id = /url\(#([^)]+)\)/.exec(clipGroup.getAttribute('clip-path')!)![1]
    const clipPath = document.getElementById(id)!
    expect(clipPath.localName).toBe('clipPath')
    expect(clipPath.firstElementChild!.localName).toBe('ellipse')
    expect(clipPath.firstElementChild!.getAttribute('transform')).toBe('translate(50 40)')
    expect(Array.from(clipGroup.children).map((child) => child.localName)).toEqual(['rect'])
  })

  it('a clipping group survives save and reopen', () => {
    const reopened = readSvgFile(serializeSvgFile(clipped()), 'a.svg').project
    expect(reopened.nodes.clip).toMatchObject({ clip: true, children: ['photo', 'lens'] })
  })

  it('a plain SVG group clip opens as a clipping group', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><clipPath id="c"><circle cx="50" cy="50" r="20"/></clipPath></defs><g id="g" clip-path="url(#c)"><rect width="100" height="100"/></g></svg>',
    )
    const node = project.nodes.g!
    expect(node).toMatchObject({ type: 'group', clip: true })
    const children = node.type === 'group' ? node.children : []
    expect(children).toHaveLength(2)
    expect(project.nodes[children[1]!]).toMatchObject({ type: 'ellipse', rx: 20 })
    expect(node.attrs?.['clip-path']).toBeUndefined()
    expect(project.preserved?.defs ?? '').not.toContain('clipPath')
    expect(exportStaticSvg(project)).toMatch(
      /<clipPath id="clip-1"><ellipse transform="translate\(50 50\)" rx="20" ry="20"\/><\/clipPath>/,
    )
  })

  it('a clip on a single shape or with several shapes stays verbatim', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><clipPath id="one"><circle r="5"/></clipPath><clipPath id="two"><circle r="5"/><rect width="2" height="2"/></clipPath></defs><rect id="r" width="10" height="10" clip-path="url(#one)"/><g id="g" clip-path="url(#two)"><rect width="5" height="5"/></g></svg>',
    )
    expect(project.nodes.r!.attrs?.['clip-path']).toBe('url(#one)')
    expect(project.nodes.g!.attrs?.['clip-path']).toBe('url(#two)')
    expect(project.preserved?.defs).toContain('id="one"')
    expect(project.preserved?.defs).toContain('id="two"')
  })

  it('the Lottie export warns once about clipping groups', () => {
    const { warningMessages } = exportLottie(clipped())
    expect(
      warningMessages.filter((message) => message.key === 'io.lottie.clipIgnored'),
    ).toHaveLength(1)
  })
})
