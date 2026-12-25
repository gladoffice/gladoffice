// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Moved from the artboard.
import { fetchLive } from '@gladoffice/platform/fetch-live'
import { fontFaceRule } from './face-rule'
import { HOSTED, type HostedFace, type HostedFaces } from './hosted'
import { fontFileUrl } from './urls'

/**
 * Lazy loading of the GladOffice fonts from our own domain (`fontFileUrl`: the font site
 * or the build's own fonts/ folder; docs/spec/architecture.md, Fonts site). The first use of a family
 * fetches its face list and declares one @font-face per file (split by unicode-range)
 * in <style> elements; the browser's font loading API (`document.fonts.load`)
 * then fetches only the files the text needs. The rules live in a stylesheet, not in
 * FontFace objects, because the exports read `document.styleSheets` to inline fonts (PNG,
 * the PDF page picture, the presenter's audience window). The URLs are our own files,
 * never blob URLs (the desktop CSP has no `blob:` in `font-src`).
 */

export { fontFaceRule }

/** Face list of a GladOffice family. */
export async function familyFaces(family: string): Promise<HostedFaces | null> {
  const info = HOSTED[family]
  if (!info) return null
  try {
    const res = await fetchLive(fontFileUrl(info.slug, 'faces.json'))
    return res.ok ? ((await res.json()) as HostedFaces) : null
  } catch {
    return null
  }
}

/**
 * The faces a weight renders with, chosen as CSS font matching does: the style first
 * (italic faces for italic text when the family has them, else the upright ones), then
 * the faces covering the weight, else for 400–500 the next heavier weight up to 500, then
 * lighter ones; below 400 the lighter ones first, above 500 the heavier ones first.
 */
export function facesForWeight(all: HostedFace[], weight: number, italic = false): HostedFace[] {
  const styled = all.filter((f) => !!f.italic === italic)
  const faces = styled.length ? styled : all.filter((f) => !f.italic)
  const covering = faces.filter((f) => f.weight[0] <= weight && weight <= f.weight[1])
  if (covering.length) return covering
  const lighter = faces.map((f) => f.weight[1]).filter((w) => w < weight)
  const heavier = faces.map((f) => f.weight[0]).filter((w) => w > weight)
  const down = lighter.length ? Math.max(...lighter) : undefined
  const up = heavier.length ? Math.min(...heavier) : undefined
  const pick =
    weight >= 400 && weight <= 500
      ? up !== undefined && up <= 500
        ? up
        : (down ?? up)
      : weight < 400
        ? (down ?? up)
        : (up ?? down)
  return faces.filter((f) => f.weight[0] <= pick! && pick! <= f.weight[1])
}

/** A unicode-range value as a test: does it cover this code point? */
export function inRange(range: string): (codePoint: number) => boolean {
  const spans = unicodeSpans(range)
  return (codePoint) => spans.some(([lo, hi]) => codePoint >= lo && codePoint <= hi)
}

/** A unicode-range value as its [first, last] code points. */
function unicodeSpans(range: string): [number, number][] {
  return range.split(',').map((part): [number, number] => {
    const [a = '', b] = part.trim().replace(/^U\+/i, '').split('-')
    if (a.includes('?'))
      return [parseInt(a.replace(/\?/g, '0'), 16), parseInt(a.replace(/\?/g, 'F'), 16)]
    return [parseInt(a, 16), parseInt(b ?? a, 16)]
  })
}

/** The code points two unicode-range values share, as one; '' when none. */
export function intersectRanges(a: string, b: string): string {
  const hex = (n: number) => n.toString(16)
  const out: string[] = []
  for (const [lo1, hi1] of unicodeSpans(a))
    for (const [lo2, hi2] of unicodeSpans(b)) {
      const lo = Math.max(lo1, lo2)
      const hi = Math.min(hi1, hi2)
      if (lo <= hi) out.push(`U+${hex(lo)}${hi > lo ? `-${hex(hi)}` : ''}`)
    }
  return out.join(',')
}

/**
 * Rules that arrive together go into one new stylesheet per frame. Changing an existing
 * style element reparses its rules and replaces its font faces, forcing earlier text
 * through layout again. In Chromium each new stylesheet of faces lays out the whole page
 * again too, so a batch also waits a few frames for the face lists still on their way
 * (families asked for together are declared together).
 */
let pending: { rules: string[]; done: Promise<void> } | null = null
/** face lists being fetched (`declare`) */
let fetching = 0
/** at most this many frames a batch waits for them */
const WAIT_FRAMES = 6

/** Add @font-face rules without replacing earlier faces (resolves once declared). */
export function declareFontFaces(rules: string): Promise<void> {
  if (typeof document === 'undefined' || !rules) return Promise.resolve()
  if (pending) {
    pending.rules.push(rules)
    return pending.done
  }
  const batch: { rules: string[]; done: Promise<void> } = {
    rules: [rules],
    done: Promise.resolve(),
  }
  batch.done = new Promise((resolve) => {
    const frames = typeof requestAnimationFrame === 'function'
    let waited = 0
    const flush = () => {
      if (frames && fetching > 0 && ++waited < WAIT_FRAMES) {
        requestAnimationFrame(flush)
        return
      }
      pending = null
      const sheet = document.createElement('style')
      sheet.dataset.gladofficeFonts = ''
      sheet.textContent = `${batch.rules.join('\n')}\n`
      document.head.appendChild(sheet)
      resolve()
    }
    if (frames) requestAnimationFrame(flush)
    else queueMicrotask(flush)
  })
  pending = batch
  return batch.done
}

async function declare(family: string): Promise<void> {
  if (typeof document === 'undefined') return
  fetching++
  let faces: HostedFaces | null
  try {
    faces = await familyFaces(family)
  } finally {
    fetching--
  }
  if (!faces) throw new Error(`No faces for ${family}`)
  const slug = HOSTED[family]!.slug
  const rules = faces.faces
    .map((face) => fontFaceRule(family, face, faces.ranges, fontFileUrl(slug, face.file)))
    .join('\n')
  await declareFontFaces(rules)
}

const declared = new Map<string, Promise<void>>()

/**
 * Make a GladOffice family ready to draw (other names are left alone). The first call
 * declares its faces; the browser then downloads each file when text needs it. Given a
 * weight or text, it also waits until the files that text needs at that weight have
 * loaded (only those: a Cyrillic word never fetches the Greek file).
 */
export async function ensureFont(
  family: string,
  weight?: number,
  text?: string,
  italic = false,
): Promise<void> {
  if (!HOSTED[family]) return
  let declaring = declared.get(family)
  if (!declaring) {
    declaring = declare(family).catch(() => {
      // offline or a stale build: try again on the next use
      declared.delete(family)
    })
    declared.set(family, declaring)
  }
  await declaring
  if (weight === undefined && text === undefined) return
  try {
    await document.fonts?.load(
      `${italic ? 'italic ' : ''}${weight ?? 400} 16px ${JSON.stringify(family)}`,
      text,
    )
  } catch {
    // a file that fails to load draws in the fallback font, as CSS would
  }
}

/** Can the picker preview this family in its own face? Not families shipped whole. */
export function previewable(family: string): boolean {
  return !!HOSTED[family] && !HOSTED[family].whole
}

/**
 * Load a family to preview its name in a font picker. Families shipped as whole files
 * (when Google supplies no slices) are not previewed; their name shows in the UI font.
 */
export function ensurePreviewFont(family: string): void {
  if (previewable(family)) void ensureFont(family)
}
