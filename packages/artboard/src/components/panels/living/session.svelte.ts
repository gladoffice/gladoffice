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
  type DepthHint,
  type MaskChannel,
  type Masks,
} from '@gladoffice/living-photo/brush'
import { presetLayers, type LivingPhoto } from '@gladoffice/living-photo'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { tick } from 'svelte'
import { imageEditor } from '../../../host/capabilities'
import { locale } from '../../../i18n'
import type { ImageElement } from '../../../types'
import { editor, findElement } from '../../../store/editorStore.svelte'
import { boxToPhoto } from './coords'
import { editLiving, livingPicture } from './edit'
import { photoPixels, runDetect, type PhotoPixels } from './pixels'

const anyIn = (masks: Masks, offset: number) => {
  for (let i = offset; i < masks.data.length; i += 4) if (masks.data[i]) return true
  return false
}

/** something painted: a mask's pixels or a near/far hint (any alpha but 255) */
const painted = (masks: Masks) =>
  [0, 1, 2].some((o) => anyIn(masks, o)) || masks.data.some((v, i) => i % 4 === 3 && v !== 255)

/** what the brush paints into */
export type BrushChannel = MaskChannel | DepthHint | 'erase'
type LivingTool = 'brush' | 'fill' | 'sun' | null

class LivingSession {
  /** the picture whose masks are loaded */
  id: string | null = null
  /** the masks data URL they were loaded from (or committed as) */
  #from: string | undefined = undefined
  #loading: Promise<Masks> | null = null
  /** the data URL each loaded masks stand for in the document */
  readonly #urls = new WeakMap<Masks, string | undefined>()
  /** Detect, Freeze subject or the image editor under way */
  #work: AbortController | null = null
  #pixels: { src: string; p: Promise<PhotoPixels> } | null = null
  masks: Masks | null = null
  /** bumps when the masks change in memory (the tint redraws) */
  version = $state(0)
  /** the box that changed last, in mask px (null: everything) */
  dirty: [number, number, number, number] | null = null
  hasWater = $state(false)
  tool = $state<LivingTool>(null)
  channel = $state<BrushChannel>('water')
  /** brush diameter in px of the photo's long side at 1024 */
  size = $state(48)
  softness = $state(0.5)
  showMasks = $state(true)
  preview = $state(false)
  busy = $state<'detect' | 'freeze' | 'select' | null>(null)
  /** the subject model's first download, 0–100; null when not downloading */
  download = $state<number | null>(null)

