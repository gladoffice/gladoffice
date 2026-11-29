// SPDX-License-Identifier: Apache-2.0
/**
 * A canvas's background layers (docs/spec/fly-through.md, 12.2): a layer at depth d
 * pans by d of the camera's pan, turns by d of its turn and scales by its zoom to the power d,
 * all measured from the first stop's camera, about the frame's centre. Depth 1 moves exactly
 * with the plane; the lean is the layers' box's, as the plane's. Part of the layers' code
 * (`fly-through/layers/part.ts`): the canvas gives its camera (`at`), so none of it is in the
 * canvas runtime of a fly-through without layers.
 */
import { bindLayers, fillLayerBoxes, layerBox } from '../layers/dom'
import type { CanvasFlyThrough } from '../../types-fly-through'
import { coverageOf, IDENTITY, placeLayers, type Mat, type PlacedLayer } from '../layers/place'
import type { Track } from '../track'
import type { Camera } from './camera'

/** the canvas's camera at t (`cameraAt` of ./camera for the fly-through and track) */
type CameraAt = (t: number) => Camera

const RAD = Math.PI / 180
const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180

/** the matrix of a layer of depth `d` under `cam`, `cam0` the first stop's */
export function canvasLayerMatrix(
  cam: Camera,
  cam0: Camera,
  d: number,
  frame: { width: number; height: number },
): Mat {
  const s = (cam.zoom / cam0.zoom) ** d
  const theta = d * turn(cam.rotation, cam0.rotation) * RAD
  const cos = Math.cos(theta) * s
  const sin = Math.sin(theta) * s
  // the pan from the first stop's centre, onto the screen
  const dx = cam0.x - cam.x
  const dy = cam0.y - cam.y
  const r = -cam.rotation * RAD
  const k = d * cam.unit * cam0.zoom * s
  const tx = (dx * Math.cos(r) - dy * Math.sin(r)) * k
  const ty = (dx * Math.sin(r) + dy * Math.cos(r)) * k
  const cx = frame.width / 2
  const cy = frame.height / 2
  return [cos, sin, -sin, cos, cx - (cos * cx - sin * cy) + tx, cy - (sin * cx + cos * cy) + ty]
}

/** the fly-through's layers laid out over what the track's cameras can show of each */
export function canvasLayers(
  flyThrough: CanvasFlyThrough,
  track: Track,
  at: CameraAt,
): PlacedLayer[] {
  if (!flyThrough.layers?.length) return []
  const frame = { width: track.width, height: track.height }
  const cam0 = at(0)
  const cams: Camera[] = []
  for (let t = 0; t <= Math.max(0, track.stops.length - 1) + 1e-9; t += 0.25) cams.push(at(t))
  return placeLayers(
    flyThrough.layers,
    flyThrough.assets,
    { ...frame, seed: flyThrough.seed },
    (d) =>
      coverageOf(
        cams.map((cam) => canvasLayerMatrix(cam, cam0, d, frame)),
        frame,
        flyThrough.depth ? 0.35 : 0.1,
      ),
  )
}

/** every layer's matrix at t (light: they stand) */
export function canvasLayerMatrices(
  track: Track,
  placed: readonly PlacedLayer[],
  t: number,
  at: CameraAt,
  light = false,
): Mat[] {
  if (light) return placed.map(() => IDENTITY)
  const frame = { width: track.width, height: track.height }
  const cam = at(t)
  const cam0 = at(0)
  return placed.map((p) => canvasLayerMatrix(cam, cam0, p.depth, frame))
}

/** the CSS lean of the layers' box at t (none when flat or in the light mode) */
function canvasLayerLean(cam: Camera): string {
  if (!cam.perspective || (!cam.tiltX && !cam.tiltY)) return ''
  const r = (v: number) => Math.round(v * 1e4) / 1e4
  return `perspective(${r(cam.perspective)}px) rotateX(${r(cam.tiltX)}deg) rotateY(${r(cam.tiltY)}deg)`
}

/** The live back and front boxes are part of the optional layers runtime (12.3). */
export function canvasLayerDom(
  doc: Document,
  flyThrough: CanvasFlyThrough,
  track: Track,
  at: CameraAt,
  light: boolean,
) {
  const placed = canvasLayers(flyThrough, track, at)
  if (!placed.length) return
  const groups = [placed.filter((p) => !p.front), placed.filter((p) => p.front)]
  const [back, front] = groups.map((group) => {
    if (!group.length) return null
    const svg = layerBox(doc)
    svg.setAttribute('preserveAspectRatio', 'none')
    svg.style.overflow = 'visible'
    return svg
  })
  const boxes = [back, front].filter((box): box is SVGSVGElement => !!box)
  fillLayerBoxes(
    boxes,
    groups.filter((group) => group.length),
    track,
  )
  const cam0 = at(0)
  const matrix = (layer: PlacedLayer, t: number) =>
    light ? IDENTITY : canvasLayerMatrix(at(t), cam0, layer.depth, track)
  const layers = boxes.map((box) => bindLayers(box, placed, matrix))
  return {
    back,
    front,
    draw(t: number, cam: Camera) {
      const lean = canvasLayerLean(cam)
      for (const box of boxes) box.style.transform = lean
      for (const layer of layers) layer.draw(t)
    },
  }
}
