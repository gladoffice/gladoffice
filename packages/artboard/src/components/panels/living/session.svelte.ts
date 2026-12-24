// SPDX-License-Identifier: Apache-2.0
// The Living Photo panel's working state (docs/spec/living-photo.md, 4.2–4.4): the masks in
// memory as typed arrays while the panel is open (packed into the PNG data URL at the end of
// each stroke or fill, then one undoable change), the photo's pixels at the masks' size for
// Detect, Fill and Freeze subject, and the tools. Nothing here is saved or undoable; the
// document holds only `living`.
import {
  channelOf,
  emptyMasks,
  fill,
  packMasks,
  paint,
  unpackMasks,
  type MaskChannel,
  type Masks,
} from '@gladoffice/living-photo/brush'
import { presetLayers } from '@gladoffice/living-photo'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { ImageElement } from '../../../types'
import { editLiving } from './edit'
import { photoPixels, runDetect, type PhotoPixels } from './pixels'

const anyIn = (masks: Masks, offset: number) => {
  for (let i = offset; i < masks.data.length; i += 4) if (masks.data[i]) return true
  return false
}

type LivingTool = 'brush' | 'fill' | 'sun' | null

class LivingSession {
  /** the picture whose masks are loaded */
  id: string | null = null
  /** the masks data URL they were loaded from (or committed as) */
  #from: string | undefined = undefined
  #loading: Promise<Masks> | null = null
  #pixels: { src: string; p: Promise<PhotoPixels> } | null = null
  masks: Masks | null = null
  /** bumps when the masks change in memory (the tint redraws) */
  version = $state(0)
  /** the box that changed last, in mask px (null: everything) */
  dirty: [number, number, number, number] | null = null
  hasWater = $state(false)
  tool = $state<LivingTool>(null)
  channel = $state<MaskChannel | 'erase'>('water')
  /** brush diameter in px of the photo's long side at 1024 */
  size = $state(48)
  softness = $state(0.5)
  showMasks = $state(true)
  preview = $state(false)
  busy = $state<'detect' | 'freeze' | null>(null)
  /** the subject model's first download, 0–100; null when not downloading */
  download = $state<number | null>(null)

