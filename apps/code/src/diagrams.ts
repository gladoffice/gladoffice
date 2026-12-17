// SPDX-License-Identifier: Apache-2.0
// Mermaid and WaveDrom diagrams in the Markdown preview. They are drawn by
// @gladoffice/markdown-docx/diagrams (shared with the Word export and the CLI) and shown
// as an image, which can neither run script nor load anything.
import { Lexer, type Token, type Tokens } from 'marked'
import {
  drawDiagram,
  isDiagramLang,
  RemoteDiagramError,
  sanitizeSvg,
  type DiagramBlock,
  type DiagramLang,
} from '@gladoffice/markdown-docx/diagrams'

export { DIAGRAM_LANGS } from '@gladoffice/markdown-docx/diagrams'
export type { DiagramBlock, DiagramLang } from '@gladoffice/markdown-docx/diagrams'
/** `remote`: refused because drawing it would load from another site */
export type Diagram = { svg: string } | { error: string } | { remote: true }
/** rendered diagrams by `diagramKey` */
export type Diagrams = Map<string, Diagram>
type RenderDiagram = (block: DiagramBlock) => Promise<string>

export const diagramKey = ({ lang, source }: DiagramBlock) => `${lang}\n${source}`

/** Every ```mermaid and ```wavedrom block, in order. */
export function diagramBlocks(markdown: string): DiagramBlock[] {
  if (!/mermaid|wavedrom/.test(markdown)) return []
  return diagramBlocksIn(Lexer.lex(markdown))
}

/** Every ```mermaid and ```wavedrom block in tokens lexed elsewhere (the preview's worker). */
export function diagramBlocksIn(tokens: Token[]): DiagramBlock[] {
  const blocks: DiagramBlock[] = []
  const walk = (tokens: Token[]) => {
    for (const token of tokens) {
      const lang = (token as Tokens.Code).lang
      if (token.type === 'code' && isDiagramLang(lang))
        blocks.push({ lang: lang.trim() as DiagramLang, source: (token as Tokens.Code).text })
      const nested =
        (token as { tokens?: Token[]; items?: Token[] }).tokens ??
        (token as { items?: Token[] }).items
      if (nested) walk(nested)
    }
  }
  walk(tokens)
  return blocks
}

/** Render every source not in `diagrams` yet; a failure is kept as its message. */
export async function renderDiagrams(
  blocks: DiagramBlock[],
  diagrams: Diagrams,
  render?: RenderDiagram,
): Promise<boolean> {
  const missing = new Map<string, DiagramBlock>()
  for (const block of blocks) {
    const key = diagramKey(block)
    if (!diagrams.has(key)) missing.set(key, block)
  }
  if (!missing.size) return false
  const draw: RenderDiagram = render ?? drawDiagram
  for (const [key, block] of missing) {
    try {
      const svg = sanitizeSvg(await draw(block))
      diagrams.set(key, { svg })
    } catch (error) {
      if (error instanceof RemoteDiagramError) diagrams.set(key, { remote: true })
      else diagrams.set(key, { error: error instanceof Error ? error.message : String(error) })
    }
  }
  return true
}

/**
 * Draws the diagrams of the latest text: renders the missing ones, then drops
 * every diagram that text does not use. Draws overlap (Mermaid renders one at a
 * time), so each prunes against the newest call's sources, never its own: an
 * older draw finishing late must not drop a diagram the newer text needs.
 */
export function diagramDrawer(diagrams: Diagrams, render?: RenderDiagram) {
  let latest: string[] = []
  return async (blocks: DiagramBlock[]): Promise<boolean> => {
    latest = blocks.map(diagramKey)
    const changed = await renderDiagrams(blocks, diagrams, render)
    for (const key of diagrams.keys()) if (!latest.includes(key)) diagrams.delete(key)
    return changed
  }
}
