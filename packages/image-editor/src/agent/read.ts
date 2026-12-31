// SPDX-License-Identifier: Apache-2.0
/**
 * `image_read` (docs/spec/image-editor.md, AI → Read): the picture as compact text, for the
 * app's assistant and the CLI alike. The pixels section is made by rules (the main colours of
 * the picture and of the selection, the alpha share): no model describes the picture. An
 * animation's frames and loop are listed after the layers.
 */
import '../late/words'
import { delayOf, framesGroup, framesOf } from '../animation/frames'
import { bounds } from '../selection'
import type { PictureDoc } from '../doc'
import { en, type Key } from '../i18n'
import { contentBounds } from '../outside'
import { fitInto } from '../fit-into'
import type { Layer, Pixels } from '../pixels'

export const READ_SECTIONS = ['layers', 'selection', 'history', 'pixels'] as const
export type ReadSection = (typeof READ_SECTIONS)[number]

interface ReadOptions {
  /** a step's name in the reader's language (English by default) */
  name?(key: Key): string
  /** the foreground and background colours, when there are some (the app) */
  colors?: { foreground: string; background: string }
  /** false leaves out the layers' content boxes, which scan every pixel (the dock's context read) */
  boxes?: boolean
}

const pct = (v: number) => `${Math.round(v * 100)}%`

