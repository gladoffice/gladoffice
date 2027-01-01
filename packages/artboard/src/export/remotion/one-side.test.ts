// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An effect that changes one side only in a Remotion project (docs/spec/video.md, 13).
import { expect, it } from 'vitest'
import { strFromU8 } from 'fflate'
import type { ElementAnimation } from '../../types'
import { loadPresetPlayer } from '../../animation/preset-player'
import { registerArtboardCapabilities } from '../../host/capabilities'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { renderPageMarkup } from '../html/render'
import { writeRemotion } from './write'

it('a width or a height that changes alone is written along the sides of the shape, turned or not', async () => {
  registerArtboardCapabilities({
    pptxPlayer: async () => ({
      presetMotion: () => ({
        plays: () => true,
        holds: () => false,
        lasts: () => 500,
        keyframes: () => [
          { o: 0, wh: [0, 1] },
          { o: 1, wh: [1, 1] },
        ],
        runtime: () => ({}),
      }),
    }),
  })
  const animation: ElementAnimation = {
    ...{ effect: 'zoom', duration: 500, delay: 0, trigger: 'auto', order: 0 },
    pptxPreset: 'entr:17:10',
  }
  const doc = {
    ...createDocument({ width: 960, height: 540 }),
    pages: [
      {
        ...createPage(),
        elements: [
          { ...createShape(), id: 'flat', animation },
          { ...createShape(), id: 'turned', rotation: 30, animation },
        ],
      },
    ],
  }
  await loadPresetPlayer(doc.pages)
  const project = writeRemotion(doc, {
    scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
  })
  expect(project.leftOut).toEqual([])
  const scene = strFromU8(project.files.get('src/scenes/Scene1.tsx')!)
  const style = (id: string) => new RegExp(`data-el-id=\\{"${id}"\\}[^\\n]*`).exec(scene)![0]
  const grows = String.raw`scale\(\$\{interpolate\(frame, \[0, [^)]*CLAMP\)\}, 1\)`
  expect(style('flat')).toMatch(new RegExp('transform: `' + grows))
  expect(style('turned')).toMatch(new RegExp('transform: `rotate\\(30deg\\) ' + grows))
})
