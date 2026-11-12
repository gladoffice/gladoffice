// SPDX-License-Identifier: Apache-2.0
// A page split into layers for the video export (docs/spec/editors.md, Video and animated
// GIF export): the background and the still elements between animated ones, and each
// animated element, paragraph, part or clip on its own, in paint order. Each layer is
// rasterised once through the PNG export's path (the page as the exports render it,
// captured by modern-screenshot with the page-picture fonts), cropped to what it draws; a
// count up once per number, a boil once per frame. A layer whose effect canvas 2D cannot
// draw from one picture (text segments, overlays, a computed style, a stroke drawn along
// its length, an outline morph, a text mark) is captured as the player shows it, frame by
// frame, while that effect plays: the page stays mounted for it until the export lets go.
import type { Options } from 'modern-screenshot'
import type { CanvasElement, MediaElement, Page } from '../../types'
import type { Step, Timeline } from '../../animation/timeline'
import { artboardPlayer, type Player } from '../../animation/player'
import { livePieces } from '../../animation/pieces'
import { boilId } from '../../animation/parts'
import { pictureFonts, mountRenderedPage } from '../rasterize'
import { decodeDataUrl } from '../html/assets'
import type { LayerPictures, Picture } from './draw'
import { IDENTITY, mul, translate, type Mat, type PageMeta } from './scene'
import { boxOf, splitLayers } from './split'
import { model3dClip, type Model3dClip } from './model3d'
import { glbBytes } from '../../model3d/glb'

/** a page ready to draw: its layers' pictures and the clips it plays */
export interface CapturedPage {
  meta: PageMeta
  layers: LayerPictures[]
  /** each playing clip's bytes, by element id; a 3D clip's GLB with its view (video.md, 12) */
  clips: { id: string; blob: Blob; loop: boolean; model3d?: Model3dClip }[]
}

/** a page kept mounted while it plays: its layers, and a sampled layer at any moment */
export interface PageSession {
  page: CapturedPage
  /** layer `layer` as the player shows it `local` ms into the page */
  sample(layer: number, local: number): Promise<Picture | null>
  close(): void
}

