// SPDX-License-Identifier: Apache-2.0
// A page split into layers for the video export (docs/spec/editors.md, Video and animated
// GIF export): the background and the still elements between animated ones, and each
// animated element, paragraph, part or clip on its own, in paint order. Each layer is
// rasterised once through the PNG export's path (the page as the exports render it,
// captured by modern-screenshot with the page-picture fonts), over the part of its own box
// the frames show, at the largest scale they show it (capture.ts), cropped to what it
// draws; a boil once per frame. A zoom deeper than the pixel caps allow is captured again for
// those frames, the part they show. A layer whose effect canvas 2D cannot
// draw from one picture (text segments, overlays, a computed style, a stroke drawn along
// its length, an outline morph, a text mark) is captured as the player shows it, frame by
// frame, while that effect plays: the page stays mounted for it until the export lets go.
// An animated SVG editor picture is a clip whose frames the page draws with the editor's
// sampler (docs/spec/svg-editor.md, Artwork in Design and Video); an APNG, GIF or animated
// WebP one whose frames the image editor reads (animated-picture.ts).
import type { FlyThroughShot } from '../../fly-through/shot'
import type { Options } from 'modern-screenshot'
import type { CanvasElement, CodeElement, ImageElement, MediaElement, Page } from '../../types'
import { codeFrames } from './code'
import { canvasSize } from '../../code/protocol'
import type { Timeline } from '../../animation/timeline'
import { artboardPlayer, type Player } from '../../animation/player'
import { livePieces } from '../../animation/pieces'
import { boilId } from '../../animation/parts'
import { decodeAtOnce, pictureFonts, mountRenderedPage } from '../rasterize'
import { decodeDataUrl } from '../html/assets'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { LayerPictures, Picture } from './draw'
import { IDENTITY, mul, pageOps, sampledAt, translate, type Mat, type PageMeta } from './scene'
import { sampleTimeline } from '../../animation/sample'
import { extentOf, planCapture, stretch, strokeReach, type Box, type Rect } from './capture'
import { allSteps, boxOf, splitLayers } from './split'
import { planTints, tintElement } from './tint'
import { glyphLayout, scaledGlyphs, type GlyphLayout } from './glyphs'
import { model3dClip, modelBytes, type Model3dClip } from './model3d'
import { livingClip, livingReader, type LivingClip } from './living'
import { lightFieldClip, needsSamples, type LightFieldClip } from '../../lightfield/clip'
import { cropGeometry, flippedCropGeometry } from '../../utils/crop'
import { artworkFontCss, artworkFrameWithFonts } from '../../media/artwork'
import { svgArtwork, type PictureFrames, type SvgArtworkModule } from '../../host/capabilities'
import { animatedPictures, pictureClock } from './animated-picture'

/** a page ready to draw: its layers' pictures and the clips it plays */
export interface CapturedPage {
  meta: PageMeta
  layers: LayerPictures[]
  /**
   * each playing clip's bytes, by element id; a 3D clip's GLB with its view (video.md, 12);
   * an SVG editor picture's file with its clock's length, ms (its frames come from the page);
   * a living picture's plan, size and look (its frames come from the Living Photo runtime,
   * living-photo.md, 5; `blob` is empty); a light field's field and output size (video.md,
   * 14; `blob` is empty)
   */
  clips: {
    id: string
    blob: Blob
    loop: boolean
    model3d?: Model3dClip
    artwork?: { duration: number }
    living?: LivingClip
    lightfield?: LightFieldClip
  }[]
  /** a fly-through deck's page (`backdrop`): its own fill and background picture, without elements */
  backdrop?: Picture | null
}

/**
 * What a layer's capture clones (modern-screenshot's `filter`): every node but the elements
 * that paint nothing in it, `shown` being the nodes it shows (its elements, paragraphs and
 * parts). An element is absolutely placed, so leaving a hidden one out moves nothing; the
 * groups holding a shown node stay. A capture then costs what its layer holds, not the page
 * (the whole page took about 1 s a capture on a page of 147 elements).
 */
export function captureFilter(shown: Iterable<Element>): (n: Node) => boolean {
  const kept = new Set<Node>()
  for (const s of shown)
    for (let n: Element | null = s; n && !kept.has(n); n = n.parentElement) kept.add(n)
  return (n) => !(n instanceof Element && n.hasAttribute('data-el-id')) || kept.has(n)
}

