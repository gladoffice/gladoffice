// SPDX-License-Identifier: Apache-2.0
// The Animate panel picker's previews (docs/spec/editors.md, Animate panel): a small sample
// page per catalogue row and its timeline, built and played by the motion engine itself.
import type { CatalogueRow, PreviewSample } from '../../../animation/catalogue'
import { EFFECTS } from '../../../animation/effects/index'
import { buildTimeline, type Timeline } from '../../../animation/timeline'
import type { CanvasElement, ElementAnimation, Page, PageCamera } from '../../../types'
import { createImage, createShape, createText } from '../../../utils/factory'

/** the sample page's size (px); the preview shows it scaled down */
export const SAMPLE = { width: 320, height: 180 }

export const SAMPLE_ID = 'motion-sample'

/** the longest a preview plays an effect (a 14 s Ken Burns plays in 2.4 s) */
const PREVIEW_MS = 2400

/** what the sample draws in: the preview's own text colour (a theme token) */
const INK = 'currentColor'

function sampleElement(kind: PreviewSample): CanvasElement {
  const id = SAMPLE_ID
  const text = (value: string, fontSize: number, height: number) =>
    createText({
      id,
      text: value,
      x: 40,
      y: (SAMPLE.height - height) / 2,
      width: 240,
      height,
      fontSize,
      fontWeight: 700,
      align: 'center',
      color: INK,
      autoHeight: false,
    })
  switch (kind) {
    case 'text':
      return text('Motion', 48, 64)
    case 'number':
      return text('1,250', 56, 72)
    case 'lines':
      return text('Hello\nthere', 36, 96)
    case 'stroke':
      return createShape({
        id,
        shapeId: 'star-5',
        x: 110,
        y: 40,
        width: 100,
        height: 100,
        fill: INK,
        stroke: INK,
        strokeWidth: 4,
      })
    case 'bar':
      return createShape({ id, shapeId: 'pill', x: 50, y: 78, width: 220, height: 24, fill: INK })
    case 'chart':
      return {
        id,
        type: 'chart',
        x: 70,
        y: 30,
        width: 180,
        height: 120,
        rotation: 0,
        opacity: 1,
        chart: {
          type: 'column',
          categories: ['A', 'B', 'C', 'D'],
          series: [{ name: 'S', values: [3, 5, 4, 7] }],
          legend: 'none',
        },
      } as CanvasElement
    default:
      return createShape({
        id,
        shapeId: 'rounded-rect',
        x: 100,
        y: 40,
        width: 120,
        height: 100,
        fill: INK,
      })
  }
}

const page = (elements: CanvasElement[], camera?: PageCamera): Page => ({
  id: 'motion-preview',
  background: 'transparent',
  elements,
  ...(camera ? { camera } : {}),
})

/** the trigger a preview plays an effect with: loops loop, the rest play once */
function previewTrigger(row: CatalogueRow): ElementAnimation['trigger'] {
  const kind = EFFECTS[row.id]?.kind
  return kind === 'loop' ? 'loop' : 'auto'
}

/** a small SVG picture as a data URL */
const picture = (body: string, w: number, h: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)}`

/** the sample page of an element effect, with the effect on its sample element */
export function effectSample(
  row: CatalogueRow,
  params?: ElementAnimation['params'],
  path = 'M0 0 L120 0',
): Page {
  const el = sampleElement(row.preview ?? 'shape')
  const duration = Math.min(EFFECTS[row.id]?.duration ?? 600, PREVIEW_MS)
  el.animation = {
    effect: row.id as ElementAnimation['effect'],
    duration,
    delay: 0,
    trigger: previewTrigger(row),
    order: 0,
    ...(row.id === 'path' ? { path } : {}),
    ...(params && Object.keys(params).length ? { params } : {}),
  }
  if (row.id === 'path') el.x = 40
  return page([el])
}

/**
 * The sample page of a camera move: a far ground, the page plane and a near cut-out, so
 * the layers part. The move is four times its default so a 160 px preview shows it.
 */
export function cameraSample(row: CatalogueRow): Page {
  // pictures, as depth parallax moves only pictures: plain grey ones, readable in both themes
  const ground = createImage({
    id: 'ground',
    src: picture('<rect width="32" height="18" fill="#808080" opacity=".35"/>', 32, 18),
    x: 0,
    y: 0,
    width: SAMPLE.width,
    height: SAMPLE.height,
    depth: -1,
  })
  const plane = createShape({
    id: 'plane',
    x: 70,
    y: 50,
    width: 110,
    height: 80,
    fill: INK,
    opacity: 0.5,
  })
  const near = createImage({
    id: 'near',
    src: picture('<circle cx="8" cy="8" r="8" fill="#808080"/>', 16, 16),
    x: 170,
    y: 70,
    width: 70,
    height: 70,
    depth: 0.4,
  })
  const amount = Number(EFFECTS[row.id]?.params?.amount ?? 0.01) * 4
  return page([ground, plane, near], {
    move: row.id as PageCamera['move'],
    amount,
    duration: PREVIEW_MS,
  })
}

/** a sample page's timeline, as the show and the canvas preview build it */
export const sampleTimeline = (p: Page): Timeline =>
  buildTimeline(p, { ...SAMPLE, seed: 'motion-preview' })