function layerLine(doc: PictureDoc, layer: Layer, i: number, boxes: boolean): string {
  const mark = i === doc.active ? ' *' : doc.several?.includes(layer) ? ' +' : ''
  const parts = [`#${i}${mark} ${JSON.stringify(layer.name)}`]
  if (layer.kind === 'group') parts.push(`group (${layer.blend ?? 'passThrough'})`)
  else if (layer.kind === 'adjustment')
    parts.push(
      `adjustment ${layer.adjustment?.id} ${JSON.stringify(layer.adjustment?.values ?? {})}`,
    )
  else if (layer.text) parts.push('text')
  else if (layer.shape) parts.push(`shape ${layer.shape.geometry.kind}`)
  else parts.push('pixels')
  if (layer.kind !== 'group' && layer.blend && layer.blend !== 'normal') parts.push(layer.blend)
  if (layer.locked) parts.push('locked')
  if (!layer.visible) parts.push('hidden')
  if (layer.opacity < 1) parts.push(`opacity ${pct(layer.opacity)}`)
  if (layer.mask) parts.push(layer.mask.visible ? 'mask' : 'mask off')
  if (!layer.kind && layer.style) {
    const names = Object.entries(layer.style)
      .filter(([, v]) => v)
      .map(([k]) => k.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`))
    if (names.length) parts.push(`style ${names.join(', ')}`)
  }
  if (layer.parent !== undefined) {
    const group = doc.layers.findIndex((l) => l.id === layer.parent)
    if (group >= 0) parts.push(`in #${group}`)
  }
  if (boxes && !layer.kind) {
    // the content box, so that alignLayer, fitCanvas and crop can be measured; past the canvas
    // edges too (Pixels outside the canvas), as move and Align measure it
    const box = layer.pixels.width ? contentBounds(layer) : null
    parts.push(box ? `box [${box.join(', ')}]` : 'empty')
  }
  return parts.join(', ')
}

function layersText(doc: PictureDoc, boxes = true): string {
  const lines = doc.layers.map((layer, i) => `  ${layerLine(doc, layer, i, boxes)}`).reverse()
  const target = doc.target === 'mask' ? ' (painting on its mask)' : ''
  return [
    `layers, top first (#0 is the bottom; * the active one${target}${doc.several ? ', + chosen with it' : ''}${boxes ? '; box [x0, y0, x1, y1] round its opaque pixels' : ''}):`,
    ...lines,
  ].join('\n')
}

/** the frames of an animation in play order (number, layer, delay, skipped) and its loop; '' for a still picture */
function framesText(doc: PictureDoc): string {
  const group = framesGroup(doc.layers)
  if (!group) return ''
  const loop = group.anim!.loop
  const plays = loop === 0 ? 'plays forever' : loop === 1 ? 'plays once' : `plays ${loop} times`
  const lines = framesOf(doc.layers).map((f, i) => {
    const hidden = f.visible ? '' : ', skipped (hidden)'
    return `  ${i + 1} #${doc.layers.indexOf(f)} ${JSON.stringify(f.name)}, ${delayOf(f)} ms${hidden}`
  })
  return [
    `animation (Frames group #${doc.layers.indexOf(group)}), ${plays}; frames in play order (number, layer, delay):`,
    ...lines,
  ].join('\n')
}

function selectionText(doc: PictureDoc): string {
  if (!doc.selection) return 'selection: none (ops change the whole layer)'
  const box = bounds(doc.selection, doc.width, doc.height)
  if (!box) return 'selection: empty'
  let sum = 0
  for (const v of doc.selection) sum += v
  return `selection: box [${box.join(', ')}], ${pct(sum / 255 / (doc.width * doc.height))} of the picture`
}

function historyText(doc: PictureDoc, name: (key: Key) => string): string {
  const { steps, position } = doc.history
  const names = [
    name('stepOpen'),
    ...steps.map((s) => (s.prefix ? `${s.prefix}: ` : '') + name(s.label)),
  ]
  const shown = names.map((n, i) => (i === position ? `[${n}]` : n))
  const from = Math.max(0, shown.length - 20)
  return `history (${position} of ${steps.length} steps done, [current]): ${from ? '… ' : ''}${shown.slice(from).join(', ')}`
}

/** the most common colours (4 bits a channel), their share, and the alpha share */
function colours(p: Pixels, mask: Uint8Array | null): string {
  const counts = new Map<number, number>()
  const total = p.width * p.height
  const stride = Math.max(1, Math.floor(total / 65536))
  let seen = 0
  let clear = 0
  let partial = 0
  for (let q = 0; q < total; q += stride) {
    if (mask && mask[q]! < 128) continue
    seen++
    const i = q * 4
    const a = p.data[i + 3]!
    if (a === 0) {
      clear++
      continue
    }
    if (a < 255) partial++
    const key = ((p.data[i]! >> 4) << 8) | ((p.data[i + 1]! >> 4) << 4) | (p.data[i + 2]! >> 4)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  if (!seen) return 'nothing'
  const hex = (key: number) =>
    '#' +
    [key >> 8, (key >> 4) & 15, key & 15]
      .map((v) => (v * 17).toString(16).padStart(2, '0'))
      .join('')
  const top = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .filter(([, n]) => n / seen >= 0.01)
    .map(([key, n]) => `${hex(key)} ${pct(n / seen)}`)
  return `${top.join(', ') || 'many colours'}; ${alphaText(clear, partial, seen)}`
}

const alphaText = (clear: number, partial: number, seen: number) =>
  clear || partial
    ? `transparent ${pct(clear / seen)}, semi-transparent ${pct(partial / seen)}`
    : 'opaque'

/** the transparent and semi-transparent shares of a picture, as words */
function alphaShare(p: Pixels): string {
  const total = p.width * p.height
  const stride = Math.max(1, Math.floor(total / 65536))
  let seen = 0
  let clear = 0
  let partial = 0
  for (let q = 0; q < total; q += stride) {
    seen++
    const a = p.data[q * 4 + 3]!
    if (a === 0) clear++
    else if (a < 255) partial++
  }
  return alphaText(clear, partial, seen)
}

/** the longest side of the preview a model that reads pictures gets */
const PREVIEW_SIDE = 1024
/** the checkerboard's squares (preview pixels) and greys behind transparency */
const SQUARE = 8
const CHECKER = [255, 204]

/**
 * The flattened picture as a model that reads pictures sees it (at most PREVIEW_SIDE px),
 * opaque, over a light checkerboard: a provider that drops the alpha channel still sees
 * what is transparent, since removing a background keeps the hidden pixels' colours.
 */
export function previewOf(doc: PictureDoc): { pixels: Pixels; scale: number; text: string } {
  const flat = doc.flatten()
  const k = Math.min(1, PREVIEW_SIDE / Math.max(doc.width, doc.height))
  const shown =
    k < 1
      ? fitInto(
          flat,
          Math.max(1, Math.round(doc.width * k)),
          Math.max(1, Math.round(doc.height * k)),
        )
      : flat
  const out: Pixels = {
    width: shown.width,
    height: shown.height,
    data: new Uint8ClampedArray(shown.data.length),
  }
  for (let y = 0; y < shown.height; y++)
    for (let x = 0; x < shown.width; x++) {
      const i = (y * shown.width + x) * 4
      const a = shown.data[i + 3]! / 255
      const back = CHECKER[(Math.floor(x / SQUARE) + Math.floor(y / SQUARE)) % 2]!
      for (let c = 0; c < 3; c++) out.data[i + c] = shown.data[i + c]! * a + back * (1 - a)
      out.data[i + 3] = 255
    }
  const scaled =
    k < 1
      ? `, at ${Math.round(k * 1000) / 10}% (multiply its coordinates by ${Math.round((1 / k) * 1000) / 1000} for picture pixels)`
      : ''
  const alpha = alphaShare(flat)
  const behind = alpha === 'opaque' ? '' : ' (transparency shown as a light grey checkerboard)'
  return { pixels: out, scale: k, text: `the picture, flattened${scaled}; ${alpha}${behind}` }
}

function pixelsText(doc: PictureDoc): string {
  const flat = doc.flatten()
  const lines = [`main colours: ${colours(flat, null)}`]
  if (doc.selection) lines.push(`in the selection: ${colours(flat, doc.selection)}`)
  return lines.join('\n')
}

/** the picture as text: everything but the pixels, or one section */
export function readImage(
  doc: PictureDoc,
  section?: ReadSection,
  options: ReadOptions = {},
): string {
  const name = options.name ?? ((key: Key) => en[key])
  const head = `picture ${doc.width} × ${doc.height} px, ${doc.layers.length} layer(s)${doc.pixelArt ? ', pixel art: on' : ''}`
  const frames = framesText(doc)
  if (section === 'layers') return [head, layersText(doc), frames].filter(Boolean).join('\n')
  if (section === 'selection') return selectionText(doc)
  if (section === 'history') return historyText(doc, name)
  if (section === 'pixels') return `${head}\n${pixelsText(doc)}`
  const lines = [
    head,
    // the picture's Info (agent/info.ts), as data
    ...(doc.info ? [`Info: ${JSON.stringify(doc.info)}`] : []),
    layersText(doc, options.boxes),
    ...(frames ? [frames] : []),
    selectionText(doc),
    historyText(doc, name),
  ]
  if (options.colors)
    lines.push(
      `colours: foreground ${options.colors.foreground}, background ${options.colors.background}`,
    )
  return lines.join('\n')
}