/** the count ups of a layer's targets: their element, number and frames */
function countsOf(timeline: Timeline): Map<string, NonNullable<Step['count']>> {
  const out = new Map<string, NonNullable<Step['count']>>()
  for (const s of [...timeline.auto, ...timeline.clicks.flat()])
    if (s.count && s.count.frames.length && s.paragraph == null) out.set(s.id, s.count)
  return out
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
    rect: { x: x0 / scale, y: y0 / scale, w: (x1 - x0) / scale, h: (y1 - y0) / scale },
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

/** the text node holding a count up's number (as the player finds it) */
function findText(root: HTMLElement, number: string): Text | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode())
    if ((n as Text).data.includes(number)) return n as Text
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
 * only under the first layer; a count up once per number it shows, a boil once per frame.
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
  },
): Promise<PageSession> {
  const clicks = opts.clicks ?? []
  const { meta, units, measured } = splitLayers(page, width, height, timeline, clicks, opts.video)
  const counts = countsOf(timeline)
  const shot = await import('modern-screenshot')
  const { node: root, dispose } = await mountRenderedPage(page, width, height, opts.number)
  // the player's hidden state, for the sampled layers
  const hiddenCss = document.createElement('style')
  hiddenCss.textContent = '.artboard-anim-hidden{opacity:0!important}'
  root.parentElement!.appendChild(hiddenCss)
  let context: Awaited<ReturnType<typeof shot.createContext>> | null = null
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
    units.forEach((group, i) => {
      for (const u of group) {
        const node = elNodes.get(u.el.id)
        if (!node) continue
        if (typeof u.part === 'number')
          for (const p of paraNodes(u.el.id, u.part)) layerOfSub.set(p, i)
        else if (u.piece) for (const p of partNodes(u.el.id, u.piece)) layerOfSub.set(p, i)
        else layerOfEl.set(node, i)
      }
    })
    const groups = new Set(
      [...elNodes.entries()]
        .filter(([id]) => findElement(page.elements, id)?.el.type === 'group')
        .map(([, n]) => n),
    )
    const bgNodes = [...root.children].filter(
      (n): n is HTMLElement => n instanceof HTMLElement && !n.hasAttribute('data-el-id'),
    )
    const background = root.style.background
    const show = (layer: number) => {
      for (const node of elNodes.values())
        // a group paints nothing of its own; its children say what shows
        node.style.visibility =
          !groups.has(node) && layerOfEl.get(node) === layer ? 'visible' : 'hidden'
      for (const [p, i] of layerOfSub) p.style.visibility = i === layer ? 'visible' : 'hidden'
      root.style.background = layer === 0 ? background : 'transparent'
      for (const n of bgNodes)
        if (n.isConnected) n.style.visibility = layer === 0 ? 'visible' : 'hidden'
    }

    const options: Options & { autoDestruct: boolean } = {
      scale: opts.scale,
      font: await (opts.fonts ?? pictureFonts())(root),
      autoDestruct: false,
    }
    context = await shot.createContext(root, options)
    const capture = async (whole = false) =>
      crop(await shot.domToCanvas(context!), opts.scale, whole)

    const layers: LayerPictures[] = []
    for (let i = 0; i < units.length; i++) {
      show(i)
      const pictures: LayerPictures = { picture: await capture(i === 0) }
      const lm = meta.layers[i]!
      const last = lm.chain.at(-1)
      const node = last ? elNodes.get(last) : undefined
      // a count up: its layer again for each number it shows
      const count = last ? counts.get(last) : undefined
      const textEl = last ? findElement(page.elements, last)?.el : undefined
      if (count && node && textEl?.type === 'text') {
        const textNode = findText(node, count.number)
        const at = textEl.text.indexOf(count.number)
        if (textNode && at >= 0) {
          const original = textNode.data
          const n = original.indexOf(count.number)
          pictures.texts = new Map()
          const keys: string[] = []
          for (const frame of new Set(count.frames)) {
            textNode.data = original.slice(0, n) + frame + original.slice(n + count.number.length)
            const key =
              textEl.text.slice(0, at) + frame + textEl.text.slice(at + count.number.length)
            const p = await capture()
            if (p) pictures.texts.set(key, p)
            keys.push(key)
          }
          textNode.data = original
          lm.texts = keys
        }
      }
      // a hand-drawn boil: its layer again through each of its filter's frames
      if (lm.boil?.length && node && last) {
        const was = node.style.filter
        pictures.boil = new Map()
        for (const k of lm.boil) {
          node.style.filter = `url(#${boilId(last, k)})`
          const p = await capture()
          if (p) pictures.boil.set(k, p)
        }
        node.style.filter = was
      }
      layers.push(pictures)
    }
    for (const [i, l] of layers.entries()) if (l.picture) meta.layers[i]!.rect = l.picture.rect

    const clipList: CapturedPage['clips'] = []
    for (const layer of meta.layers) {
      if (!layer.media) continue
      const el = findElement(page.elements, layer.media)?.el
      if (el?.type === 'model3d') {
        const bytes = glbBytes(el.src)
        if (bytes)
          clipList.push({
            id: el.id,
            blob: new Blob([bytes.slice()], { type: 'model/gltf-binary' }),
            loop: false,
            model3d: model3dClip(el, opts.scale),
          })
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
    return {
      page: { meta, layers, clips: clipList },
      async sample(layer, local) {
        seek(local)
        show(layer)
        // the player's generated pieces are drawn by the compositor
        for (const n of root.querySelectorAll<HTMLElement>('i[aria-hidden="true"]'))
          n.style.visibility = 'hidden'
        return capture()
      },
      close() {
        player?.cancel()
        if (context) shot.destroyContext(context)
        hiddenCss.remove()
        dispose()
      },
    }
  } catch (err) {
    if (context) shot.destroyContext(context)
    hiddenCss.remove()
    dispose()
    throw err
  }
}
