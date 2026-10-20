// SPDX-License-Identifier: Apache-2.0
// Library icons (docs/spec/editors.md, Icons): the one way the editor gets an icon's
// geometry, and the regeneration of icons whose library or weight changed. Lucide and
// each Phosphor weight are lazily loaded chunks, never in the initial JavaScript.
import { produce } from 'immer'
import type { IconNode } from 'lucide'
import type {
  ArtboardDocument,
  CanvasElement,
  GeneratedIcon,
  IconLibrary,
  IconWeight,
  ImageElement,
} from '../types'
import { refreshGenerated } from '../utils/generated'

export interface IconGeometry {
  markup: string
  viewBox: string
}

/** "Arrow Up Right", "arrow_up_right" → "arrow-up-right" */
const kebab = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')

// ── Lucide

export type LucideIcons = Record<string, IconNode>

let lucideAll: Promise<LucideIcons> | null = null
let lucide: Promise<LucideIcons> | null = null

/** Every Lucide icon and alias: the all-icons module of the framework-free `lucide`. */
function loadLucideAll(): Promise<LucideIcons> {
  lucideAll ??=
    // @ts-expect-error lucide publishes no types for this module (each export is an icon)
    (import('lucide/dist/esm/iconsAndAliases.mjs') as Promise<LucideIcons>).catch(
      (error: unknown) => {
        lucideAll = lucide = null
        throw error
      },
    )
  return lucideAll
}

/**
 * Every Lucide icon by its PascalCase name (plain data), one lazily loaded chunk. It
 * comes from lucide's all-icons module, not the package entry: the toolbar imports
 * single icons from the entry, which would keep the whole set in the main chunk. Aliases
 * point at the same arrays, so they are folded away.
 */
export function loadLucide(): Promise<LucideIcons> {
  lucide ??= loadLucideAll().then((m) => {
    const seen = new Set<unknown>()
    const out: LucideIcons = {}
    for (const [name, node] of Object.entries(m)) {
      if (seen.has(node)) continue
      seen.add(node)
      out[name] = node
    }
    return out
  })
  return lucide
}

const escapeAttr = (v: string | number) =>
  String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** SVG markup of a Lucide icon's inner elements */