/**
 * The frame modern-screenshot reads default styles in (its context's `sandbox`), handed over
 * once its page has loaded. Made on first use, Firefox swaps in its `srcdoc` page a moment
 * later, and that page has no body until it is parsed, so a capture meeting a new tag then
 * fails (design-animation.md, Style sandbox loaded first). Removed with its context.
 */
export function loadedSandbox(doc: Document): Promise<HTMLIFrameElement> {
  const frame = doc.createElement('iframe')
  frame.width = frame.height = '0'
  frame.style.visibility = 'hidden'
  frame.style.position = 'fixed'
  const loaded = new Promise<HTMLIFrameElement>((done) =>
    frame.addEventListener('load', () => done(frame), { once: true }),
  )
  frame.srcdoc = trustedHtml('<!DOCTYPE html><meta charset="UTF-8"><title></title><body>')
  doc.body.appendChild(frame)
  return loaded
}

/** a page kept mounted while it plays: its layers, and a sampled layer at any moment */
export interface PageSession {
  page: CapturedPage
  /** layer `layer` as the player shows it `local` ms into the page */
  sample(layer: number, local: number): Promise<Picture | null>
  /**
   * SVG editor picture `id` at `ms` on its own clock, at its box's output size; or a living
   * picture's frame drawn on the page (where the worker has no WebGL)
   */
  artwork(id: string, ms: number): Promise<Picture | null>
  close(): void
}

/** an SVG editor picture as a clip: its entry, its frames' size and its frame at a moment */
interface ArtworkClip {
  clip: CapturedPage['clips'][number]
  /** output px */
  size: { width: number; height: number }
  draw(ms: number): Promise<Picture | null>
  close?(): void
}

/** a picture's markup from its SVG data URL */
function svgOf(src: string): string | null {
  try {
    const data = decodeDataUrl(src)
    return data ? new TextDecoder().decode(data.bytes) : null
  } catch {
    return null
  }
}

/**
 * The animated SVG editor pictures of a page's layers (`LayerMeta.artwork`) as clips, at
 * `scale` output px per page px. The editor's sampler (`svgArtwork()`, the SVG editor's
 * `@gladoffice/svg/artwork`) is loaded only when there is one; a picture it cannot open is
 * left out (it shows still). An APNG, GIF or animated WebP plays its `pictures` frames, a
 * running code element (`code`) the page's moment (code.ts).
 */
export async function openArtwork(
  page: Page,
  meta: PageMeta,
  scale: number,
  pictures: ReadonlyMap<string, PictureFrames> = new Map(),
  code: ReadonlyMap<string, CodeElement> = new Map(),
): Promise<ArtworkClip[]> {
  const out: ArtworkClip[] = []
  let sampler: SvgArtworkModule | null = null
  for (const layer of meta.layers) {
    if (!layer.artwork || !layer.media) continue
    const el = findElement(page.elements, layer.media)?.el
    // a code element's poster or stand-in box, its frames drawn by its code
    const script = layer.code && code.get(layer.media)
    if (script) {
      const frames = codeFrames(script, scale, layer.code!.alpha)
      const size = canvasSize(script.width, script.height, scale)
      out.push({
        clip: { id: script.id, blob: new Blob(), loop: false, artwork: { duration: Infinity } },
        size,
        draw: (ms) => frames.draw(ms / 1000),
        close: frames.close,
      })
      continue
    }
    if (el?.type !== 'image') continue
    const w = Math.max(1, el.width * scale)
    const h = Math.max(1, el.height * scale)
    const down = Math.min(1, 4096 / Math.max(w, h))
    const size = { width: Math.round(w * down), height: Math.round(h * down) }
    const frames = pictures.get(el.id)
    if (frames) {
      const clock = pictureClock(frames)
      const bitmaps = new Map<number, Promise<ImageBitmap>>()
      const bitmap = (i: number) => {
        let b = bitmaps.get(i)
        if (!b) {
          const { width, height, data } = frames.frames[i]!.pixels
          bitmaps.set(i, (b = createImageBitmap(new ImageData(data.slice(), width, height))))
        }
        return b
      }
      out.push({
        clip: {
          id: el.id,
          blob: new Blob(),
          loop: clock.loop,
          artwork: { duration: clock.duration },
        },
        size,
        draw: (ms) =>
          bitmap(clock.frameAt(ms))
            .then((image) => paintArtwork(image, el, size))
            .catch(() => null),
      })
      continue
    }
    const text = svgOf(el.src)
    if (text === null) continue
    sampler ??= await svgArtwork()
    const clock = sampler.artworkClock(text)
    if (!clock) continue
    // its text's fonts, which an image cannot see on the page, go into every frame
    const fonts = await artworkFontCss(text)
    // the canvas's <img> fits the drawing into the picture's box by its viewBox, where
    // drawImage would stretch it: a frame takes the box's own size. A file without a
    // viewBox is stretched by an <img> too
    const { imgW, imgH } = cropGeometry(el)
    const fitted = /<svg\b[^>]*\sviewBox=/.test(text)
    const frameAt = (ms: number) => {
      const frame = clock.frameAt(ms)
      if (!fitted) return frame
      return frame.replace(/ width="[^"]*" height="[^"]*"/, ` width="${imgW}" height="${imgH}"`)
    }
    out.push({
      clip: {
        id: el.id,
        blob: new Blob([text], { type: 'image/svg+xml' }),
        loop: clock.loop,
        artwork: { duration: clock.duration },
      },
      size,
      draw: (ms) => paintSvg(artworkFrameWithFonts(frameAt(ms), fonts), el, size).catch(() => null),
    })
  }
  return out
}

