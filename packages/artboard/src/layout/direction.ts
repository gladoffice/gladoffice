// SPDX-License-Identifier: Apache-2.0
// A document's writing direction for its layout (docs/spec/auto-layout.md, Principles 1): the
// language of its text, as the HTML export reads it, so the editor lays out a right-to-left
// page the way the export does.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { tableTexts } from '../utils/table'
import { documentLanguage } from '../template-rules/detect-lang.mjs'

/** the document's text, page by page, for its language */
export function documentText(doc: Pick<ArtboardDocument, 'pages'>): string {
  const out: string[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') out.push(el.text)
      if (el.type === 'form') out.push(el.label, el.value, el.placeholder, ...el.options)
      if (el.type === 'group') visit(el.children)
      if (el.type === 'table') visit(tableTexts(el))
    }
  }
  for (const p of doc.pages) visit(p.elements)
  return out.join('\n')
}

let last: { text: string; fallback: string; language: ReturnType<typeof documentLanguage> } | null =
  null

function detectedLanguage(doc: Pick<ArtboardDocument, 'pages'>, fallback: string) {
  const text = documentText(doc)
  if (last?.text !== text || last.fallback !== fallback)
    last = { text, fallback, language: documentLanguage(text, fallback) }
  return last.language
}

/** the document's language for spell check */
export function documentLang(
  doc: Pick<ArtboardDocument, 'pages' | 'site'>,
  fallback: string,
): string {
  return doc.site?.lang || detectedLanguage(doc, fallback).lang
}

/** whether the document's text is in a right-to-left language */
export function isRtlDocument(doc: Pick<ArtboardDocument, 'pages'>): boolean {
  return detectedLanguage(doc, 'en').dir === 'rtl'
}

/**
 * Side insets as drawn on the page (docs/spec/auto-layout.md, Data model): a padding's or a
 * margin's `l` is its inline start and `r` its inline end, so on a right-to-left page `l` is
 * the right side. Returns the physical insets (left, right) for the direction.
 */
export function physicalSides<T extends { l?: number; r?: number }>(i: T, rtl: boolean): T {
  if (!rtl) return i
  const out = { ...i }
  if ('r' in i) out.l = i.r
  else delete out.l
  if ('l' in i) out.r = i.l
  else delete out.r
  return out
}

type Sided = {
  layout?: { margin?: { l?: number; r?: number } }
  autoLayout?: { padding?: { l?: number; r?: number } }
}

function swapSpacing<T extends Sided>(o: T): T {
  const out = { ...o }
  if (o.layout?.margin) out.layout = { ...o.layout, margin: physicalSides(o.layout.margin, true) }
  if (o.autoLayout?.padding)
    out.autoLayout = { ...o.autoLayout, padding: physicalSides(o.autoLayout.padding, true) }
  return out
}

/**
 * The elements with every padding and margin (and their breakpoint overrides) as drawn on a
 * right-to-left page: start and end turned into right and left, for code that writes
 * physical CSS (`physicalSides`).
 */
export function physicalSpacing<T extends CanvasElement | Page>(el: T): T {
  const out = swapSpacing(el as T & Sided) as T & {
    responsive?: Record<string, Sided | undefined>
    children?: CanvasElement[]
  }
  const r = (el as { responsive?: Record<string, Sided | undefined> }).responsive
  if (r)
    out.responsive = Object.fromEntries(
      Object.entries(r).map(([k, v]) => [k, v ? swapSpacing(v) : v]),
    )
  if ('children' in el && el.type === 'group') out.children = el.children.map(physicalSpacing)
  if ('elements' in el) (out as unknown as Page).elements = el.elements.map(physicalSpacing)
  return out
}
