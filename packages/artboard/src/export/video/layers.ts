// SPDX-License-Identifier: Apache-2.0
// A page split into layers for the video export (docs/spec/editors.md, Video and animated
// GIF export): the background and the still elements between animated ones, and each
// animated element, paragraph or clip on its own, in paint order. Each layer is rasterised
// once through the PNG export's path (the page as the exports render it, captured by
// modern-screenshot with the page-picture fonts), cropped to what it draws.
import type { Options } from 'modern-screenshot'
import type { CanvasElement, MediaElement, Page } from '../../types'
import type { Step, Timeline } from '../../animation/timeline'
import { pictureFonts, withRenderedPage } from '../rasterize'
import { decodeDataUrl } from '../html/assets'
import type { LayerPictures, Picture } from './draw'
import {
  IDENTITY,
  mul,
  rotation,
  translate,
  type LayerMeta,
  type Mat,
  type PageMeta,
  type TargetGeom,
} from './scene'

const keyOf = (s: { id: string; paragraph?: number }) =>
  s.paragraph == null ? s.id : `${s.id}#${s.paragraph}`

/** what a page plays on: animated targets (`id` or `id#paragraph`) and clips that play */
export function animatedTargets(timeline: Timeline): { targets: Set<string>; clips: Set<string> } {
  const targets = new Set<string>()
  const clips = new Set<string>()
  const steps: Step[] = [
    ...timeline.auto,
    ...timeline.clicks.flat(),
    ...(timeline.camera ?? []),
    ...(timeline.loops ?? []),
  ]
  for (const s of steps)
    if (s.kind === 'media') {
      if (s.effect === 'play') clips.add(s.id)
    } else targets.add(keyOf(s))
  return { targets, clips }
}

/** a paint-order piece of the page: one element (or its paragraph) and what moves it */
interface Unit {
  chain: string[]
  el: CanvasElement
  /** a paragraph of a By Paragraph build; 'own': the text box without those paragraphs */
  part?: number | 'own'
  media?: string
}

/** an element's box (0,0 – w,h) in page px, through its parent's matrix */
const boxOf = (el: CanvasElement, parent: Mat): Mat =>
  mul(
    mul(parent, translate(el.x + el.width / 2, el.y + el.height / 2)),
    mul(rotation(el.rotation || 0), translate(-el.width / 2, -el.height / 2)),
  )

/**
 * The page's layers in paint order with each target's geometry (paragraphs are measured
 * later, on the rendered page). Pure: the model and the timeline only.
 */
export function splitLayers(
  page: Page,
  width: number,
  height: number,
  timeline: Timeline,
): { meta: PageMeta; units: Unit[][]; paragraphs: Map<string, { id: string; index: number }> } {
  const { targets, clips } = animatedTargets(timeline)
  const geoms: Record<string, TargetGeom> = {}
  const paragraphs = new Map<string, { id: string; index: number }>()
  for (const key of targets) {
    const hash = key.lastIndexOf('#')
    if (hash > 0)
      paragraphs.set(key, { id: key.slice(0, hash), index: Number(key.slice(hash + 1)) })
  }
  const units: Unit[] = []
  const walk = (els: CanvasElement[], chain: string[], parent: Mat) => {
    for (const el of els) {
      if (el.hidden) continue
      const box = boxOf(el, parent)
      const media = el.type === 'media' && el.kind === 'video' && clips.has(el.id)
      if (targets.has(el.id) || media)
        geoms[el.id] = {
          parent,
          cx: el.x + el.width / 2,
          cy: el.y + el.height / 2,
          w: el.width,
          h: el.height,
          box,
        }
      const own = targets.has(el.id) ? [...chain, el.id] : chain
      if (el.type === 'group') {
        walk(el.children, own, box)
        continue
      }
      const paras = [...paragraphs.entries()]
        .filter(([, p]) => p.id === el.id)
        .sort((a, b) => a[1].index - b[1].index)
      if (paras.length) {
        units.push({ chain: own, el, part: 'own' })
        for (const [key, p] of paras) units.push({ chain: [...own, key], el, part: p.index })
      } else units.push({ chain: own, el, ...(media ? { media: el.id } : {}) })
    }
  }
  walk(page.elements, [], IDENTITY)

  // consecutive pieces moved by the same targets share a layer; a clip is always its own
  const groups: Unit[][] = [[]]
  const chains: string[][] = [[]]
  for (const u of units) {
    const last = groups.length - 1
    const prev = groups[last]!.at(-1)
    const same = chains[last]!.join('\n') === u.chain.join('\n') && !u.media && !prev?.media
    if (same) groups[last]!.push(u)
    else {
      groups.push([u])
      chains.push(u.chain)
    }
  }
  const full = { x: 0, y: 0, w: width, h: height }
  const layers: LayerMeta[] = groups.map((g, i) => ({
    chain: chains[i]!,
    rect: full,
    ...(g[0]?.media ? { media: g[0].media } : {}),
  }))
  return { meta: { width, height, targets: geoms, layers }, units: groups, paragraphs }
}

