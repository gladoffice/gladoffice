// SPDX-License-Identifier: Apache-2.0
// The artboard background in every export (docs/spec/svg-editor.md, Artboard settings).
import { describe, expect, it } from 'vitest'
import { createRect } from '../model/factories'
import { NO_BACKGROUND } from '../model/background'
import type { Project } from '../model/types'
import { exportAnimatedSvg } from './animated-svg-export'
import { exportLottie } from './lottie-export'
import { importLottie } from './lottie-import'
import { frameSvg } from './png-export'
import { exportStaticSvg } from './svg-export'
import { serializeSvgFile } from './svg-file'
import { importSvg } from './svg-import'

function drawing(background: string): Project {
  const card = createRect({ id: 'card', name: 'Card', width: 40, height: 20 })
  return {
    version: 1,
    id: 'background',
    name: 'Background',
    width: 200,
    height: 100,
    background,
    fps: 30,
    duration: 1000,
    nodes: { card },
    rootIds: ['card'],
    tracks: [],
  }
}

const backgroundRect =
  /<rect data-artboard-background="" width="200" height="100" fill="#fdf6e3"\/>/

describe('the artboard background', () => {
  it('the artboard background is written to every export and read back on import', () => {
    const project = drawing('#fdf6e3')
    for (const svg of [
      exportStaticSvg(project),
      exportAnimatedSvg(project, { loop: true }),
      serializeSvgFile(project),
    ]) {
      // first in the drawing, below every layer
      expect(svg).toMatch(backgroundRect)
      expect(svg.indexOf('<rect data-artboard')).toBeLessThan(svg.indexOf('data-name="Card"'))
      const imported = importSvg(svg).project
      expect(imported.background).toBe('#fdf6e3')
      expect(imported.rootIds).toHaveLength(1)
      expect(Object.values(imported.nodes).map((node) => node.name)).toEqual(['Card'])
    }
    // PNG, frames and video: the project colour once, or transparent when asked
    expect(frameSvg(project, 0, project.background).match(/#fdf6e3/g)).toHaveLength(1)
    expect(frameSvg(project, 0, null)).not.toContain('#fdf6e3')
    expect(frameSvg(project, 0, '#000000')).not.toContain('#fdf6e3')
    // Lottie: a solid layer at the bottom, which the importer takes back as the background
    const { lottie } = exportLottie(project)
    const layers = lottie.layers as Array<Record<string, unknown>>
    expect(layers.at(-1)).toMatchObject({ ty: 1, sc: '#fdf6e3', sw: 200, sh: 100 })
    const reopened = importLottie(lottie)
    expect(reopened.project.background).toBe('#fdf6e3')
    expect(reopened.project.rootIds).toHaveLength(1)
    expect(reopened.warnings).toEqual([])
  })

  it('a background of None exports transparent and imports as None', () => {
    const project = drawing(NO_BACKGROUND)
    for (const svg of [exportStaticSvg(project), serializeSvgFile(project)]) {
      expect(svg).not.toContain('data-artboard-background')
      expect(importSvg(svg).project.background).toBe(NO_BACKGROUND)
    }
    const layers = exportLottie(project).lottie.layers as Array<Record<string, unknown>>
    expect(layers.some((layer) => layer.ty === 1)).toBe(false)
    // another app's rectangle with the same size stays a layer
    const plain = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#fff"/></svg>',
    ).project
    expect(plain.background).toBe(NO_BACKGROUND)
    expect(plain.rootIds).toHaveLength(1)
  })
})
