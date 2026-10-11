// SPDX-License-Identifier: Apache-2.0
// Mermaid diagrams in the Markdown preview. Mermaid needs a live DOM to measure
// text, so it renders here in the page (loaded on the first diagram, strict
// security level, plain SVG labels) and the preview shows the result as an
// image, which can neither run script nor load anything. Diagrams are document
// content: they keep Mermaid's default palette in both themes.
import DOMPurify from 'dompurify'
import { Lexer, type Token, type Tokens } from 'marked'

export type Diagram = { svg: string } | { error: string }
/** rendered diagrams by their source text */
export type Diagrams = Map<string, Diagram>
export type RenderDiagram = (source: string) => Promise<string>

/** The source of every ```mermaid block, in order. */
export function mermaidBlocks(markdown: string): string[] {
  if (!markdown.includes('mermaid')) return []
  const sources: string[] = []
  const walk = (tokens: Token[]) => {
    for (const token of tokens) {
      if (token.type === 'code' && (token as Tokens.Code).lang?.trim() === 'mermaid')
        sources.push((token as Tokens.Code).text)
      const nested =
        (token as { tokens?: Token[]; items?: Token[] }).tokens ??
        (token as { items?: Token[] }).items
      if (nested) walk(nested)
    }
  }
  walk(Lexer.lex(markdown))
  return sources
}

let mermaid: Promise<RenderDiagram> | undefined
let next = 0

/** Mermaid itself, loaded and configured once. */
function loadMermaid(): Promise<RenderDiagram> {
  mermaid ??= import('mermaid').then(({ default: api }) => {
    api.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'default',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    })
    return async (source: string) => (await api.render(`gladoffice-diagram-${++next}`, source)).svg
  })
  return mermaid
}

/** Render every source not in `diagrams` yet; a failure is kept as its message. */
export async function renderDiagrams(
  sources: string[],
  diagrams: Diagrams,
  render?: RenderDiagram,
): Promise<boolean> {
  const missing = [...new Set(sources)].filter((source) => !diagrams.has(source))
  if (!missing.length) return false
  const draw = render ?? (await loadMermaid())
  for (const source of missing) {
    try {
      const svg = DOMPurify.sanitize(await draw(source), {
        USE_PROFILES: { svg: true, svgFilters: true },
      })
      diagrams.set(source, { svg })
    } catch (error) {
      diagrams.set(source, { error: error instanceof Error ? error.message : String(error) })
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
  return async (sources: string[]): Promise<boolean> => {
    latest = sources
    const changed = await renderDiagrams(sources, diagrams, render)
    for (const source of diagrams.keys()) if (!latest.includes(source)) diagrams.delete(source)
    return changed
  }
}
