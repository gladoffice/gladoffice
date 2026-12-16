// SPDX-License-Identifier: Apache-2.0
// svg_apply's replaceMarkup (docs/spec/svg-editor.md, AI and Code mode).
import { describe, expect, it } from 'vitest'
import { drawingFromMarkup, serializeSvgFile } from '../io/svg-file'
import { createBlankProject } from '../model/factories'
import { applySvgOps } from './svg-ops'

const MARKUP =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect x="10" y="10" width="30" height="20" fill="#336699"/></svg>'

describe('replaceMarkup', () => {
  it("replaces the drawing as Code mode's Apply does", async () => {
    const before = { ...createBlankProject(), name: 'Mine' }
    const result = await applySvgOps(before, [
      { op: 'replaceMarkup', markup: MARKUP },
      { op: 'setArtboard', background: '#112233' },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    const applied = drawingFromMarkup(MARKUP, 'Mine').project
    expect(result.project).toMatchObject({ name: 'Mine', width: 120, height: 80 })
    expect(result.project.background).toBe('#112233')
    expect(Object.keys(result.project.nodes)).toHaveLength(Object.keys(applied.nodes).length)
  })

  it('later ops of the batch edit a gallery shape the markup brings', async () => {
    const star = await applySvgOps(createBlankProject(), [
      { op: 'addShape', id: 'star', shapeId: 'star', x: 10, y: 10, width: 50, height: 50 },
    ])
    if ('failure' in star) throw new Error(star.failure.error)
    const result = await applySvgOps(createBlankProject(), [
      { op: 'replaceMarkup', markup: serializeSvgFile(star.project) },
      { op: 'update', id: 'star', width: 80 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.project.nodes.star).toMatchObject({ type: 'shape' })
  })

  it('rejects markup that does not parse', async () => {
    const result = await applySvgOps(createBlankProject(), [
      { op: 'replaceMarkup', markup: '<svg><rect></svg>' },
    ])
    expect(result).toMatchObject({ failure: { index: 0, error: /markup cannot be read/ } })
  })
})
