// SPDX-License-Identifier: Apache-2.0
/**
 * The fonts a workbook's cells name that the grid draws in another face, for the shell's
 * font notice (docs/spec/fonts.md, Font substitution notice). Resolved against the grid's
 * alias table (cell-font-fallback.ts). Loaded after the workbook opened.
 */
import { probeDeviceFonts } from '@gladoffice/fonts/device'
import { fontSubstitutions, ownFaces, type FontSubstitution } from '@gladoffice/fonts/substitution'
import { CELL_FONT_ALIASES } from './cell-font-fallback'

/** Raw `src` tokens (a bundled file's `url(…)`) are not local face names. */
const isLocal = (source: string) => !source.includes('(')

/**
 * The face the alias table draws each family with here: the first of its stand-ins that
 * is installed, else the face the app bundles for it (Carlito).
 */
async function aliasFaces(families: readonly string[]): Promise<Map<string, string>> {
  const wanted = new Set(families.map((f) => f.toLowerCase()))
  const aliases = CELL_FONT_ALIASES.filter((a) => wanted.has(a.family.toLowerCase()))
  const locals = [...new Set(aliases.flatMap((a) => a.regular.filter(isLocal)))]
  const installed = new Set(locals.length ? await probeDeviceFonts(locals) : [])
  const faces = new Map<string, string>()
  for (const alias of aliases) {
    const names = alias.regular.filter(isLocal)
    const bundled = alias.regular.some((s) => !isLocal(s)) ? names[0] : undefined
    const face = names.find((n) => installed.has(n)) ?? bundled
    if (face) faces.set(alias.family.toLowerCase(), face)
  }
  return faces
}

/** The substitutions for the families the workbook's cells name. */
export async function cellFontReport(families: Iterable<string>): Promise<FontSubstitution[]> {
  const names = [...new Set([...families].map((f) => f.trim()).filter(Boolean))]
  if (!names.length) return []
  const [own, faces] = await Promise.all([ownFaces(names), aliasFaces(names)])
  return fontSubstitutions(names, { own, fallback: (f) => faces.get(f.toLowerCase()) })
}
