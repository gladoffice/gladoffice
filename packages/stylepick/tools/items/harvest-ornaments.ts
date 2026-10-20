// SPDX-License-Identifier: Apache-2.0
/**
 * Ornament sets harvested from the templates' `deco: 'ornament'` elements, one set per
 * level-2 category (by each template's first catalogue style), vector pieces only.
 *
 *   bun tools/items/harvest-ornaments.ts   (writes data/items/ornaments.json with the code sets)
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { hexToOklch } from '../../src/core/color'
import {
  GEOMETRIC_SETS,
  ORNAMENT_KINDS,
  type OrnamentKind,
  type OrnamentPiece,
  type OrnamentValues,
} from '../../src/items/ornaments'
import type { ItemOption } from '../../src/items/types'
import { ROOT, readJson } from '../lib/data'
import { svgProblems } from '../lib/item-checks'
import { loadItem, writeItem } from '../lib/items'

interface El {
  type: string
  deco?: string
  ornamentKind?: string
  shapeId?: string
  path?: string
  src?: string
  width: number
  height: number
  children?: El[]
}
interface Template {
  id: string
  styles?: string[]
  pages: { elements: El[] }[]
}

/** Hex and named colours in an SVG become role variables by lightness. */
export function roleColours(svg: string): string {
  const role = (hex: string) => {
    const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex
    const l = hexToOklch(full)[0]
    return l > 0.9 ? 'var(--role-ground)' : l < 0.25 ? 'var(--role-text)' : 'var(--role-primary)'
  }
  return svg
    .replace(/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b/g, role)
    .replace(/(["'])(white)\1/g, '$1var(--role-ground)$1')
    .replace(/(["'])(black)\1/g, '$1var(--role-text)$1')
}

function* walk(els: El[]): Generator<El> {
  for (const e of els) {
    yield e
    if (e.type === 'group' && e.children) yield* walk(e.children)
  }
}

function pieceOf(e: El, readAsset: (file: string) => string | null): OrnamentPiece | null {
  if (e.type === 'shape' && e.shapeId && !e.path)
    return { shape: e.shapeId, role: e.ornamentKind === 'sticker' ? 'accent' : 'primary' }
  // artboard paths live in a 0–100 box stretched to the element
  if (e.type === 'shape' && e.path)
    return /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+eE-]+$/.test(e.path)
      ? {
          svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${e.path}" fill="var(--role-primary)"/></svg>`,
          aspect: Math.round((e.width / e.height) * 1000) / 1000,
        }
      : null
  if (e.type === 'image' && e.src?.startsWith('asset:') && e.src.endsWith('.svg')) {
    const text = readAsset(e.src.slice('asset:'.length))
    if (!text || /<text|<image/i.test(text)) return null
    const svg = roleColours(text.replace(/<\?xml[^>]*>|<!--[\s\S]*?-->/g, '').trim())
    // the engine writes a piece as a data URL of at most 32 KB
    return svgProblems(svg).length || encodeURIComponent(svg).length > 32 * 1024
      ? null
      : { svg, aspect: Math.round((e.width / e.height) * 1000) / 1000 }
  }
  return null // raster, text, groups
}

export function harvestOrnaments(
  templates: Template[],
  readAsset: (file: string) => string | null,
  categoryOf: (style: string) => string | undefined,
  nameOf: (category: string) => Record<string, string> = (category) => ({ en: category }),
): ItemOption<OrnamentValues>[] {
  const counts = new Map<
    string,
    Map<OrnamentKind, Map<string, { piece: OrnamentPiece; n: number }>>
  >()
  for (const t of templates) {
    const category = (t.styles ?? []).map(categoryOf).find(Boolean)
    if (!category) continue
    for (const page of t.pages)
      for (const e of walk(page.elements)) {
        if (
          e.deco !== 'ornament' ||
          !(ORNAMENT_KINDS as readonly string[]).includes(e.ornamentKind ?? '')
        )
          continue
        const piece = pieceOf(e, readAsset)
        if (!piece) continue
        const kinds = counts.get(category) ?? new Map()
        const pieces = kinds.get(e.ornamentKind as OrnamentKind) ?? new Map()
        const key = JSON.stringify(piece)
        pieces.set(key, { piece, n: (pieces.get(key)?.n ?? 0) + 1 })
        kinds.set(e.ornamentKind as OrnamentKind, pieces)
        counts.set(category, kinds)
      }
  }
  const out: ItemOption<OrnamentValues>[] = []
  const seen = new Set<string>()
  for (const category of [...counts.keys()].sort()) {
    const pieces: OrnamentValues['pieces'] = {}
    for (const [kind, byKey] of counts.get(category)!)
      pieces[kind] = [...byKey.values()].sort(
        (a, b) => b.n - a.n || (JSON.stringify(a.piece) < JSON.stringify(b.piece) ? -1 : 1),
      )[0]!.piece
    const key = JSON.stringify(pieces)
    if (Object.keys(pieces).length < 2 || seen.has(key)) continue
    seen.add(key)
    out.push({
      id: `templates-${category.replace('/', '-')}`,
      name: nameOf(category),
      suits: { categories: [category] },
      values: { pieces },
    })
  }
  return out
}

interface Category {
  id: string
  name: Record<string, string>
  children: Category[]
}

if (import.meta.main) {
  const dir = join(ROOT, '../templates/templates')
  const templates = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Template)
  const assetDir = join(ROOT, '../templates/assets/img')
  const readAsset = (file: string) => {
    try {
      return readFileSync(join(assetDir, file), 'utf8')
    } catch {
      return null
    }
  }
  const category = new Map(
    readJson<{ id: string; category: string }[]>('data/styles.json').map((s) => [s.id, s.category]),
  )
  // a harvested set takes its level-2 category's name, which the taxonomy has in every language
  const names = new Map<string, Record<string, string>>(
    readJson<{ categories: Category[] }>('data/taxonomy.json').categories.flatMap((c) =>
      c.children.map((k) => [`${c.id}/${k.id}`, k.name] as const),
    ),
  )
  const harvested = harvestOrnaments(
    templates,
    readAsset,
    (s) => category.get(s),
    (c) => names.get(c) ?? { en: c },
  )
  // drawn sets come from import-ornaments.ts and stay
  const drawn = (loadItem<OrnamentValues>('ornaments', ROOT) ?? []).filter((o) =>
    o.id.startsWith('set-'),
  )
  const options = [...GEOMETRIC_SETS, ...harvested, ...drawn]
  writeItem('ornaments', options, ROOT)
  console.log(`wrote ${GEOMETRIC_SETS.length} code sets and ${harvested.length} harvested sets`)
}
