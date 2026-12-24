// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Moved from apps/pdf/src/engine/text/util/localFonts.ts and generalized for every editor.
import { familySpellings } from '@gladoffice/ui/font-list'

/**
 * Fonts installed on the user's machine (docs/spec/fonts.md, Two groups).
 *
 * - Without permission: a fixed list of common families is probed with
 *   `new FontFace(name, 'local("name")')`, in every browser.
 * - With Local Font Access (Chromium): `queryLocalFonts()` lists every installed face. It is
 *   called only from an explicit request (the picker's "Show all fonts on this device"
 *   click); a success is kept for the session, a denial is not, so the next click asks
 *   again. Callers that must never prompt use `grantedDeviceFonts`.
 */

export interface DeviceFont {
  family: string
  fullName: string
  style: string
  postscriptName: string
}

export interface DeviceFontFamily {
  family: string
  styles: string[]
}

type QueryLocalFonts = () => Promise<unknown[]>

function localFontQuery(): QueryLocalFonts | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { queryLocalFonts?: QueryLocalFonts }
  if (typeof w.queryLocalFonts !== 'function') return null
  // bound: Chrome throws "Illegal invocation" when the method is detached
  return w.queryLocalFonts.bind(w)
}

/** Whether this browser can list every installed font (feature detection, no prompt). */
export function canListAllDeviceFonts(): boolean {
  return localFontQuery() !== null
}

// ── the probe

const probes = new Map<string, Promise<boolean>>()

/** Whether a font by this name (family, full or PostScript name) is installed. */
function installed(name: string, Face: typeof FontFace): Promise<boolean> {
  let probe = probes.get(name)
  if (!probe) {
    probe = new Face('__gladoffice-device-probe', `local(${JSON.stringify(name)})`).load().then(
      () => true,
      () => false,
    )
    probes.set(name, probe)
  }
  return probe
}

/**
 * The families of `candidates` installed on this machine, in the candidates' order,
 * found without a permission prompt. `local()` matches a face's full or PostScript name,
 * so every known spelling of a family is tried.
 */
export async function probeDeviceFonts(
  candidates: readonly string[],
  Face: typeof FontFace | undefined = globalThis.FontFace,
): Promise<string[]> {
  if (!Face) return []
  const found = await Promise.all(
    candidates.map(async (family) => {
      const hits = await Promise.all(familySpellings(family).map((n) => installed(n, Face)))
      return hits.some(Boolean)
    }),
  )
  return candidates.filter((_, i) => found[i])
}

// ── the enumeration

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function toDeviceFont(face: unknown): DeviceFont | null {
  if (!face || typeof face !== 'object') return null
  const data = face as Record<string, unknown>
  const family = readString(data.family)
  if (!family) return null
  return {
    family,
    fullName: readString(data.fullName) || family,
    style: readString(data.style),
    postscriptName: readString(data.postscriptName),
  }
}

/** The browser's `FontData` behind each listed face: only it can read the file. */
const sources = new WeakMap<DeviceFont, unknown>()
let listed: DeviceFont[] | null = null
let listing: Promise<DeviceFont[] | null> | null = null
const listeners = new Set<() => void>()

async function query(): Promise<DeviceFont[] | null> {
  const run = localFontQuery()
  if (!run) return null
  try {
    const faces = await run()
    if (!Array.isArray(faces)) return null
    const fonts: DeviceFont[] = []
    for (const face of faces) {
      const font = toDeviceFont(face)
      if (!font) continue
      sources.set(font, face)
      fonts.push(font)
    }
    listed = fonts
    for (const listener of [...listeners]) listener()
    return fonts
  } catch {
    // SecurityError, NotAllowedError, a dismissed prompt: no list this time
    return null
  }
}

/**
 * Every installed face, or null (no Local Font Access, or the user said no). Call it
 * only from the user's own request: it may show the browser's permission prompt.
 * Concurrent calls share one query; a denial is not kept.
 */
export function listAllDeviceFonts(): Promise<DeviceFont[] | null> {
  if (listed) return Promise.resolve(listed)
  listing ??= query().finally(() => (listing = null))
  return listing
}

/**
 * The installed faces when the user has already granted access (now or in an earlier
 * session), else null. Never prompts.
 */
export async function grantedDeviceFonts(): Promise<DeviceFont[] | null> {
  if (listed) return listed
  if (!localFontQuery()) return null
  try {
    const status = await navigator.permissions.query({
      name: 'local-fonts' as PermissionName,
    })
    return status.state === 'granted' ? listAllDeviceFonts() : null
  } catch {
    return null
  }
}

/** The faces an earlier enumeration found, or null. Never prompts, never waits. */
export function deviceFonts(): DeviceFont[] | null {
  return listed
}

/** Called once an enumeration succeeds. */
export function onDeviceFonts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

let familyLoad: Promise<readonly string[]> | null = null

/**
 * Every installed family name, sorted (empty when there is no list): the enumeration as
 * names. Call it from the user's request, like `listAllDeviceFonts`.
 */
export function loadDeviceFamilies(): Promise<readonly string[]> {
  if (listed) return Promise.resolve(cachedDeviceFamilies())
  familyLoad ??= listAllDeviceFonts().then(() => {
    familyLoad = null
    return cachedDeviceFamilies()
  })
  return familyLoad
}

