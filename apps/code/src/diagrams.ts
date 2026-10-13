// SPDX-License-Identifier: Apache-2.0
// Mermaid and WaveDrom diagrams in the Markdown preview. Mermaid needs a live DOM
// to measure text, so it renders here in the page (loaded on the first diagram,
// strict security level, plain SVG labels); WaveDrom draws from its JSON5 source,
// parsed as data and never run. The preview shows the result as an image, which can
// neither run script nor load anything. Diagrams are document content: they keep
// their own default palette in both themes.
import DOMPurify from 'dompurify'
import { Lexer, type Token, type Tokens } from 'marked'

export type Diagram = { svg: string } | { error: string }
/** rendered diagrams by `diagramKey` */
export type Diagrams = Map<string, Diagram>
export const DIAGRAM_LANGS = ['mermaid', 'wavedrom'] as const
export type DiagramLang = (typeof DIAGRAM_LANGS)[number]
export interface DiagramBlock {
  lang: DiagramLang
  source: string
}
export type RenderDiagram = (block: DiagramBlock) => Promise<string>

export const diagramKey = ({ lang, source }: DiagramBlock) => `${lang}\n${source}`

const isDiagramLang = (lang: string | undefined): lang is DiagramLang =>
  (DIAGRAM_LANGS as readonly string[]).includes(lang?.trim() ?? '')

/** Every ```mermaid and ```wavedrom block, in order. */
export function diagramBlocks(markdown: string): DiagramBlock[] {
  if (!/mermaid|wavedrom/.test(markdown)) return []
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
  walk(Lexer.lex(markdown))
  return blocks
}

type DrawSource = (source: string) => Promise<string>

let mermaid: Promise<DrawSource> | undefined
let wavedrom: Promise<DrawSource> | undefined
let next = 0

/** WaveDrom's renderer and a JSON5 parser, loaded once: the source is data, never code. */
function loadWaveDrom(): Promise<DrawSource> {
  wavedrom ??= Promise.all([
    import('wavedrom/render-any'),
    import('wavedrom/skins/default.js'),
    import('onml/stringify.js'),
    import('json5'),
  ]).then(([render, skin, onml, json5]) => {
    const renderAny = render.default
    const waveSkin = skin.default
    const stringify = onml.default
    const JSON5 = json5.default
    return async (source: string) => {
      const parsed = JSON5.parse(source)
      if (!parsed || typeof parsed !== 'object') throw new Error('Not a WaveDrom diagram')
      const drawing = renderAny(0, parsed, waveSkin)
      if (drawing[0] !== 'svg') throw new Error('Not a WaveDrom diagram')
      return stringify(drawing)
    }
  })
  return wavedrom
}

/** Mermaid itself, loaded and configured once. */
function loadMermaid(): Promise<DrawSource> {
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
  const draw: RenderDiagram =
    render ??
    (async (block) =>
      (await (block.lang === 'wavedrom' ? loadWaveDrom() : loadMermaid()))(block.source))
  for (const [key, block] of missing) {
    try {
      const svg = DOMPurify.sanitize(await draw(block), {
        USE_PROFILES: { svg: true, svgFilters: true },
      })
      diagrams.set(key, { svg })
    } catch (error) {
      diagrams.set(key, { error: error instanceof Error ? error.message : String(error) })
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
