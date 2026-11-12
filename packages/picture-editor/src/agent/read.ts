// SPDX-License-Identifier: Apache-2.0
/**
 * `image_read` (docs/spec/picture-editor.md, AI → Read): the picture as compact text, for the
 * app's assistant and the CLI alike. The pixels section is made by rules (the main colours of
 * the picture and of the selection, the alpha share): no model describes the picture.
 */
import { bounds } from '../selection'
import type { PictureDoc } from '../doc'
import { en, type Key } from '../i18n'
import type { Layer, Pixels } from '../pixels'

export const READ_SECTIONS = ['layers', 'selection', 'history', 'pixels'] as const
export type ReadSection = (typeof READ_SECTIONS)[number]

export interface ReadOptions {
  /** a step's name in the reader's language (English by default) */
  name?(key: Key): string
  /** the foreground and background colours, when there are some (the app) */
  colors?: { foreground: string; background: string }
}

const pct = (v: number) => `${Math.round(v * 100)}%`

function layerLine(doc: PictureDoc, layer: Layer, i: number): string {
  const parts = [`#${i}${i === doc.active ? ' *' : ''} ${JSON.stringify(layer.name)}`]
  if (layer.kind === 'group') parts.push(`group (${layer.blend ?? 'passThrough'})`)
  else if (layer.kind === 'adjustment')
    parts.push(`adjustment ${layer.adjustment?.id} ${JSON.stringify(layer.adjustment?.values ?? {})}`)
  else parts.push('pixels')
  if (layer.kind !== 'group' && layer.blend && layer.blend !== 'normal') parts.push(layer.blend)
  if (!layer.visible) parts.push('hidden')
  if (layer.opacity < 1) parts.push(`opacity ${pct(layer.opacity)}`)
  if (layer.mask) parts.push(layer.mask.visible ? 'mask' : 'mask off')
  if (layer.parent !== undefined) {
    const group = doc.layers.findIndex((l) => l.id === layer.parent)
    if (group >= 0) parts.push(`in #${group}`)
  }
  return parts.join(', ')
}

function layersText(doc: PictureDoc): string {
  const lines = doc.layers.map((layer, i) => `  ${layerLine(doc, layer, i)}`).reverse()
  const target = doc.target === 'mask' ? ' (painting on its mask)' : ''
  return [`layers, top first (#0 is the bottom; * the active one${target}):`, ...lines].join('\n')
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
  const names = [name('stepOpen'), ...steps.map((s) => (s.prefix ? `${s.prefix}: ` : '') + name(s.label))]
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
    '#' + [key >> 8, (key >> 4) & 15, key & 15].map((v) => (v * 17).toString(16).padStart(2, '0')).join('')
  const top = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .filter(([, n]) => n / seen >= 0.01)
    .map(([key, n]) => `${hex(key)} ${pct(n / seen)}`)
  const alpha = clear || partial ? `; transparent ${pct(clear / seen)}, semi-transparent ${pct(partial / seen)}` : '; opaque'
  return `${top.join(', ') || 'many colours'}${alpha}`
}

function pixelsText(doc: PictureDoc): string {
  const flat = doc.flatten()
  const lines = [`main colours: ${colours(flat, null)}`]
  if (doc.selection) lines.push(`in the selection: ${colours(flat, doc.selection)}`)
  return lines.join('\n')
}

/** the picture as text: everything but the pixels, or one section */
export function readImage(doc: PictureDoc, section?: ReadSection, options: ReadOptions = {}): string {
  const name = options.name ?? ((key: Key) => en[key])
  const head = `picture ${doc.width} × ${doc.height} px, ${doc.layers.length} layer(s)`
  if (section === 'layers') return `${head}\n${layersText(doc)}`
  if (section === 'selection') return selectionText(doc)
  if (section === 'history') return historyText(doc, name)
  if (section === 'pixels') return `${head}\n${pixelsText(doc)}`
  const lines = [head, layersText(doc), selectionText(doc), historyText(doc, name)]
  if (options.colors)
    lines.push(`colours: foreground ${options.colors.foreground}, background ${options.colors.background}`)
  return lines.join('\n')
}
