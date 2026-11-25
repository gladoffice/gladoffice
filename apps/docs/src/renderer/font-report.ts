// SPDX-License-Identifier: Apache-2.0
/**
 * The fonts an opened document draws in another face, for the shell's font notice
 * (docs/spec/fonts.md, Font substitution notice). Loaded after the document opened.
 */
import type { FontSubstitution as MissingFont } from '@gladoffice/docs-core/font-check'
import { fontSubstitutions, type FontSubstitution } from '@gladoffice/fonts/substitution'

/** `missing`: the families the canvas cannot resolve, each with the face its chain finds. */
export function docFontReport(missing: readonly MissingFont[]): FontSubstitution[] {
  const faces = new Map(missing.map((m) => [m.name.trim(), m.substitute]))
  return fontSubstitutions(faces.keys(), { own: () => false, fallback: (f) => faces.get(f) })
}
