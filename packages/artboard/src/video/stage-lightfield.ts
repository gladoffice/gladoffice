// SPDX-License-Identifier: Apache-2.0
// The light fields on the preview stage (docs/spec/video.md, 14, Preview): the drawing
// (lightfield/draw.ts, imported only when a scene has one) paints a canvas over each light
// field's node at the element's clock for the stage's time, on every seek and while playing.
import type { drawField as DrawField } from '../lightfield/draw'
import { needsSamples } from '../lightfield/clip'
import type { FieldSamples } from '../lightfield/targets'
import type { LightField, Page } from '../types'
import { clockedOf, elementNode } from '../components/video/stage-model3d'

/** the longest side of a light field's canvas on the stage, pixels */
const MAX_SIDE = 2048

type Load = () => Promise<typeof DrawField>

const loadDraw: Load = async () => (await import('../lightfield/draw')).drawField

/** samples a field's targets (`lightfield/sample.ts`; tests pass a fake) */
type Sample = (field: LightField) => Promise<FieldSamples>

const loadSample: Sample = async (field) =>
  (await import('../lightfield/sample')).sampleField(field)

const scratch = (width: number, height: number) =>
  Object.assign(document.createElement('canvas'), { width, height })

interface StageLightFields {
  /** draws every light field of `page` under `root` at `local` ms into the scene */
  sync(root: HTMLElement, page: Page, local: number, scale: number): void
  /** resolves once the last sync is drawn (the drawing loaded, the targets sampled) */
  settled(): Promise<void>
  close(): void
}

/** The light fields of one stage scene; `load` imports the drawing (tests pass a fake). */
export function stageLightFields(
  load: Load = loadDraw,
  sample: Sample = loadSample,
): StageLightFields {
  const canvases = new Map<string, HTMLCanvasElement>()
  /** each field's sampled targets, by element: the field they were sampled for */
  const sampled = new Map<string, { field: LightField; samples?: FieldSamples }>()
  let draw: typeof DrawField | null = null
  let loading = false
  let closed = false
  /** the last sync, drawn again once the drawing has loaded */
  let last: Parameters<StageLightFields['sync']> | null = null
  /** the loading and sampling under way, which a frame render waits for */
  const pending: Promise<unknown>[] = []

  /** the element's own picture under the canvas: hidden while the canvas draws over it */
  const pictureOf = (canvas: HTMLCanvasElement | undefined) =>
    canvas?.parentElement?.querySelector<HTMLElement>(':scope > [data-lightfield]') ?? null

  const drop = (id: string) => {
    const canvas = canvases.get(id)
    const picture = pictureOf(canvas)
    if (picture) picture.style.visibility = ''
    canvas?.remove()
    canvases.delete(id)
    sampled.delete(id)
  }

  /** the field's samples, or null while they are being sampled (drawn again when they come) */
  const samplesOf = (id: string, field: LightField): FieldSamples | undefined | null => {
    if (!needsSamples(field)) return undefined
    const hit = sampled.get(id)
    if (hit?.field === field) return hit.samples ?? null
    const entry: { field: LightField; samples?: FieldSamples } = { field }
    sampled.set(id, entry)
    const sampling = sample(field)
      .catch(() => ({}))
      .then((s) => {
        entry.samples = s
        if (!closed && last && sampled.get(id) === entry) paint(...last)
      })
    pending.push(sampling)
    return null
  }

  const paint = (root: HTMLElement, page: Page, local: number, scale: number) => {
    const seen = new Set<string>()
    const ratio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
    for (const { el, clock } of clockedOf(page.elements, 'lightfield')) {
      const node = elementNode(root, el.id)
      if (!node) continue
      seen.add(el.id)
      const w = Math.max(1, el.width * scale * ratio)
      const h = Math.max(1, el.height * scale * ratio)
      const down = Math.min(1, MAX_SIDE / Math.max(w, h))
      const width = Math.round(w * down)
      const height = Math.round(h * down)
      let canvas = canvases.get(el.id)
      if (!canvas) {
        canvas = document.createElement('canvas')
        canvas.setAttribute('data-lightfield-clip', '')
        canvas.setAttribute('aria-hidden', 'true')
        Object.assign(canvas.style, {
          position: 'absolute',
          inset: '0',
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        })
        canvases.set(el.id, canvas)
      }
      if (canvas.parentElement !== node) node.appendChild(canvas)
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      const samples = samplesOf(el.id, el.field)
      if (samples === null) continue
      const ctx = canvas.getContext('2d')
      if (!ctx) continue
      draw!(ctx, el.field, Math.max(0, local - clock), width, height, scratch, samples)
      // a see-through field would show its still moment under every frame
      const picture = pictureOf(canvas)
      if (picture) picture.style.visibility = 'hidden'
    }
    for (const id of [...canvases.keys()]) if (!seen.has(id)) drop(id)
  }

  return {
    sync(root, page, local, scale) {
      if (closed) return
      last = [root, page, local, scale]
      if (draw) return paint(root, page, local, scale)
      if (loading || !clockedOf(page.elements, 'lightfield').length) return
      loading = true
      const loaded = load()
        .then((d) => {
          draw = d
          if (!closed && last) paint(...last)
        })
        // a drawing that cannot load leaves the element's picture
        .catch(() => undefined)
      pending.push(loaded)
    },
    async settled() {
      while (pending.length) await Promise.all(pending.splice(0))
    },
    close() {
      closed = true
      for (const id of [...canvases.keys()]) drop(id)
    },
  }
}
