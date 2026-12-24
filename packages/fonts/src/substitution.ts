// SPDX-License-Identifier: Apache-2.0
import type { FontSubstitution } from '@gladoffice/platform'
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
