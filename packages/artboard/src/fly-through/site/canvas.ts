// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-canvas.js` of an exported deck or website (docs/spec/fly-through.md, 10.5): the
// canvas kind driven by the fly-through runtime, its decorations' markup read from the fly-through data.
import type { FlyThroughKindModule, PlaneShot } from '../kind'
import { canvasPlanes } from '../canvas/camera'
import { mountCanvas } from '../canvas/layer'
import { setCanvasArt } from '../canvas/paint'
import { readFlyThroughBlocks, runDeck, runSite } from './runtime'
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

/** Move the section's picture with its board while the section reserves its normal scroll space. */
function sitePlanes(sections: HTMLElement[], win: Window) {
  const placed = sections.map(({ style }) => {
    const { transform, transformOrigin, opacity, visibility, zIndex } = style
    return { style, own: { transform, transformOrigin, opacity, visibility, zIndex } }
  })
  let boxes: { top: number; left: number; scale: number }[]
  const clear = () => {
    for (const { style, own } of placed) Object.assign(style, own)
  }
  return {
    clear,
    measure() {
      clear()
      boxes = sections.map((section) => {
        const { top, left, width } = section.getBoundingClientRect()
        return {
          top: top + win.scrollY,
          left,
          scale: section.offsetWidth ? width / section.offsetWidth || 1 : 1,
        }
      })
      return boxes.map(({ top }) => top)
    },
    draw(shots: PlaneShot[]) {
      const scroll = win.scrollY
      for (const [i, { style, own }] of placed.entries()) {
        const shot = shots.find(({ index }) => index === i)
        style.visibility = shot ? own.visibility : 'hidden'
        if (!shot) continue
        const { top, left, scale } = boxes[i]!
        const k = 1 / scale
        style.transformOrigin = `${(win.innerWidth / 2 - left) * k}px ${(win.innerHeight / 2) * k}px`
        style.transform = `translateY(${(scroll - top) * k}px) scale3d(${k},${k},${k}) ${shot.transform} scale3d(${scale},${scale},${scale})${own.transform && own.transform !== 'none' ? ` ${own.transform}` : ''}`
        style.opacity = String(Number(own.opacity || 1) * shot.opacity)
        style.zIndex = String(shot.z)
      }
    },
  }
}

// the background layers ride the scroll timeline where there is one (12.6), when the page runs
// js/fly-through-layers.js before this runtime
if (blocks.some(({ data }) => slidesOf(data.flyThrough) === 'canvas'))
  setCanvasRuntime({ stack: (world) => stackFlyThrough(world, kind), sitePlanes })
for (const { data, root } of blocks) {
  if (data.flyThrough.kind !== 'canvas') continue
  if (data.host === 'deck') runDeck(kind, data)
  else runSite(kind, data, document, linkedLayers, root)
}
