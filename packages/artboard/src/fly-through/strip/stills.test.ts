// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// Stills of each theme to look at (docs/spec/fly-through.md, 3.1): with STRIP_STILLS=<folder>
// each theme is written there at rest and with the hero mid-jump, as SVG.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import { stripStill } from './index'
import { FRAME, hasLibrary, themedFlyThrough } from './testing'
import { STRIP_THEMES } from './themes'
import { stripScene } from './world'

const folder = process.env.STRIP_STILLS

describe.skipIf(!folder || !hasLibrary)('platformer stills', () => {
  it('writes each theme at rest and mid-jump', async () => {
    mkdirSync(folder!, { recursive: true })
    for (const theme of STRIP_THEMES) {
      const { flyThrough, track } = await themedFlyThrough(theme.id)
      const scene = stripScene(flyThrough, track)
      // the first arc's top: the hero over the block (a swimming theme has no arc: it passes it)
      const over = scene.arcs[0]
        ? { left: scene.arcs[0].x0, right: scene.arcs[0].x1 }
        : scene.obstacles.find((o) => o.role !== 'coin')!
      const jumpT = ((over.left + over.right) / 2 - FRAME.width / 2) / FRAME.width
      for (const [name, t] of [
        ['rest', 0],
        ['jump', jumpT],
        ['step', 1.2],
      ] as const)
        writeFileSync(
          join(folder!, `${theme.id}-${name}.svg`),
          stripStill(flyThrough, track, t, FRAME),
        )
    }
  })
})