  /** the masks of the picture, loaded from its `living.masks` (again after an undo) */
  load(el: ImageElement): Promise<Masks> {
    const url = el.living?.masks
    if (this.id === el.id && this.#from === url && this.#loading) return this.#loading
    if (this.id !== el.id) this.#pixels = null
    this.id = el.id
    this.#from = url
    const loading: Promise<Masks> = (async () => {
      const masks = url
        ? await unpackMasks(url)
        : await this.pixels(el).then((p) => emptyMasks(p.w, p.h))
      if (this.#loading === loading!) {
        this.masks = masks
        this.dirty = null
        this.hasWater = anyIn(masks, 0)
        this.version++
      }
      return masks
    })()
    this.#loading = loading
    loading.catch(() => {
      if (this.#loading === loading) this.#loading = null
    })
    return loading
  }

  /** the photo at the masks' size (once per picture and photo) */
  pixels(el: ImageElement): Promise<PhotoPixels> {
    if (this.#pixels?.src !== el.src) {
      const size =
        this.masks && this.id === el.id ? { w: this.masks.w, h: this.masks.h } : undefined
      const p = photoPixels(el.src, size)
      this.#pixels = { src: el.src, p }
      p.catch(() => {
        if (this.#pixels?.p === p) this.#pixels = null
      })
    }
    return this.#pixels.p
  }

  /** brush radius in mask px */
  radius(masks: Masks) {
    return ((this.size / 2) * Math.max(masks.w, masks.h)) / 1024
  }

  /** one stroke segment at (x, y) mask px from the previous point */
  stroke(x: number, y: number, from?: [number, number]) {
    const masks = this.masks
    if (!masks) return
    const box = paint(masks, this.channel, x, y, this.radius(masks), this.softness, from)
    if (!box) return
    this.dirty = box
    this.version++
  }

  /**
   * The masks into the document: one undo step (empty masks are removed: the defaults apply).
   * A long action passes the masks it changed: another picture's can be loaded meanwhile.
   */
  async commit(id: string, masks = this.masks) {
    if (!masks) return
    const empty = ![0, 1, 2].some((o) => anyIn(masks, o))
    const url = empty ? undefined : await packMasks(masks)
    if (masks === this.masks) {
      this.hasWater = anyIn(masks, 0)
      this.#from = url
    }
    editLiving(id, (living) => {
      if (url) living.masks = url
      else delete living.masks
    })
  }

  /** Fill: the region around (x, y) mask px into the brush's channel; shift adds */
  async fillAt(el: ImageElement, x: number, y: number, add: boolean) {
    const channel = this.channel
    if (channel === 'erase') return
    const masks = await this.load(el)
    const px = await this.pixels(el)
    await nextPaint()
    const { fillRegion } = await import('@gladoffice/living-photo/analyse')
    fill(masks, channel, fillRegion(px.data, px.w, px.h, x, y), add)
    this.dirty = null
    this.version++
    await this.commit(el.id, masks)
  }

  /**
   * Detect: horizon, sun, sky and water into the masks; `fresh` (a picture without `living`)
   * also applies Sea, without water when there is none to move. One undo step.
   */
  async detect(el: ImageElement, fresh: boolean) {
    if (this.busy) return
    this.busy = 'detect'
    try {
      await nextPaint()
      const masks = await this.load(el)
      const px = await this.pixels(el)
      const found = await runDetect(px)
      // a mask the detector was not confident of comes back empty: what is there stays
      if (px.w === masks.w && px.h === masks.h)
        for (const channel of ['water', 'sky'] as const)
          if (found.masks[channel].some((v) => v > 0))
            fill(masks, channel, found.masks[channel], false)
      this.dirty = null
      this.version++
      const water = anyIn(masks, 0)
      const empty = ![0, 1, 2].some((o) => anyIn(masks, o))
      const url = empty ? undefined : await packMasks(masks)
      if (masks === this.masks) {
        this.hasWater = water
        this.#from = url
      }
      editLiving(el.id, (living) => {
        if (url) living.masks = url
        else delete living.masks
        if (found.horizon !== null) living.horizon = found.horizon
        if (found.sun) living.sun = found.sun
        if (fresh) {
          const layers = presetLayers('sea')
          living.layers =
            water || found.horizon !== null ? layers : layers.filter((l) => l.kind !== 'water')
        }
      })
    } finally {
      this.busy = null
    }
  }

  /**
   * Freeze subject: U²-Net's subject (`@gladoffice/cutout`, downloaded on first use with its
   * progress shown) kept where it touches water or sky, added to the freeze channel. Resolves
   * false when no part of the subject is near water or sky (nothing changes).
   */
  async freezeSubject(el: ImageElement): Promise<boolean | undefined> {
    if (this.busy) return
    this.busy = 'freeze'
    try {
      await nextPaint()
      const masks = await this.load(el)
      const px = await this.pixels(el)
      const [{ findSubject }, { freezeNear }] = await Promise.all([
        import('@gladoffice/cutout/subject'),
        import('@gladoffice/living-photo/analyse'),
      ])
      const subject = await findSubject(
        { width: px.w, height: px.h, data: px.data },
        (loaded, total) =>
          (this.download = loaded < total ? Math.floor((loaded / Math.max(total, 1)) * 100) : null),
      )
      this.download = null
      let water = channelOf(masks, 'water')
      let sky = channelOf(masks, 'sky')
      if (!anyIn(masks, 0) && !anyIn(masks, 1)) {
        // no masks yet: the defaults, sky above the horizon and water below
        const row = Math.round((el.living?.horizon ?? 0.5) * masks.h)
        water = new Uint8ClampedArray(masks.w * masks.h).fill(255, row * masks.w)
        sky = new Uint8ClampedArray(masks.w * masks.h).fill(255, 0, row * masks.w)
      }
      const near = freezeNear(subject, water, sky, masks.w, masks.h)
      // nothing next to water or sky: nothing changes, and the panel says so
      if (!near.some((v) => v > 0)) return false
      fill(masks, 'freeze', near, true)
      this.dirty = null
      this.version++
      await this.commit(el.id, masks)
      return true
    } finally {
      this.download = null
      this.busy = null
    }
  }

  /** the panel closed: the tools go down, the preview stops */
  close() {
    this.tool = null
    this.preview = false
  }
}

export const session = new LivingSession()