/** The family names an earlier enumeration found (empty before one succeeds). */
export function cachedDeviceFamilies(): readonly string[] {
  return listed ? groupByFamily(listed).map((f) => f.family) : []
}

/** Forget the probe and the enumeration (tests). */
export function resetDeviceFonts(): void {
  probes.clear()
  listed = null
  listing = null
  familyLoad = null
}

// ── faces and their files

function compareNames(a: string, b: string): number {
  const lang = globalThis.document?.documentElement.lang || 'en'
  return a.localeCompare(b, lang, { sensitivity: 'base' })
}

/** Collapse the face list into families with styles, sorted and de-duplicated. */
export function groupByFamily(fonts: DeviceFont[]): DeviceFontFamily[] {
  const byFamily = new Map<string, DeviceFontFamily>()
  for (const font of fonts) {
    if (!font.family) continue
    const key = font.family.toLowerCase()
    let entry = byFamily.get(key)
    if (!entry) {
      entry = { family: font.family, styles: [] }
      byFamily.set(key, entry)
    }
    const style = font.style
    if (!style) continue
    const seen = entry.styles.some((s) => s.toLowerCase() === style.toLowerCase())
    if (!seen) entry.styles.push(style)
  }
  const families = [...byFamily.values()]
  for (const entry of families) entry.styles.sort(compareNames)
  families.sort((a, b) => compareNames(a.family, b.family))
  return families
}

/** Case/separator-insensitive key, so "Segoe-UI" and "Segoe UI" are one name. */
export function normaliseName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
}

export interface RequestedFace {
  family: string
  bold: boolean
  italic: boolean
}

/**
 * Split a picker value into family plus style axes, so "Segoe UI Bold" finds "Segoe UI".
 * A bare name yields the upright regular cut.
 */
export function splitRequested(requested: string): RequestedFace {
  const spaced = requested.trim().replace(/[_-]+/g, ' ')
  const bold = /\bbold\b/i.test(spaced)
  const italic = /\b(italic|oblique)\b/i.test(spaced)
  const family = spaced
    .replace(/\b(bold|italic|oblique|regular|book|normal|roman)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { family: family || spaced, bold, italic }
}

/**
 * The style words of a face. The family is excluded on purpose so a face of the family
 * "Arial Black" is not read as a bold cut.
 */
function faceStyleText(font: DeviceFont): string {
  if (font.style) return font.style.toLowerCase()
  const dash = font.postscriptName.indexOf('-')
  return dash >= 0 ? font.postscriptName.slice(dash + 1).toLowerCase() : ''
}

/**
 * The style axes an installed face actually carries: tells "this family really has an
 * italic cut" from "the picker returned the upright cut because there was nothing else".
 */
export function faceStyleFlags(font: DeviceFont): { bold: boolean; italic: boolean } {
  const style = faceStyleText(font)
  return {
    bold: /bold|black|heavy|semib|demi/.test(style),
    // a family NAMED "Foo Italic" carries the axis even if its style says "Regular"
    italic: /italic|oblique/.test(`${style} ${font.family.toLowerCase()}`),
  }
}

function scoreFace(font: DeviceFont, wantBold: boolean, wantItalic: boolean): number {
  const style = faceStyleText(font)
  const bold = /bold|black|heavy|semib|demi/.test(style)
  const italic = /italic|oblique/.test(style)
  let score = 0
  if (bold === wantBold) score += 4
  if (italic === wantItalic) score += 4
  if (/^(regular|book|normal|roman)?$/.test(style)) score += 2
  // tie-break towards the plainer cut: "Light Condensed" also matches an upright
  // non-bold request, but "Regular" is what the user meant
  return score - Math.min(style.length, 32) / 100
}

/**
 * The installed face best answering a family name, or null. An exact family hit wins,
 * so "Arial Black" is not read as a bold cut of "Arial".
 */
export function pickLocalFontFace(fonts: DeviceFont[], requested: string): DeviceFont | null {
  const wanted = splitRequested(requested)
  const exact = fonts.filter((font) => normaliseName(font.family) === normaliseName(requested))
  const group =
    exact.length > 0
      ? exact
      : fonts.filter((font) => normaliseName(font.family) === normaliseName(wanted.family))
  if (group.length === 0) return null
  const wantBold = exact.length > 0 ? false : wanted.bold
  const wantItalic = exact.length > 0 ? false : wanted.italic
  let best: DeviceFont | null = null
  let bestScore = Number.NEGATIVE_INFINITY
  for (const font of group) {
    const score = scoreFace(font, wantBold, wantItalic)
    if (score > bestScore) {
      best = font
      bestScore = score
    }
  }
  return best
}

/**
 * The file behind a listed face (`FontData.blob()`): a single font, or the whole
 * collection a `.ttc` face lives in. Null when it cannot be read.
 */
export async function deviceFontFile(font: DeviceFont): Promise<Uint8Array | null> {
  const source = sources.get(font) as { blob?: () => Promise<Blob> } | undefined
  if (typeof source?.blob !== 'function') return null
  try {
    const bytes = new Uint8Array(await (await source.blob()).arrayBuffer())
    return bytes.length > 0 ? bytes : null
  } catch {
    return null
  }
}
