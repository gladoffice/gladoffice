// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import { isDeckFont } from './deck-fonts'
import type { CanvasElement, Page } from '../types'
import { HOSTED, type HostedFace, type HostedFaces } from './hosted'
import { textFamilies } from '../text/runs'
import { tableTexts } from '../utils/table'
import { hasOfficeFace, officeFaceRules } from './office'

/**
 * Lazy font loading from our own origin. The first use of a family fetches its face list
 * and adds one @font-face per file (split by unicode-range, so the browser downloads only
 * the files the text needs) to a single <style> element. The rules live in a stylesheet,
 * not the FontFace API, because image and PDF export embed fonts by reading
 * `document.styleSheets`.
 */

const requested = new Map<string, Promise<void>>()
let sheet: HTMLStyleElement | null = null

const urlTable = () => import('./urls')

/** Face list of a hosted family. */
export async function familyFaces(family: string): Promise<HostedFaces | null> {
  const info = HOSTED[family]
  if (!info) return null
  const { fontFileUrl } = await urlTable()
  const url = fontFileUrl(info.slug, 'faces.json')
  if (!url) return null
  try {
    const res = await fetch(url)
    return res.ok ? ((await res.json()) as HostedFaces) : null
  } catch {
    return null
  }
}

/** One @font-face rule; `src` is the file's URL in the place the rule is used. */
export function fontFaceRule(
  family: string,
  face: HostedFace,
  ranges: string[],
  src: string,
): string {
  const [lo, hi] = face.weight
  const range = face.r === undefined ? '' : `unicode-range:${ranges[face.r]};`
  return `@font-face{font-family:${JSON.stringify(family)};font-style:normal;font-weight:${lo === hi ? lo : `${lo} ${hi}`};font-display:swap;src:url(${JSON.stringify(src)}) format("woff2");${range}}`
}

async function load(family: string): Promise<void> {
  if (typeof document === 'undefined') return
  let rules: string
  if (HOSTED[family]) {
    const [faces, { fontFileUrl }] = await Promise.all([familyFaces(family), urlTable()])
    if (!faces) return
    const slug = HOSTED[family].slug
    rules = faces.faces
      .map((face) => {
        const url = fontFileUrl(slug, face.file)
        return url ? fontFaceRule(family, face, faces.ranges, url) : ''
      })
      .join('\n')
  } else rules = await officeFaceRules(family)
  if (rules) await addRules(rules)
}

/**
 * Rules that arrive together go into the stylesheet in one change per frame: every change
 * makes the page recompute its styles, and a scrolled font list loads many families.
 */
let pending: { rules: string[]; done: Promise<void> } | null = null
function addRules(rules: string): Promise<void> {
  if (pending) {
    pending.rules.push(rules)
    return pending.done
  }
  const batch: { rules: string[]; done: Promise<void> } = {
    rules: [rules],
    done: Promise.resolve(),
  }
  batch.done = new Promise((resolve) => {
    const flush = () => {
      pending = null
      if (!sheet?.isConnected) {
        sheet = document.createElement('style')
        sheet.dataset.gladofficeArtboardFonts = ''
        document.head.appendChild(sheet)
      }
      sheet.append(`${batch.rules.join('\n')}\n`)
      resolve()
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush)
    else queueMicrotask(flush)
  })
  pending = batch
  return batch.done
}

/**
 * Ensure a self-hosted family, or an Office family's metric-compatible face, is available
 * (other names are left to the system).
 */
export function ensureFont(family: string): Promise<void> {
  // a deck's own face wins over the app's
  if (!family || isDeckFont(family) || (!HOSTED[family] && !hasOfficeFace(family)))
    return Promise.resolve()
  let pending = requested.get(family)
  if (!pending) {
    pending = load(family).catch(() => {
      // offline or a stale build: try again on the next use
      requested.delete(family)
    })
    requested.set(family, pending)
  }
  return pending
}

/**
 * Load a family to preview its name in the font picker. Families shipped as whole
 * files (static CJK, megabytes each) are not previewed; their name shows in the UI font.
 */
export function ensurePreviewFont(family: string): void {
  if (HOSTED[family]?.whole) return
  void ensureFont(family)
}

/** Can the picker preview this family in its own face? */
export function previewable(family: string): boolean {
  return !!HOSTED[family] && !HOSTED[family].whole
}

/** Every font family the pages' text uses. */
export function documentFamilies(doc: { pages: Page[] }): Set<string> {
  const families = new Set<string>()
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') for (const f of textFamilies(el)) families.add(f)
      if (el.type === 'group') visit(el.children)
      if (el.type === 'table') visit(tableTexts(el))
      if (el.type === 'chart' && el.chart.fontFamily) families.add(el.chart.fontFamily)
    }
  }
  doc.pages.forEach((p) => visit(p.elements))
  return families
}

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'])

/**
 * The families the app draws with neither its own files nor a metric-compatible face:
 * the browser shows them in a similar font (the import report names them).
 */
export function unavailableFamilies(doc: { pages: Page[] }): string[] {
  return [...documentFamilies(doc)]
    .filter(
      (f) =>
        f && !isDeckFont(f) && !HOSTED[f] && !hasOfficeFace(f) && !GENERIC.has(f.toLowerCase()),
    )
    .sort((a, b) => a.localeCompare(b))
}

/** Walk pages and request every font they use. */
export function ensureDocumentFonts(doc: { pages: Page[] }): Promise<void> {
  return Promise.all([...documentFamilies(doc)].map(ensureFont)).then(() => undefined)
}

/** Resolve when the browser has loaded (or failed) currently-pending fonts. */
export function fontsSettled(): Promise<unknown> {
  return document.fonts.ready.catch(() => undefined)
}
