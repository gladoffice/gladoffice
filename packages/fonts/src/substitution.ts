// SPDX-License-Identifier: Apache-2.0
import type { FontSubstitution } from '@gladoffice/platform'
import type { EmbedFontRow, ReplacedFont } from '@gladoffice/platform/font-embed'
import { metricCompatible } from './metric-compatible'

/**
 * What draws a family here (docs/spec/fonts.md, Font substitution notice): its own face, a
 * metric-compatible face (same widths), or another face (a different look). One resolver
 * for every editor's font notice and for embedding fonts. Load it after a document opens;
 * the catalogue and the device probe load only with `ownFaces`, so the shell's notice
 * takes the rest without them.
 */

export type { FontSubstitution }

/** What an editor knows about the faces it draws with. */
export interface FontsHere {
  /** drawn with its own face: a GladOffice font, an installed one, the document's own */
  own(family: string): boolean
  /** the face an editor draws an otherwise missing family with; none: the browser picks */
  fallback?(family: string): string | null | undefined
}

const GENERIC =
  /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|fangsong|ui-serif|ui-sans-serif|ui-monospace|ui-rounded)$/i

/** The face that draws `family` instead of its own, or null when it draws itself. */
export function substituteFor(family: string, here: FontsHere): FontSubstitution | null {
  const name = family.trim()
  if (!name || GENERIC.test(name) || here.own(name)) return null
  const metric = metricCompatible(name)
  if (metric) return { family: name, face: metric, sameWidths: true }
  return { family: name, face: here.fallback?.(name) ?? null, sameWidths: false }
}

/** Each substituted family once: the different looks first, then the same widths, by name. */
export function fontSubstitutions(families: Iterable<string>, here: FontsHere): FontSubstitution[] {
  const seen = new Map<string, FontSubstitution>()
  for (const family of families) {
    const key = family.trim().toLowerCase()
    if (seen.has(key)) continue
    const substitution = substituteFor(family, here)
    if (substitution) seen.set(key, substitution)
  }
  return [...seen.values()].sort(
    (a, b) => Number(a.sameWidths) - Number(b.sameWidths) || a.family.localeCompare(b.family, 'en'),
  )
}

/**
 * The families a save or export writes that are drawn here in another look
 * (docs/spec/font-embedding.md, section 10): `missing`, and Office families whose stand-in
 * has other widths. Metric-compatible and installed families keep their look.
 */
export function replacedFonts(
  rows: readonly EmbedFontRow[],
  /** the writer needs the font's bytes: an installed font it cannot read is replaced too */
  { unreadable = false } = {},
): ReplacedFont[] {
  const replaced = (row: EmbedFontRow) => {
    if (row.status === 'missing') return true
    const other = !metricCompatible(row.family.trim())
    if (row.status === 'metric-only') return other
    return unreadable && other && (row.status === 'no-access' || row.status === 'no-browser-access')
  }
  return rows.filter(replaced).map((row) => ({ family: row.family, face: row.standIn ?? null }))
}

/**
 * The formats whose writer draws the text or carries its font files, so a font missing here
 * changes the file (section 10): pictures, PDF, video, SVG, HTML and EPUB. Documents (docx, pptx,
 * xlsx, .glad, Markdown, CSV…) keep the font's name and ask nothing.
 */
const DRAWS_TEXT = new Set(
  'pdf png jpg jpeg webp gif apng svg html htm epub mp4 webm mov video handouts images'.split(' '),
)

export const drawsText = (format: string | undefined): boolean =>
  !!format && DRAWS_TEXT.has(format.toLowerCase())

/** "Foo Sans → Noto Serif, Bar → a similar font": `similar` names a face the browser picks. */
export function replacedFontsList(fonts: readonly ReplacedFont[], similar: string): string {
  return fonts.map((font) => `${font.family} → ${font.face ?? similar}`).join(', ')
}

/** The notice shows only for a different look; metric-compatible faces keep the layout. */
export function needsFontNotice(fonts: readonly FontSubstitution[]): boolean {
  return fonts.some((f) => !f.sameWidths)
}

/** What a dismissal remembers: the different-look families, so a new one shows again. */
export function fontNoticeKey(fonts: readonly FontSubstitution[]): string {
  return [...new Set(fonts.filter((f) => !f.sameWidths).map((f) => f.family.toLowerCase()))]
    .sort()
    .join('\n')
}

/**
 * Which of `families` draw in their own face: a GladOffice font, an installed one (probed
 * without a prompt, or listed once Local Font Access is granted), or one `alsoOwn` says
 * the document brings itself.
 */
export async function ownFaces(
  families: Iterable<string>,
  alsoOwn: (family: string) => boolean = () => false,
): Promise<(family: string) => boolean> {
  const [{ HOSTED }, { grantedDeviceFonts, probeDeviceFonts }] = await Promise.all([
    import('./hosted'),
    import('./device'),
  ])
  const probe = [...new Set(families)].filter((f) => f && !HOSTED[f] && !alsoOwn(f))
  const [probed, granted] = probe.length
    ? await Promise.all([probeDeviceFonts(probe), grantedDeviceFonts()])
    : [[], null]
  const installed = new Set(
    [...probed, ...(granted ?? []).map((f) => f.family)].map((f) => f.toLowerCase()),
  )
  return (family) => !!HOSTED[family] || alsoOwn(family) || installed.has(family.toLowerCase())
}
