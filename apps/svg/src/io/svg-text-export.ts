// SPDX-License-Identifier: Apache-2.0
/**
 * Text in exported SVGs (docs/spec/svg-editor.md): Embed fonts, Convert to outlines or Font
 * names only. Embed fonts is the Design and Slides SVG export's own font code
 * (`@gladoffice/artboard/export-fonts`, docs/spec/fonts.md, Exports); it and the outlines
 * load with `import()` only when chosen for a drawing with text.
 */
import { findParentId } from '../model/geometry'
import type { NodeId, Project, TextNode } from '../model/types'
import { firstFamily } from '../utils/text-fonts'
import type { SvgText } from './svg-serialization'

export type SvgTextMode = 'embed' | 'outline' | 'names'

/** The choices in the dialog's order; the first is the default. */
export const SVG_TEXT_MODES: readonly SvgTextMode[] = ['embed', 'outline', 'names']

/** Where the last choice is kept, per browser. */
export const TEXT_MODE_KEY = 'gladoffice-svg-export-text'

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

/**
 * The fonts or outlines for `mode`. Font names only, or a drawing without text, needs
 * nothing. A family the export cannot carry stays a name and is listed in `missing`.
 */
export async function prepareSvgText(
  project: Project,
  mode: SvgTextMode,
): Promise<PreparedSvgText> {
  const nodes = textNodes(project)
  if (mode === 'names' || nodes.length === 0) return { missing: [] }
  const { collectFonts, embeddedFontCss, fontDataUrl } =
    await import('@gladoffice/artboard/export-fonts')
  // the text layers as one page of the Design model's text, as collectFonts reads it
  const page = {
    elements: nodes.map((node) => ({
      type: 'text',
      text: node.text,
      fontFamily: firstFamily(node.fontFamily),
      fontWeight: node.fontWeight,
      italic: false,
    })),
  }
  const carried = await collectFonts([page] as unknown as Parameters<typeof collectFonts>[0])
  if (mode === 'embed')
    return { fontCss: embeddedFontCss(carried.fonts, fontDataUrl), missing: carried.missing }
  const { textOutlines } = await import('./text-outlines')
  const { outlines, missing } = await textOutlines(nodes, carried.fonts, (node) =>
    inheritedAttribute(project, node.id, 'letter-spacing'),
  )
  const names = [...new Set([...carried.missing, ...missing])]
  return { outlines, missing: names.sort((a, b) => a.localeCompare(b)) }
}