/** an SVG moment decoded through a Blob URL, as the SVG editor's own video export does */
async function paintSvg(svg: string, el: ImageElement, size: { width: number; height: number }) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return await paintArtwork(image, el, size)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * One moment of an artwork as its picture shows it in its box (its crop, flips, corners
 * and adjustments), drawn at `size` output px; a pixel-art picture without smoothing.
 */
async function paintArtwork(
  image: CanvasImageSource,
  el: ImageElement,
  size: { width: number; height: number },
): Promise<Picture | null> {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  if (el.pixelated) ctx.imageSmoothingEnabled = false
  ctx.scale(size.width / el.width, size.height / el.height)
  if (el.radius === 'circle' || el.radius > 0) {
    ctx.beginPath()
    if (el.radius === 'circle')
      ctx.ellipse(el.width / 2, el.height / 2, el.width / 2, el.height / 2, 0, 0, Math.PI * 2)
    else ctx.roundRect(0, 0, el.width, el.height, el.radius)
    ctx.clip()
  }
  const f = el.filters
  const filters = [
    f.brightness !== 100 && `brightness(${f.brightness}%)`,
    f.contrast !== 100 && `contrast(${f.contrast}%)`,
    f.saturate !== 100 && `saturate(${f.saturate}%)`,
    f.blur > 0 && `blur(${f.blur}px)`,
    f.grayscale > 0 && `grayscale(${f.grayscale}%)`,
    f.sepia > 0 && `sepia(${f.sepia}%)`,
    f.hueRotate !== 0 && `hue-rotate(${f.hueRotate}deg)`,
  ].filter(Boolean)
  if (filters.length) ctx.filter = filters.join(' ')
  // the picture in its box, flipped about its own centre (ImageBody)
  const { imgW, imgH, left, top } = flippedCropGeometry(el)
  ctx.translate(left + imgW / 2, top + imgH / 2)
  ctx.scale(el.flipH ? -1 : 1, el.flipV ? -1 : 1)
  ctx.drawImage(image, -imgW / 2, -imgH / 2, imgW, imgH)
  return {
    image: await createImageBitmap(canvas),
    rect: { x: 0, y: 0, w: el.width, h: el.height },
  }
}

/** what is drawn on a canvas, cropped: a picture and its place in page px */
async function crop(
  canvas: HTMLCanvasElement,
  scale: number,
  whole: boolean,
): Promise<Picture | null> {
  const { width, height } = canvas
  if (!width || !height) return null
  let x0 = 0
  let y0 = 0
  let x1 = width
  let y1 = height
  if (!whole) {
    const data = canvas
      .getContext('2d', { willReadFrequently: true })!
      .getImageData(0, 0, width, height).data
    x0 = width
    y0 = height
    x1 = 0
    y1 = 0
    for (let y = 0; y < height; y++) {
      const row = y * width * 4
      for (let x = 0; x < width; x++)
        if (data[row + x * 4 + 3]) {
          if (x < x0) x0 = x
          if (x >= x1) x1 = x + 1
          if (y < y0) y0 = y
          y1 = y + 1
        }
    }
    if (x1 <= x0 || y1 <= y0) return null
  }
  const image = await createImageBitmap(canvas, x0, y0, x1 - x0, y1 - y0)
  return {
    image,
    rect: {
      x: x0 / scale,
      y: y0 / scale,
      w: (x1 - x0) / scale,
      h: (y1 - y0) / scale,
    },
  }
}

