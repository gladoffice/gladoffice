// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import type { Project } from '../model/types'
import { drawingFromMarkup, serializeSvgFile } from './svg-file'

const animated = (project: Project): Project => ({
  ...project,
  tracks: [
    {
      id: 'fade',
      nodeId: project.rootIds[0]!,
      property: 'opacity',
      keyframes: [
        { id: 'a', time: 0, value: 1, easing: { kind: 'linear' } },
        { id: 'b', time: 1000, value: 0, easing: { kind: 'linear' } },
      ],
    },
  ],
})

describe('drawingFromMarkup (Code mode, replaceMarkup)', () => {
  it('markup round trip keeps the drawing', () => {
    const project = animated({ ...createDefaultProject(), name: 'Logo' })
    const text = serializeSvgFile(project)
    const read = drawingFromMarkup(text, 'Logo')
    expect(read.project.tracks).toHaveLength(1)
    expect(serializeSvgFile(read.project)).toBe(text)
  })

  it('edited artwork wins over the model', () => {
    const project = animated(createDefaultProject())
    const text = serializeSvgFile(project).replace(
      '</svg>',
      '<circle id="added" cx="5" cy="5" r="4" fill="#ff0000"/>\n</svg>',
    )
    const read = drawingFromMarkup(text, 'Kept name')
    expect(read.project.name).toBe('Kept name')
    expect(Object.values(read.project.nodes).some((node) => node.type === 'ellipse')).toBe(true)
  })

  it('reads plain SVG from another program', () => {
    const read = drawingFromMarkup(
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="10" height="10"/></svg>',
      'Plain',
    )
    expect(read.project.width).toBe(40)
    expect(Object.keys(read.project.nodes)).toHaveLength(1)
  })

  it("invalid markup throws the parser's message", () => {
    expect(() =>
      drawingFromMarkup('<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>', 'Broken'),
    ).toThrow(/\S/)
    expect(() => drawingFromMarkup('<html></html>', 'Not SVG')).toThrow(/not valid SVG/)
  })
})
