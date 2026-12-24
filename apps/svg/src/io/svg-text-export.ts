// SPDX-License-Identifier: Apache-2.0
/**
 * Text in exported SVGs (docs/spec/svg-editor.md): Embed fonts, Convert to outlines or Font
 * names only. Embed fonts is the Design and Slides SVG export's own font code
 * (`@gladoffice/artboard/export-fonts`, docs/spec/fonts.md, Exports); it and the outlines
 * load with `import()` only when chosen for a drawing with text.
 */
import type {
  EmbedFontRow,
  FaceStyle,
  FontEmbedScope,
  FontUse,
} from '@gladoffice/platform/font-embed'
import { findParentId } from '../model/geometry'
import type { NodeId, Project, TextNode } from '../model/types'
import { firstFamily } from '../utils/text-fonts'
import type { SvgText } from './svg-serialization'

export type SvgTextMode = 'embed' | 'outline' | 'names'

/** The choices in the dialog's order; the first is the default. */
export const SVG_TEXT_MODES: readonly SvgTextMode[] = ['embed', 'outline', 'names']

/** Where the last choice is kept, per browser. */
export const TEXT_MODE_KEY = 'gladoffice.svg.exportText'

/** The remembered choice, or Embed fonts. */
export function readTextMode(): SvgTextMode {
  try {
    const stored = globalThis.localStorage?.getItem(TEXT_MODE_KEY)
    return SVG_TEXT_MODES.find((mode) => mode === stored) ?? 'embed'
  } catch {
    return 'embed'
  }
}

export function saveTextMode(mode: SvgTextMode): void {
  try {
    globalThis.localStorage?.setItem(TEXT_MODE_KEY, mode)
  } catch {
    // storage blocked: the choice lasts while the dialog is open
  }
}

/** Every text layer, hidden ones too (the static export keeps them). */
export function textNodes(project: Project): TextNode[] {
  return Object.values(project.nodes).filter((node): node is TextNode => node.type === 'text')
}

/** An inherited attribute kept from an imported file: the node's own, else its nearest group's. */
function inheritedAttribute(project: Project, id: NodeId, name: string): string | undefined {
  const seen = new Set<NodeId>()
  for (let at: NodeId | null = id; at && !seen.has(at); at = findParentId(project, at)) {
    seen.add(at)
    const value = project.nodes[at]?.attrs?.[name]
    if (value !== undefined) return value
  }
  return undefined
}

/** How the export writes its text, and the families it could not carry (for the notice). */
export interface PreparedSvgText extends SvgText {
  missing: string[]
}

/** The style a text layer draws in: bold from 600 (the layers have no italic). */
function faceStyle(node: TextNode): FaceStyle {
  return node.fontWeight >= 600 ? 'bold' : 'regular'
}

/** Each family the drawing's text names, once, with the characters it draws per style. */
export function svgFontUses(project: Project): FontUse[] {
  const uses = new Map<string, FontUse>()
  for (const node of textNodes(project)) {
    const family = firstFamily(node.fontFamily)
    if (!family) continue
    const key = family.toLowerCase()
    const use = uses.get(key) ?? { family, text: {} }
    const style = faceStyle(node)
    use.text[style] = (use.text[style] ?? '') + node.text
    uses.set(key, use)
  }
  return [...uses.values()]
}

/**
 * The Embed fonts list's rows (docs/spec/font-embedding.md, 7), or null when the status
 * logic cannot load: the export then carries every family it can, as before the list.
 */
export async function svgFontRows(project: Project): Promise<EmbedFontRow[] | null> {
  try {
    const { fontEmbedRows } = await import('@gladoffice/fonts/embed')
    return await fontEmbedRows(svgFontUses(project), [])
  } catch {
    return null
  }
}

/**
 * The families chosen in the list per drawing, for this session only (not in the file;
 * docs/spec/font-embedding.md, 7). null = the default choice.
 */
const chosenFamilies = new Map<string, string[] | null>()

export function rememberedFamilies(projectId: string): string[] | null {
  return chosenFamilies.get(projectId) ?? null
}

export function rememberFamilies(projectId: string, families: string[] | null): void {
  chosenFamilies.set(projectId, families)
}

/** How much of each font, per drawing for this session (font-embedding.md, 7). */
const chosenScopes = new Map<string, FontEmbedScope>()

/** The remembered scope, or Used slices. */
export function rememberedScope(projectId: string): FontEmbedScope {
  return chosenScopes.get(projectId) ?? 'slices'
}

export function rememberScope(projectId: string, scope: FontEmbedScope): void {
  chosenScopes.set(projectId, scope)
}

/**
 * The fonts or outlines for `mode`. Font names only, or a drawing without text, needs
 * nothing. A family the export cannot carry stays a name and is listed in `missing`.
 * `names` (Embed fonts only): the families the list left unchecked; they stay names and are
 * listed in `missing` too. Omitted: every family the export can carry. `scope` (Embed fonts
 * only): how much of each font goes in; outlines read Used slices.
 */
export async function prepareSvgText(
  project: Project,
  mode: SvgTextMode,
  names: readonly string[] = [],
  scope: FontEmbedScope = 'slices',
): Promise<PreparedSvgText> {
  const nodes = textNodes(project)
  if (mode === 'names' || nodes.length === 0) return { missing: [] }
  const { collectFonts, embeddedFontCss, fontDataUrl } =
    await import('@gladoffice/artboard/export-fonts')
  const kept = new Set(mode === 'embed' ? names.map((family) => family.toLowerCase()) : [])
  const isKept = (node: TextNode) => kept.has(firstFamily(node.fontFamily).toLowerCase())
  const unchecked = [...new Set(nodes.filter(isKept).map((node) => firstFamily(node.fontFamily)))]
  const carriedNodes = kept.size ? nodes.filter((node) => !isKept(node)) : nodes
  // the text layers as one page of the Design model's text, as collectFonts reads it
  const page = {
    elements: carriedNodes.map((node) => ({
      type: 'text',
      text: node.text,
      fontFamily: firstFamily(node.fontFamily),
      fontWeight: node.fontWeight,
      italic: false,
    })),
  }
  const carried = await collectFonts(
    [page] as unknown as Parameters<typeof collectFonts>[0],
    mode === 'embed' ? scope : 'slices',
  )
  if (mode === 'embed') {
    const missing = unchecked.length
      ? [...new Set([...carried.missing, ...unchecked])].sort((a, b) => a.localeCompare(b, 'en'))
      : carried.missing
    return { fontCss: embeddedFontCss(carried.fonts, fontDataUrl), missing }
  }
  const { textOutlines } = await import('./text-outlines')
  const { outlines, missing } = await textOutlines(nodes, carried.fonts, (node) =>
    inheritedAttribute(project, node.id, 'letter-spacing'),
  )
  const all = [...new Set([...carried.missing, ...missing])]
  return { outlines, missing: all.sort((a, b) => a.localeCompare(b, 'en')) }
}