/** a clip's bytes: a data URL decoded here (the page may not fetch data URLs), else fetched */
async function clipBlob(el: MediaElement): Promise<Blob | null> {
  try {
    const data = el.src.startsWith('data:') ? decodeDataUrl(el.src) : null
    if (data) return new Blob([data.bytes.slice()], { type: data.mime || el.mimeType })
    return await (await fetch(el.src)).blob()
  } catch {
    return null
  }
}

/**
 * A data URL as a blob URL (revoked by `urls`' owner): a worker may fetch blob URLs where the
 * page's content policy keeps it from fetching data URLs
 */
function blobUrl(src: string, urls: string[]): string {
  const data = src.startsWith('data:') ? decodeDataUrl(src) : null
  if (!data) return src
  const url = URL.createObjectURL(new Blob([data.bytes.slice()], { type: data.mime }))
  urls.push(url)
  return url
}

/** an element anywhere in the page, with its parent's matrix */
function findElement(
  els: CanvasElement[],
  id: string,
  parent: Mat = IDENTITY,
): { el: CanvasElement; parent: Mat } | null {
  for (const el of els) {
    if (el.id === id) return { el, parent }
    if (el.type === 'group') {
      const found = findElement(el.children, id, boxOf(el, parent))
      if (found) return found
    }
  }
  return null
}

/** a CSS transform origin as computed ("12px 30px") */
const computedOrigin = (node: Element): [number, number] | null => {
  const [x, y] = getComputedStyle(node).transformOrigin.split(' ').map(parseFloat)
  return Number.isFinite(x) && Number.isFinite(y) ? [x!, y!] : null
}

/**
 * Renders `page` and captures each of its layers at `scale` (output px per page px): the
 * layer's own pieces shown, everything else hidden (`visibility`), the page's background
 * only under the first layer; a boil once per frame.
 * The page stays mounted for `sample` until `close`.
 */
