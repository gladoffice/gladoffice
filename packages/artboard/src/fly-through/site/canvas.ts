// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-canvas.js` of an exported deck or website (docs/spec/fly-through.md, 10.5): the
// canvas kind driven by the fly-through runtime, its decorations' markup read from the fly-through data.
import type { FlyThroughKindModule } from '../kind'
import { canvasPlanes } from '../canvas/camera'
import { mountCanvas } from '../canvas/layer'
import { setCanvasArt } from '../canvas/paint'
import { readFlyThroughBlocks, runDeck, runSitePage } from './runtime'
import { linkedLayers } from '../layers/hook'
import { setCanvasRuntime } from './canvas-hook'
import { stackFlyThrough } from '../stack'
import { slidesOf } from '../slides'

const blocks = readFlyThroughBlocks()
const art: Record<string, string> = {}
for (const { data } of blocks) Object.assign(art, data.art)
setCanvasArt({ svg: (d) => art[d.element.id] ?? '' })

/**
 * The kind as the runtime plays it: the live layer and the planes. The export brings every
 * stop's still as a picture, so the runtime makes none and leaves the SVG stills out (10.5).
 */
const kind: FlyThroughKindModule = {
  mount: mountCanvas,
  planes: canvasPlanes,
  still: async () => '',
}

// the background layers ride the scroll timeline where there is one (12.6), when the page runs
// js/fly-through-layers.js before this runtime
if (blocks.some(({ data }) => slidesOf(data.flyThrough) === 'canvas'))
  setCanvasRuntime((world) => stackFlyThrough(world, kind))
for (const { data, root } of blocks) {
  if (data.flyThrough.kind !== 'canvas') continue
  if (data.host === 'deck') runDeck(kind, data)
  else runSitePage(kind, data, document, linkedLayers, root)
}