/** a page ready to draw: its layers' pictures and the clips it plays */
export interface CapturedPage {
  meta: PageMeta
  layers: LayerPictures[]
  /** each playing clip's bytes, by element id */
  clips: { id: string; blob: Blob; loop: boolean }[]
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

/**
 * Renders `page` once and captures each of its layers at `scale` (output px per page px):
 * the layer's own pieces shown, everything else hidden (`visibility`), the page's
 * background only under the first layer; a count up once per number it shows.
 */
export async function capturePage(
  page: Page,
  width: number,
  height: number,
  timeline: Timeline,
  opts: {
    scale: number
    number?: number
    fonts?: ReturnType<typeof pictureFonts>
  },
): Promise<CapturedPage> {
  const { meta, units, paragraphs } = splitLayers(page, width, height, timeline)
  const counts = countsOf(timeline)
  const shot = await import('modern-screenshot')
  const layers = await withRenderedPage(
    page,
    width,
    height,
    async (root) => {
      const elNodes = new Map<string, HTMLElement>()
      for (const n of root.querySelectorAll<HTMLElement>('[data-el-id]'))
        elNodes.set(n.getAttribute('data-el-id')!, n)
      const paraNodes = (id: string, index: number) =>
        [...(elNodes.get(id)?.querySelectorAll<HTMLElement>('[data-para-index]') ?? [])].filter(
          (p) => p.getAttribute('data-para-index') === String(index),
        )

      // paragraphs' boxes in their text box, measured with every turn taken off
      const turned: [HTMLElement, string][] = []
      for (const n of elNodes.values()) {
        turned.push([n, n.style.transform])
        n.style.transform = 'none'
      }
      for (const [key, p] of paragraphs) {
        const host = elNodes.get(p.id)
        const node = paraNodes(p.id, p.index)[0]
        const el = meta.targets[p.id]
        if (!host || !node) continue
        const a = host.getBoundingClientRect()
        const b = node.getBoundingClientRect()
        const x = b.left - a.left
        const y = b.top - a.top
        // the text box's own geometry, measured or from the model
        const box =
          el?.box ??
          (() => {
            const found = findElement(page.elements, p.id)
            return found ? boxOf(found.el, found.parent) : IDENTITY
          })()
        meta.targets[key] = {
          parent: box,
          cx: x + b.width / 2,
          cy: y + b.height / 2,
          w: b.width,
          h: b.height,
          box: mul(box, translate(x, y)),
        }
      }
      for (const [n, was] of turned) n.style.transform = was

      // which layer each node paints in
      const layerOfEl = new Map<HTMLElement, number>()
      const layerOfPara = new Map<HTMLElement, number>()
      units.forEach((group, i) => {
        for (const u of group) {
          const node = elNodes.get(u.el.id)
          if (!node) continue
          if (typeof u.part === 'number')
            for (const p of paraNodes(u.el.id, u.part)) layerOfPara.set(p, i)
          else layerOfEl.set(node, i)
        }
      })
      const bgNodes = [...root.children].filter(
        (n): n is HTMLElement => n instanceof HTMLElement && !n.hasAttribute('data-el-id'),
      )
      const background = root.style.background
      const show = (layer: number) => {
        for (const [id, node] of elNodes) {
          const own = layerOfEl.get(node)
          // a group paints nothing of its own; its children say what shows
          node.style.visibility =
            own === layer && findElement(page.elements, id)?.el.type !== 'group'
              ? 'visible'
              : 'hidden'
        }
        for (const [p, i] of layerOfPara) p.style.visibility = i === layer ? 'visible' : 'hidden'
        root.style.background = layer === 0 ? background : 'transparent'
        for (const n of bgNodes) n.style.visibility = layer === 0 ? 'visible' : 'hidden'
      }

      const options: Options & { autoDestruct: boolean } = {
        scale: opts.scale,
        font: await (opts.fonts ?? pictureFonts())(root),
        autoDestruct: false,
      }
      const context = await shot.createContext(root, options)
      try {
        const out: LayerPictures[] = []
        for (let i = 0; i < units.length; i++) {
          show(i)
          const picture = await crop(await shot.domToCanvas(context), opts.scale, i === 0)
          const pictures: LayerPictures = { picture }
          // a count up: its layer again for each number it shows
          const last = meta.layers[i]!.chain.at(-1)
          const count = last ? counts.get(last) : undefined
          const textEl = last ? findElement(page.elements, last)?.el : undefined
          const node = last ? elNodes.get(last) : undefined
          if (count && node && textEl?.type === 'text') {
            const textNode = findText(node, count.number)
            const at = textEl.text.indexOf(count.number)
            if (textNode && at >= 0) {
              const original = textNode.data
              const n = original.indexOf(count.number)
              pictures.texts = new Map()
              const keys: string[] = []
              for (const frame of new Set(count.frames)) {
                textNode.data =
                  original.slice(0, n) + frame + original.slice(n + count.number.length)
                const key =
                  textEl.text.slice(0, at) + frame + textEl.text.slice(at + count.number.length)
                const p = await crop(await shot.domToCanvas(context), opts.scale, false)
                if (p) pictures.texts.set(key, p)
                keys.push(key)
              }
              textNode.data = original
              meta.layers[i]!.texts = keys
            }
          }
          out.push(pictures)
        }
        return out
      } finally {
        shot.destroyContext(context)
      }
    },
    opts.number,
  )
  for (const [i, l] of layers.entries()) if (l.picture) meta.layers[i]!.rect = l.picture.rect

  const clips: CapturedPage['clips'] = []
  for (const layer of meta.layers) {
    if (!layer.media) continue
    const el = findElement(page.elements, layer.media)?.el
    if (el?.type !== 'media') continue
    const blob = await clipBlob(el)
    if (blob) clips.push({ id: el.id, blob, loop: !!el.loop })
  }
  return { meta, layers, clips }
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