export async function openPage(
  page: Page,
  width: number,
  height: number,
  timeline: Timeline,
  opts: {
    scale: number
    number?: number
    fonts?: ReturnType<typeof pictureFonts>
    /** the planned click times (when sampled layers play) */
    clicks?: number[]
    /** a scene of a video document: its moving 3D models are clips (video.md, 12) */
    video?: boolean
    /** the code elements that run, by id (code.ts `codeToRun`) */
    code?: ReadonlyMap<string, CodeElement>
    /** false: text effects are captured as the player shows them too (tests compare) */
    glyphs?: boolean
    /** false: drawing strokes are captured as the player shows them too (tests compare) */
    strokes?: boolean
    /**
     * ms on the page's clock of every frame the export draws of it (plan.ts `pageFrames`):
     * what each layer's picture covers and its scale follow from them (capture.ts); absent,
     * each layer is captured where it rests on the page at the output size
     */
    times?: number[]
    /** the fly-through behind the page, a still (docs/spec/fly-through.md, 5) */
    flyThrough?: FlyThroughShot
    /**
     * a deck with a fly-through, drawn frame by frame (fly-through.ts): the page's fill captured on its
     * own (`CapturedPage.backdrop`), every layer without it
     */
    backdrop?: boolean
    /** element ids whose layers fade as the camera approaches this stop */
    reveal?: readonly string[]
  },
): Promise<PageSession> {
  const clicks = opts.clicks ?? []
  const pictures = await animatedPictures(page)
  const { meta, units, measured } = splitLayers(
    page,
    width,
    height,
    timeline,
    clicks,
    opts.video,
    opts.glyphs === false ? false : scaledGlyphs() || 'moves',
    opts.strokes !== false,
    opts.reveal,
    new Set(pictures.keys()),
    new Set(opts.code?.keys()),
  )
  const shot = await import('modern-screenshot')
  const { node: root, dispose } = await mountRenderedPage(
    page,
    width,
    height,
    opts.number,
    opts.flyThrough,
  )
  // the player's hidden state, for the sampled layers
  const hiddenCss = document.createElement('style')
  hiddenCss.textContent = '.artboard-anim-hidden{opacity:0!important}'
  root.parentElement!.appendChild(hiddenCss)
  /** the blob URLs of living pictures' photos and masks, and their readers on the page */
  const urls: string[] = []
  const livingReaders = new Map<string, ReturnType<typeof livingReader>>()
  let context: Awaited<ReturnType<typeof shot.createContext>> | null = null
  let fineContext: Awaited<ReturnType<typeof shot.createContext>> | null = null
  try {
    const elNodes = new Map<string, HTMLElement>()
    for (const n of root.querySelectorAll<HTMLElement>('[data-el-id]'))
      elNodes.set(n.getAttribute('data-el-id')!, n)
    const paraNodes = (id: string, index: number) =>
      [...(elNodes.get(id)?.querySelectorAll<HTMLElement>('[data-para-index]') ?? [])].filter(
        (p) => p.getAttribute('data-para-index') === String(index),
      )
    const partNodes = (id: string, part: string) =>
      [...(elNodes.get(id)?.querySelectorAll<HTMLElement>('[data-motion-part]') ?? [])].filter(
        (p) => p.getAttribute('data-motion-part') === part,
      )
    const nodesOf = (m: { id: string; index?: number; part?: string }) =>
      m.part !== undefined ? partNodes(m.id, m.part) : paraNodes(m.id, m.index!)

    // a pixel asset's frame groups are captured at full opacity: the compositor draws each
    // at its rest opacity or its steps' own (scene.ts, TargetGeom.rest)
    for (const [id, g] of Object.entries(meta.targets)) {
      const n = elNodes.get(id)
      if (n && g.rest !== undefined) n.style.opacity = '1'
    }
    // colours (a glow, pieces) as the page computes them
    for (const [id, g] of Object.entries(meta.targets)) {
      const n = elNodes.get(id)
      if (n) g.color = getComputedStyle(n).color
    }
    // paragraphs' and parts' boxes in their element, measured with every turn taken off
    const turned: [HTMLElement, string][] = []
    for (const n of elNodes.values()) {
      turned.push([n, n.style.transform])
      n.style.transform = 'none'
    }
    for (const [key, m] of measured) {
      const host = elNodes.get(m.id)
      const node = nodesOf(m)[0]
      if (!host || !node) continue
      const a = host.getBoundingClientRect()
      const b = node.getBoundingClientRect()
      const x = b.left - a.left
      const y = b.top - a.top
      const found = findElement(page.elements, m.id)
      const box = meta.targets[m.id]?.box ?? (found ? boxOf(found.el, found.parent) : IDENTITY)
      // an SVG part turns about its own box only when it says so (transform-box)
      const svg = node instanceof SVGElement
      const origin =
        !svg || getComputedStyle(node).transformBox === 'fill-box' ? computedOrigin(node) : null
      meta.targets[key] = {
        parent: box,
        cx: x + (origin ? origin[0] : b.width / 2),
        cy: y + (origin ? origin[1] : b.height / 2),
        x,
        y,
        w: b.width,
        h: b.height,
        box: mul(box, translate(x, y)),
        color: getComputedStyle(node).color,
      }
    }
    for (const [n, was] of turned) n.style.transform = was

    // which layer each node paints in
    const layerOfEl = new Map<HTMLElement, number>()
    const layerOfSub = new Map<HTMLElement, number>()
    /** a picture's frame whose picture is a layer of its own: open while that layer is
     *  captured, so the whole picture is in it (the compositor clips it to the frame) */
    const frames = new Map<HTMLElement, { layer: number; overflow: string; clip: string }>()
    units.forEach((group, i) => {
      for (const u of group) {
        const node = elNodes.get(u.el.id)
        if (!node) continue
        if (typeof u.part === 'number')
          for (const p of paraNodes(u.el.id, u.part)) layerOfSub.set(p, i)
        else if (u.piece) {
          for (const p of partNodes(u.el.id, u.piece)) layerOfSub.set(p, i)
          const frame =
            u.piece === 'picture' ? node.querySelector<HTMLElement>('[data-image-clip]') : null
          if (frame)
            frames.set(frame, {
              layer: i,
              overflow: frame.style.overflow,
              clip: frame.style.clipPath,
            })
        } else layerOfEl.set(node, i)
      }
    })
    const groups = new Set(
      [...elNodes.entries()]
        .filter(([id]) => findElement(page.elements, id)?.el.type === 'group')
        .map(([, n]) => n),
    )
    // the elements whose own clip and blend the compositor draws (masks-blend.md 10.5):
    // captured without them, the player's pictures with the clip
    const composited = [...elNodes.entries()].flatMap(([id, n]) => {
      const el = findElement(page.elements, id)?.el
      return el?.clipShape || el?.blend ? [{ n, clip: n.style.clipPath }] : []
    })
    const bare = (clipped: boolean) => {
      for (const c of composited) {
        c.n.style.clipPath = clipped ? c.clip : 'none'
        c.n.style.mixBlendMode = 'normal'
      }
    }
    const bgNodes = [...root.children].filter(
      (n): n is HTMLElement => n instanceof HTMLElement && !n.hasAttribute('data-el-id'),
    )
    const background = root.style.background
    /** the layer the page's background is captured with (-1: its own picture) */
    const bgLayer = opts.backdrop ? -1 : 0
    /** what the captures clone: the layer `show` last showed (captureFilter) */
    let cloneOnly: (n: Node) => boolean = () => true
    const show = (layer: number) => {
      const shown: Element[] = []
      for (const [n, i] of layerOfEl) if (i === layer && !groups.has(n)) shown.push(n)
      for (const [p, i] of layerOfSub) if (i === layer) shown.push(p)
      cloneOnly = captureFilter(shown)
      for (const node of elNodes.values())
        // a group paints nothing of its own; its children say what shows
        node.style.visibility =
          !groups.has(node) && layerOfEl.get(node) === layer ? 'visible' : 'hidden'
      for (const [p, i] of layerOfSub) p.style.visibility = i === layer ? 'visible' : 'hidden'
      for (const [n, f] of frames) {
        n.style.overflow = f.layer === layer ? 'visible' : f.overflow
        n.style.clipPath = f.layer === layer ? 'none' : f.clip
      }
      bare(false)
      root.style.background = layer === bgLayer ? background : 'transparent'
      for (const n of bgNodes)
        if (n.isConnected) n.style.visibility = layer === bgLayer ? 'visible' : 'hidden'
    }

    // what each layer's picture covers and at what scale (capture.ts): the frames' draw
    // ops, and each layer's rendered boxes at rest
    const rootBox = root.getBoundingClientRect()
    const px = width / (rootBox.width || width)
    const boxes: Box[][] = units.map(() => [])
    // a node's box leaves its stroke out
    const reachOf = (n: Element) => {
      const m = n instanceof SVGGeometryElement ? n.getScreenCTM() : null
      return m ? strokeReach(getComputedStyle(n), stretch([m.a, m.b, m.c, m.d, 0, 0]) * px) : 0
    }
    const measure = (i: number, node: Element) => {
      for (const n of [node, ...node.querySelectorAll('*')]) {
        const r = n.getBoundingClientRect()
        boxes[i]!.push({
          x: (r.left - rootBox.left) * px,
          y: (r.top - rootBox.top) * px,
          w: r.width * px,
          h: r.height * px,
          reach: reachOf(n),
        })
      }
    }
    for (const [n, i] of layerOfEl) if (!groups.has(n)) measure(i, n)
    for (const [n, i] of layerOfSub) measure(i, n)
    const frameOps = (opts.times ?? []).map((local) => ({
      local,
      ops: pageOps(meta, sampleTimeline(timeline, local, { clicks }), new Map(), local),
    }))
    // a colour step's layer: a picture a colour, or the player's past MAX_TINTS (tint.ts)
    planTints(meta.layers, frameOps)
    const copies = meta.layers.map((lm) => 1 + (lm.boil?.length ?? 0) + (lm.tints?.length ?? 0))
    const plan = planCapture(meta, frameOps, boxes.map(extentOf), opts.scale, copies)
    plan.deep.forEach((windows, i) => {
      if (windows.length) meta.layers[i]!.deep = windows
    })

    const options: Options & { autoDestruct: boolean } = {
      scale: opts.scale,
      font: await (opts.fonts ?? pictureFonts())(root),
      autoDestruct: false,
      filter: (n) => cloneOnly(n),
      onCloneNode: decodeAtOnce,
    }
    context = await shot.createContext(root, options)
    context.sandbox = await loadedSandbox(root.ownerDocument)
    const pageRect: Rect = { x: 0, y: 0, w: width, h: height }
    /**
     * the shown nodes over `region` (page px) at `scale` output px per page px, cropped:
     * the page's own box when the region is the page, else the page moved under it with
     * nothing clipped at its edge
     */
    const capture = async (
      whole = false,
      region = pageRect,
      scale = opts.scale,
      c: NonNullable<typeof context> = context!,
    ) => {
      if (!region.w || !region.h) return null
      const atPage = region.x === 0 && region.y === 0 && region.w === width && region.h === height
      c.scale = scale
      // whole px: the canvas is the region's size at the scale, rounded up
      c.width = atPage ? width : (Math.ceil(region.w * scale) + 0.01) / scale
      c.height = atPage ? height : (Math.ceil(region.h * scale) + 0.01) / scale
      c.style = atPage
        ? null
        : {
            width: `${width}px`,
            height: `${height}px`,
            overflow: 'visible',
            transform: `translate(${-region.x}px, ${-region.y}px)`,
          }
      const p = await crop(await shot.domToCanvas(c), scale, whole)
      if (p && !atPage) {
        p.rect.x += region.x
        p.rect.y += region.y
      }
      return p
    }
    // text cut into pieces is captured at twice the size: a piece scaled or moved by a
    // fraction of a pixel then looks as the player's text, drawn at that size and place;
    // over the part of the page its frames show (capture.ts), off the page too
    const fine = async (layer: number) => {
      if (!fineContext) {
        fineContext = await shot.createContext(root, { ...options, scale: opts.scale * 2 })
        fineContext.sandbox = await loadedSandbox(root.ownerDocument)
      }
      return capture(false, plan.layers[layer]!.rect, opts.scale * 2, fineContext)
    }

    /**
     * the shown layer `i` at rest, or through its boil's filter frame `boil`, or in the colour
     * `tint`, painted by the player (tint.ts)
     */
    const captureAs = async (
      i: number,
      rect: Rect,
      scale: number,
      boil?: number,
      tint?: string,
    ) => {
      const last = meta.layers[i]!.chain.at(-1)
      const node = last ? elNodes.get(last) : undefined
      const undo =
        last && tint !== undefined
          ? tintElement(artboardPlayer, root, timeline, last, tint)
          : undefined
      const was = node?.style.filter ?? ''
      if (last && node && boil !== undefined) node.style.filter = `url(#${boilId(last, boil)})`
      const p = await capture(i === 0, rect, scale)
      if (node && boil !== undefined) node.style.filter = was
      undo?.()
      return p
    }
    const layers: LayerPictures[] = []
    for (let i = 0; i < units.length; i++) {
      show(i)
      const { rect, scale } = plan.layers[i]!
      const pictures: LayerPictures = { picture: await captureAs(i, rect, scale) }
      const lm = meta.layers[i]!
      if (lm.boil?.length) pictures.boil = new Map()
      for (const k of lm.boil ?? []) {
        const p = await captureAs(i, rect, scale, k)
        if (p) pictures.boil!.set(k, p)
      }
      if (lm.tints?.length) pictures.tints = new Map()
      for (const k of lm.tints ?? []) {
        const p = await captureAs(i, rect, scale, undefined, k)
        if (p) pictures.tints!.set(k, p)
      }
      layers.push(pictures)
    }
    for (const [i, l] of layers.entries())
      if (l.picture) meta.layers[i]!.rect = l.picture.rect
      else if (!l.boil?.size && !l.tints?.size) meta.layers[i]!.blank = true
    let backdrop: Picture | null | undefined
    if (opts.backdrop) {
      show(-1)
      backdrop = await capture(true)
    }

    const artworks = await openArtwork(page, meta, opts.scale, pictures, opts.code)
    const clipList: CapturedPage['clips'] = artworks.map((a) => a.clip)
    const steps = allSteps(timeline)
    for (const layer of meta.layers) {
      if (!layer.media || layer.artwork) continue
      const el = findElement(page.elements, layer.media)?.el
      // a living picture: the runtime's plan from its clock step, its photo and masks as blob
      // URLs the worker can fetch (living-photo.md, 5)
      const lp = layer.living ? steps.find((s) => s.id === layer.media && s.lp)?.lp : undefined
      if (el?.type === 'image' && lp) {
        const plan = {
          ...lp,
          src: blobUrl(lp.src, urls),
          ...(lp.m ? { m: blobUrl(lp.m, urls) } : {}),
        }
        clipList.push({
          id: el.id,
          blob: new Blob(),
          loop: true,
          living: livingClip(el, plan, opts.scale),
        })
        continue
      }
      if (el?.type === 'model3d') {
        const bytes = modelBytes(el)
        if (bytes)
          clipList.push({
            id: el.id,
            blob: new Blob([bytes.slice()], { type: 'model/gltf-binary' }),
            loop: false,
            model3d: model3dClip(el, opts.scale),
          })
        continue
      }
      if (el?.type === 'lightfield') {
        const lightfield = lightFieldClip(el, opts.scale)
        // targets are sampled here, where the fonts are; the points cross to the worker
        if (needsSamples(lightfield.field))
          lightfield.samples = await (
            await import('../../lightfield/sample')
          ).sampleField(lightfield.field)
        clipList.push({ id: el.id, blob: new Blob(), loop: false, lightfield })
        continue
      }
      if (el?.type !== 'media') continue
      const blob = await clipBlob(el)
      if (blob) clipList.push({ id: el.id, blob, loop: !!el.loop })
    }

    // the sampled layers: the player at the moment, the planned clicks played on its clock
    let player: Player | null = null
    let played = { clicks: 0, at: -1 }
    const seek = (local: number) => {
      if (!player || local < played.at) {
        player?.cancel()
        player = artboardPlayer(root, timeline, livePieces)
        player.reset()
        // the automatic sequence, the camera and the loops start with the page
        void player.playAuto()
        player.seek(0)
        played = { clicks: 0, at: 0 }
      }
      while (
        played.clicks < timeline.clicks.length &&
        (clicks[played.clicks] ?? Infinity) <= local
      ) {
        player.seek(clicks[played.clicks]!)
        player.next()
        played.clicks++
      }
      player.seek(local)
      played.at = local
      // the page's own shake is the compositor's
      for (const a of root.getAnimations()) a.cancel()
    }
    // text laid out from its glyphs (LayerMeta.glyphs), prepared when first drawn
    const layouts = new Map<string, Promise<GlyphLayout | null>>()
    const glyphs = async (layer: number, local: number) => {
      // the last of two that overlap, as the player and the sampler show it
      const w = meta.layers[layer]!.glyphs?.filter((w) => local >= w.from && local < w.to).at(-1)
      const step = w ? steps[w.step] : undefined
      const node = step ? elNodes.get(step.id) : undefined
      if (!w || !step || !node) return undefined
      // the page as it is at rest: the player's pieces off it
      player?.cancel()
      player = null
      const key = `${layer}:${w.step}`
      let layout = layouts.get(key)
      if (!layout)
        layouts.set(
          key,
          (layout = glyphLayout(
            {
              root,
              width,
              scale: opts.scale,
              show: () => show(layer),
              capture: () => fine(layer),
            },
            node,
            step,
          )),
        )
      const draw = await layout
      if (draw) return draw(local - w.from)
      // text that cannot be cut into pieces shows at rest, its element's moves drawn as usual
      show(layer)
      return capture(false, plan.layers[layer]!.rect, plan.layers[layer]!.scale)
    }
    return {
      page: { meta, layers, clips: clipList, ...(opts.backdrop ? { backdrop } : {}) },
      async sample(layer, local) {
        const laid = await glyphs(layer, local)
        if (laid !== undefined) return laid
        const { sampled, deep } = meta.layers[layer]!
        const at = sampledAt(sampled, local) === undefined && deep?.find((w) => w.from === local)
        if (at) {
          // the page as it is at rest: the frame's op moves the picture, not the player, whose
          // clock rounds a change that falls on the frame to its other side
          player?.cancel()
          player = null
          show(layer)
          return captureAs(layer, at.rect, at.scale, at.boil, at.tint)
        }
        seek(local)
        show(layer)
        bare(true)
        // the player's generated pieces are drawn by the compositor
        for (const n of root.querySelectorAll<HTMLElement>('i[aria-hidden="true"]'))
          n.style.visibility = 'hidden'
        return capture()
      },
      async artwork(id, ms) {
        const living = clipList.find((c) => c.id === id)?.living
        if (living) {
          // where the worker has no WebGL: the frame drawn here, a copy handed over
          let reader = livingReaders.get(id)
          if (!reader) livingReaders.set(id, (reader = livingReader(living)))
          const frame = await (await reader)?.frame(ms / 1000)
          if (!frame) return null
          return {
            image: await createImageBitmap(frame),
            rect: { x: 0, y: 0, w: living.look.w, h: living.look.h },
          }
        }
        return (await artworks.find((a) => a.clip.id === id)?.draw(ms)) ?? null
      },
      close() {
        player?.cancel()
        for (const a of artworks) a.close?.()
        for (const r of livingReaders.values()) void r.then((x) => x?.close())
        for (const url of urls) URL.revokeObjectURL(url)
        if (context) shot.destroyContext(context)
        if (fineContext) shot.destroyContext(fineContext)
        hiddenCss.remove()
        dispose()
      },
    }
  } catch (err) {
    for (const url of urls) URL.revokeObjectURL(url)
    if (context) shot.destroyContext(context)
    if (fineContext) shot.destroyContext(fineContext)
    hiddenCss.remove()
    dispose()
    throw err
  }
}
