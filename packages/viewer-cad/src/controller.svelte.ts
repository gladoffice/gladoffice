// SPDX-License-Identifier: Apache-2.0
/**
 * The CAD view's state (docs/spec/viewers.md, CAD drawing › View): zoom and pan as a scale
 * and an offset from drawing units (Y flipped) to the view's pixels, the ground, and which
 * layers are shown. The File row's buttons and the drawing share one.
 */
import type { Ground } from './colors'
import type { Drawing } from './parse'
import { paddedExtent } from './svg'

const MIN_SCALE_FACTOR = 1e-3
const MAX_SCALE_FACTOR = 1e5
/** a zoom button's step */
export const ZOOM_STEP = 1.25

export class CadController {
  /** pixels per drawing unit */
  scale = $state(1)
  /** where drawing (0, 0) lands, in the view's pixels (Y down) */
  x = $state(0)
  y = $state(0)
  width = $state(0)
  height = $state(0)
  ground: Ground = $state('dark')
  visible: boolean[] = $state([])

  constructor(readonly drawing: Drawing) {
    this.visible = drawing.layers.map((layer) => layer.visible)
  }

  /** the scale that fits the whole extent */
  private fitScale(): number {
    const [, , w, h] = paddedExtent(this.drawing)
    return Math.min(this.width / w, this.height / h) || 1
  }

  /** the view's size in pixels; the first one fits the drawing */
  resize(width: number, height: number): void {
    const first = !this.width || !this.height
    if (!first) {
      // keep the centre where it was
      this.x += (width - this.width) / 2
      this.y += (height - this.height) / 2
    }
    this.width = width
    this.height = height
    if (first && width && height) this.fit()
  }

  /** the whole extent, centred */
  fit(): void {
    const [x, y, w, h] = paddedExtent(this.drawing)
    const s = this.fitScale()
    this.scale = s
    // centre of the extent; drawing Y up is screen Y down
    this.x = this.width / 2 - (x + w / 2) * s
    this.y = this.height / 2 + (y + h / 2) * s
  }

  /** zoom by `factor` about the view's point (px, py), the centre when left out */
  zoomBy(factor: number, px = this.width / 2, py = this.height / 2): void {
    const fit = this.fitScale()
    const next = Math.min(
      fit * MAX_SCALE_FACTOR,
      Math.max(fit * MIN_SCALE_FACTOR, this.scale * factor),
    )
    const applied = next / this.scale
    this.x = px - (px - this.x) * applied
    this.y = py - (py - this.y) * applied
    this.scale = next
  }

  panBy(dx: number, dy: number): void {
    this.x += dx
    this.y += dy
  }

  /** the drawing point under the view's point (px, py), Y up */
  toDrawing(px: number, py: number): [number, number] {
    return [(px - this.x) / this.scale, -(py - this.y) / this.scale]
  }

  setLayer(index: number, shown: boolean): void {
    this.visible[index] = shown
  }

  toggleGround(): void {
    this.ground = this.ground === 'dark' ? 'light' : 'dark'
  }
}
