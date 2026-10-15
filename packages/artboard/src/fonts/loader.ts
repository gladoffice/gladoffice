// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import {
  HOSTED,
  declareFontFaces,
  ensureFont as ensureGladOfficeFont,
  grantedDeviceFonts,
  probeDeviceFonts,
} from '@gladoffice/fonts'
import { fallbackFamilies } from '@gladoffice/fonts/fallback'
import { isDeckFont } from './deck-fonts'
import type { CanvasElement, Page, TextElement } from '../types'
import { allRuns, resolveStyle, textFamilies } from '../text/runs'
import { tableTexts } from '../utils/table'
import { hasOfficeFace, officeFaceRules } from './office'

/**
 * The fonts a design draws with: a deck's own faces (deck-fonts.ts) win, then the GladOffice
 * fonts (@gladoffice/fonts), then the device's own faces, then the metric-compatible faces
 * of Office families that are not installed (office.ts), declared in the same
 * stylesheet. Other names are left to the system.
 */

const officeRequested = new Map<string, Promise<void>>()

/** Ensure an GladOffice family, or an Office family's metric-compatible face, is available. */
export function ensureFont(family: string): Promise<void> {
  if (!family || isDeckFont(family)) return Promise.resolve()
  if (HOSTED[family]) return ensureGladOfficeFont(family)
  if (!hasOfficeFace(family)) return Promise.resolve()
  let pending = officeRequested.get(family)
  if (!pending) {
    // an installed Office family draws in its own face (docs/spec/fonts.md)
    pending = probeDeviceFonts([family])
      .then(async ([installed]) => {
        if (!installed) await declareFontFaces(await officeFaceRules(family))
      })
      .catch(() => {
        // offline or a stale build: try again on the next use
        officeRequested.delete(family)
      })
    officeRequested.set(family, pending)
  }
  return pending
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

/**
 * The script fallbacks a text box's runs need: GladOffice fonts that draw the scripts its
 * own families lack (docs/spec/fonts.md, Script fallback). Not fonts the user chose.
 */
export function textFallbacks(el: TextElement): string[] {
  const out = new Set<string>()
  for (const run of allRuns(el))
    for (const f of fallbackFamilies(resolveStyle(el, run).fontFamily, run.text)) out.add(f)
  return [...out]
}

/** The script fallbacks the pages' text needs (`textFallbacks`). */
export function documentFallbacks(doc: { pages: Page[] }): Set<string> {
  const out = new Set<string>()
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') for (const f of textFallbacks(el)) out.add(f)
      if (el.type === 'group') visit(el.children)
      if (el.type === 'table') visit(tableTexts(el))
    }
  }
  doc.pages.forEach((p) => visit(p.elements))
  return out
}

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'])

/** A CSS generic family: the browser's choice, never a font a document names. */
export const isGenericFamily = (family: string): boolean => GENERIC.has(family.toLowerCase())

/**
 * The families nothing on this machine draws: not a deck's own font, an GladOffice font, a
 * metric-compatible face, nor installed (probed without a prompt, or listed once Local
 * Font Access is granted). The browser shows them in a similar font; the import report
 * names them.
 */
export async function unavailableFamilies(doc: { pages: Page[] }): Promise<string[]> {
  const names = [...documentFamilies(doc)].filter(
    (f) => f && !isDeckFont(f) && !HOSTED[f] && !hasOfficeFace(f) && !isGenericFamily(f),
  )
  if (!names.length) return []
  const [probed, granted] = await Promise.all([probeDeviceFonts(names), grantedDeviceFonts()])
  const installed = new Set(
    [...probed, ...(granted ?? []).map((f) => f.family)].map((f) => f.toLowerCase()),
  )
  return names.filter((f) => !installed.has(f.toLowerCase())).sort((a, b) => a.localeCompare(b))
}

/** Walk pages and request every font they use, and the script fallbacks their text needs. */
export function ensureDocumentFonts(doc: { pages: Page[] }): Promise<void> {
  const families = new Set([...documentFamilies(doc), ...documentFallbacks(doc)])
  return Promise.all([...families].map(ensureFont)).then(() => undefined)
}

/** Resolve when the browser has loaded (or failed) currently-pending fonts. */
export function fontsSettled(): Promise<unknown> {
  return document.fonts.ready.catch(() => undefined)
}