export const lucideMarkup = (node: IconNode) =>
  node
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${escapeAttr(v ?? '')}"`)
          .join(' ')}/>`,
    )
    .join('')

/** Lucide's names and aliases folded (lower case, no separators) → PascalCase key */
let lucideIndex: Map<string, string> | null = null

async function lucideNode(name: string): Promise<IconNode | null> {
  const icons = await loadLucideAll()
  lucideIndex ??= new Map(Object.keys(icons).map((k) => [k.toLowerCase(), k]))
  const key = lucideIndex.get(kebab(name).replace(/-/g, ''))
  return key ? icons[key]! : null
}

// ── Phosphor

type Chunk = { default: Record<string, string> }
const PHOSPHOR: Record<IconWeight, () => Promise<Chunk>> = {
  thin: () => import('./phosphor/thin'),
  light: () => import('./phosphor/light'),
  regular: () => import('./phosphor/regular'),
  bold: () => import('./phosphor/bold'),
  fill: () => import('./phosphor/fill'),
  duotone: () => import('./phosphor/duotone'),
}

const phosphor = new Map<IconWeight, Promise<Map<string, string>>>()

/** One Phosphor weight: icon name → its SVG file (loaded once; a failed load is retried). */
export function loadPhosphor(weight: IconWeight): Promise<Map<string, string>> {
  let set = phosphor.get(weight)
  if (!set) {
    set = PHOSPHOR[weight]().then(
      (m) => {
        const out = new Map<string, string>()
        for (const [path, svg] of Object.entries(m.default)) {
          const file = path.slice(path.lastIndexOf('/') + 1, -'.svg'.length)
          out.set(weight === 'regular' ? file : file.slice(0, -`-${weight}`.length), svg)
        }
        return out
      },
      (error: unknown) => {
        phosphor.delete(weight)
        throw error
      },
    )
    phosphor.set(weight, set)
  }
  return set
}

/**
 * A Phosphor file's inner SVG, wrapped in its own paint; the duotone layer (Phosphor's
 * `opacity="0.2"`) is marked `data-accent` instead.
 */
export function phosphorMarkup(svg: string): IconGeometry {
  const viewBox = /<svg\b[^>]*\bviewBox="([^"]+)"/.exec(svg)?.[1] ?? '0 0 256 256'
  const inner = svg
    .replace(/^[\s\S]*?<svg\b[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/\sopacity="0\.2"/g, ' data-accent=""')
  return { markup: `<g fill="currentColor" stroke="none">${inner}</g>`, viewBox }
}

// ── The library

/** The names of a library's icons (kebab case for Phosphor, PascalCase for Lucide). */
export async function iconNames(
  library: IconLibrary,
  weight: IconWeight = 'regular',
): Promise<string[]> {
  return library === 'phosphor'
    ? [...(await loadPhosphor(weight)).keys()]
    : Object.keys(await loadLucide())
}

/** An icon's geometry, or null when the library has no such icon. */
export async function iconMarkup(
  library: IconLibrary,
  name: string,
  weight: IconWeight = 'regular',
): Promise<IconGeometry | null> {
  if (library === 'phosphor') {
    const svg = (await loadPhosphor(weight)).get(kebab(name))
    return svg ? phosphorMarkup(svg) : null
  }
  const node = await lucideNode(name)
  return node ? { markup: lucideMarkup(node), viewBox: '0 0 24 24' } : null
}

/** the weights' names in the interface (dictionary keys) */
export const ICON_WEIGHT_LABELS: Record<IconWeight, string> = {
  thin: 'Thin|icon weight',
  light: 'Light|icon weight',
  regular: 'Regular|icon weight',
  bold: 'Bold|icon weight',
  fill: 'Filled|icon weight',
  duotone: 'Duotone|icon weight',
}

/** a Lucide icon's line weight for a weight (Lucide has no fills) */
export const LUCIDE_STROKE: Record<IconWeight, number> = {
  thin: 1,
  light: 1.5,
  regular: 2,
  bold: 2.75,
  fill: 2,
  duotone: 2,
}

type Load = (
  library: IconLibrary,
  name: string,
  weight?: IconWeight,
) => Promise<IconGeometry | null>

const iconOf = (el: CanvasElement): GeneratedIcon | null =>
  el.type === 'image' && el.generated?.kind === 'icon' ? el.generated : null

/** every element of the document: pages, masters and layouts, groups included */
function visit(doc: ArtboardDocument, fn: (el: CanvasElement) => void) {
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      fn(el)
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const page of doc.pages) walk(page.elements)
  for (const master of doc.masters ?? []) walk(master.page.elements)
}

/**
 * A new document in which the icons with these ids carry the geometry of their library,
 * name and weight, and a fresh picture. The input is never changed; an icon the loader
 * does not find keeps its markup.
 */
export async function regenerateIcons(
  doc: ArtboardDocument,
  ids: readonly string[],
  load: Load = iconMarkup,
): Promise<ArtboardDocument> {
  const wanted = new Set(ids)
  const icons: { id: string; icon: GeneratedIcon }[] = []
  visit(doc, (el) => {
    const icon = iconOf(el)
    if (icon && wanted.has(el.id)) icons.push({ id: el.id, icon })
  })
  const found = new Map<string, IconGeometry>()
  await Promise.all(
    icons.map(async ({ id, icon }) => {
      const geometry = await load(icon.library ?? 'lucide', icon.name, icon.weight)
      if (geometry) found.set(id, geometry)
    }),
  )
  if (!found.size) return doc
  return produce(doc, (draft) => {
    visit(draft as ArtboardDocument, (el) => {
      const geometry = found.get(el.id)
      const icon = iconOf(el)
      if (!geometry || !icon) return
      const lucideIcon = (icon.library ?? 'lucide') === 'lucide'
      const next: GeneratedIcon = { ...icon, markup: geometry.markup, viewBox: geometry.viewBox }
      if (lucideIcon && geometry.viewBox === '0 0 24 24') delete next.viewBox
      if (lucideIcon && icon.weight) next.strokeWidth = LUCIDE_STROKE[icon.weight]
      ;(el as ImageElement).generated = next
      refreshGenerated(el as ImageElement)
    })
  })
}