  /** the masks of the picture, loaded from its `living.masks` (again after an undo) */
  load(el: ImageElement): Promise<Masks> {
    const url = el.living?.masks
    if (this.id === el.id && this.#from === url && this.#loading) return this.#loading
    // another picture's masks say nothing of this one's size
    if (this.id !== el.id) this.#pixels = this.masks = null
    this.id = el.id
    this.#from = url
    const loading: Promise<Masks> = (async () => {
      const masks = url
        ? await unpackMasks(url)
        : await this.pixels(el).then((p) => emptyMasks(p.w, p.h))
      this.#urls.set(masks, url)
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

  /** the channel whose segment shows pressed: only while the brush or Fill is armed */
  get armed() {
    return (this.tool === 'brush' || this.tool === 'fill' ? this.channel : '') as BrushChannel
  }

  /** the tool down; near and far show only while armed, so the next action gets a mask again */
  putDown() {
    this.tool = null
    if (this.channel === 'near' || this.channel === 'far') this.channel = 'water'
  }

  /** the brush on a channel; the armed one again puts it down. Fill stays Fill where it can */
  pick(channel: BrushChannel) {
    if (this.tool === 'brush' && this.channel === channel) return this.putDown()
    this.channel = channel
    this.tool = this.tool === 'fill' && channel !== 'erase' ? 'fill' : 'brush'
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
   * Where an undo gave the picture other masks meanwhile, or took away the Living Photo it
   * began with (`had`), or the panel closed (`signal`), nothing is written.
   */
  async commit(
    id: string,
    masks = this.masks,
    more?: (living: LivingPhoto) => void,
    signal?: AbortSignal,
    had = false,
  ) {
    if (!masks) return
    const url = painted(masks) ? await packMasks(masks) : undefined
    if (signal?.aborted) {
      // the masks in memory hold what the document does not: the next use loads them again
      if (masks === this.masks) this.#loading = null
      return
    }
    const now = findElement(editor.doc.pages[editor.pageOf([id])]!, id)
    if (now?.type !== 'image' || now.living?.masks !== this.#urls.get(masks)) return
    if (had && !now.living) {
      // back to the document's masks, on the canvas too
      if (masks === this.masks) {
        this.#loading = null
        void this.load(now)
      }
      return
    }
    this.#urls.set(masks, url)
    if (masks === this.masks) {
      this.hasWater = anyIn(masks, 0)
      this.#from = url
    }
    editLiving(id, (living) => {
      if (url) living.masks = url
      else delete living.masks
      more?.(living)
    })
  }

  /** Fill: the region around (x, y) mask px into the brush's channel; shift adds */
  async fillAt(el: ImageElement, x: number, y: number, add: boolean) {
    const channel = this.channel
    if (channel === 'erase') return
    const had = !!el.living
    const masks = await this.load(el)
    const px = await this.pixels(el)
    await nextPaint()
    const { fillRegion } = await import('@gladoffice/living-photo/analyse')
    fill(masks, channel, fillRegion(px.data, px.w, px.h, x, y), add)
    this.dirty = null
    this.version++
    await this.commit(el.id, masks, undefined, undefined, had)
  }

  /**
   * Detect: horizon, sun, sky and water into the masks; `fresh` (a picture without `living`)
   * also applies Sea, without water when there is none to move. One undo step; nothing when
   * the panel closed meanwhile (Remove Living Photo closes it).
   */
  async detect(el: ImageElement, fresh: boolean) {
    if (this.busy) return
    this.busy = 'detect'
    const had = !!el.living
    const { signal } = (this.#work = new AbortController())
    try {
      await nextPaint()
      const masks = await this.load(el)
      const px = await this.pixels(el)
      const found = await runDetect(px)
      if (signal.aborted) return
      // a mask the detector was not confident of comes back empty: what is there stays
      if (px.w === masks.w && px.h === masks.h)
        for (const channel of ['water', 'sky'] as const)
          if (found.masks[channel].some((v) => v > 0))
            fill(masks, channel, found.masks[channel], false)
      this.dirty = null
      this.version++
      const water = anyIn(masks, 0)
      const apply = (living: LivingPhoto) => {
        if (found.horizon !== null) living.horizon = found.horizon
        if (found.sun) living.sun = found.sun
        if (fresh) {
          const layers = presetLayers('sea')
          living.layers =
            water || found.horizon !== null ? layers : layers.filter((l) => l.kind !== 'water')
        }
      }
      await this.commit(el.id, masks, apply, signal, had)
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      this.#work = null
      this.busy = null
    }
  }

  /**
   * Freeze subject: U²-Net's subject (`@gladoffice/cutout`, downloaded on first use with its
   * progress shown) kept where it touches water or sky, added to the freeze channel. Resolves
   * false when no part of the subject is near water or sky (nothing changes), and nothing when
   * the panel closed meanwhile.
   */
  async freezeSubject(el: ImageElement): Promise<boolean | undefined> {
    if (this.busy) return
    this.busy = 'freeze'
    const had = !!el.living
    const { signal } = (this.#work = new AbortController())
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
        signal,
      )
      if (signal.aborted) return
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
      await this.commit(el.id, masks, undefined, signal, had)
      return true
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      this.#work = null
      this.download = null
      this.busy = null
    }
  }

  /**
   * The image editor's selection as the chosen channel's mask (living-photo.md, 4.2). A picture
   * changed there is applied as Edit image applies it, a step of its own.
   */
  async selectInEditor(el: ImageElement) {
    const channel = this.channel
    if (this.busy || channel === 'erase') return
    this.busy = 'select'
    const had = !!el.living
    const { signal } = (this.#work = new AbortController())
    try {
      const masks = await this.load(el)
      const { openImageEditor } = await imageEditor()
      const options = { src: el.src, lang: () => locale.current, signal, selection: true }
      const got = await openImageEditor(options)
      if (!got || signal.aborted) return
      if (!got.same) {
        const src = await blobToDataUrl(got.blob)
        if (signal.aborted) return
        editor.updateElements([el.id], { src })
      }
      if (!got.selection) return
      const { resample } = await import('@gladoffice/cutout/mask')
      const region = resample(got.selection, got.width, got.height, 1, masks.w, masks.h)
      fill(masks, channel, region, false)
      this.dirty = null
      this.version++
      await this.commit(el.id, masks, undefined, signal, had)
    } finally {
      this.#work = null
      this.busy = null
    }
  }

  /** Place sun: a pointer then clicks the picture. A key or a screen reader (a click without a
   *  pointer has no detail) cannot point, so the sun goes to the middle of what the frame shows,
   *  and its handle gets the focus for the arrows */
  async placeSun(e: MouseEvent, id: string) {
    if (e.detail) return void (this.tool = this.tool === 'sun' ? null : 'sun')
    const el = livingPicture(id)
    if (!el) return
    this.putDown()
    editLiving(id, (living) => void (living.sun = boxToPhoto(el, el.width / 2, el.height / 2)))
    await tick()
    document.querySelector<HTMLElement>('[data-living-sun]')?.focus()
  }

  /** the panel closed: the tools go down, the preview and whatever is under way stop */
  close() {
    this.#work?.abort()
    this.putDown()
    this.preview = false
  }
}

export const session = new LivingSession()
