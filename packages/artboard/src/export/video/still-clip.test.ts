// SPDX-License-Identifier: Apache-2.0
// A recorded talk's camera picture over its scenes' transitions (docs/spec/video.md, 11).
import { expect, it } from 'vitest'
import { createMedia } from '../../media/media'
import type { ArtboardDocument, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { blurScene } from './blur'
import { planVideo } from './plan'
import { frameScene } from './scene'
import { splitLayers } from './split'

const [W, H] = [1000, 500]

function scenes(pictures: [boolean, boolean], flies = false) {
  const page = (picture: boolean): Page => ({
    ...createPage(),
    advanceAfter: 1500,
    elements: [
      createShape({ width: W, height: H }),
      ...(picture
        ? [
            {
              ...createMedia({
                kind: 'video',
                src: 'data:video/webm;base64,AA==',
                mimeType: 'video/webm',
              }),
              clip: { muted: true as const, still: true as const },
              ...(flies && {
                animation: {
                  effect: 'fly-up',
                  trigger: 'auto',
                  delay: 0,
                  duration: 600,
                  order: 0,
                } as const,
              }),
            },
          ]
        : []),
    ],
  })
  const pages = pictures.map(page)
  pages[1]!.transition = { effect: 'push', duration: 800 }
  const doc: ArtboardDocument = { ...createDocument({ width: W, height: H }), kind: 'video', pages }
  const plan = planVideo(doc, { pages: [0, 1], perPage: 1500 })
  const inputs = plan.pages.map((p) => ({
    meta: splitLayers(doc.pages[p.index]!, W, H, p.timeline, p.clicks, true).meta,
  }))
  return (t: number) => frameScene(plan, t, (i) => inputs[i]!)
}

it("the camera's picture stands still over a transition between two scenes that have it", () => {
  const at = (t: number) => scenes([true, true])(t).at(-1)!
  const moving = at(1900)
  expect(moving.transition).toBeDefined()
  expect(moving.ops.map((op) => op.layer)).toEqual([0])
  expect(moving.over).toMatchObject([{ layer: 1, clip: 0.4 }])
  // the transition over, it is a part of its scene again
  expect(at(2500)).not.toHaveProperty('over')
  expect(at(2500).ops).toHaveLength(2)
})

it('the picture comes in with its scene when the one before has none', () => {
  const moving = scenes([false, true])(1900).at(-1)!
  expect(moving.ops).toHaveLength(2)
  expect(moving).not.toHaveProperty('over')
})

it('a still picture with an animation of its own keeps its motion blur', () => {
  const at = scenes([true, true], true)
  const scene = at(1700)
  const layers = {
    rect: () => ({ x: 0, y: 0, w: W, h: H }),
    still: () => false,
    scale: () => 1,
    size: (): [number, number] => [W, H],
  }
  expect(blurScene(scene, 1700, { open: 20, samples: 16 }, at, layers)).toBe(1)
  expect(scene.at(-1)!.over![0]!.trail).toBeDefined()
})
