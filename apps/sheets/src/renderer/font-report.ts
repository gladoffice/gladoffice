// SPDX-License-Identifier: Apache-2.0
/**
 * The fonts a workbook's cells name that the grid draws in another face, for the shell's
 * font notice (docs/spec/fonts.md, Font substitution notice). Resolved against the grid's
 * alias table (cell-font-fallback.ts). Loaded after the workbook opened.
 */
import { probeDeviceFonts } from '@gladoffice/fonts/device'
import {
  fontSubstitutions,
  ownFaces,
  replacedFonts,
  replacedFontsList,
  type FontSubstitution,
} from '@gladoffice/fonts/substitution'
import { DEFAULT_FONT_EMBED_SETTING, type FontEmbedState } from '@gladoffice/platform/font-embed'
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

/**
 * The cell fonts as the shell's font list, each with the face the alias table draws it
 * with, so Save As can name the fonts that will be replaced (docs/spec/font-embedding.md,
 * 10). A workbook embeds no fonts: the setting is the default one.
 */
export async function cellFontState(families: Iterable<string>): Promise<FontEmbedState> {
  const names = [...new Set([...families].map((f) => f.trim()).filter(Boolean))]
  const [{ fontEmbedRows }, faces] = await Promise.all([
    import('@gladoffice/fonts/embed'),
    aliasFaces(names),
  ])
  const rows = await fontEmbedRows(names.map((family) => ({ family, text: {} })))
  return {
    rows: rows.map((row) => {
      const standIn = faces.get(row.family.toLowerCase())
      return standIn ? { ...row, standIn } : row
    }),
    setting: { ...DEFAULT_FONT_EMBED_SETTING },
  }
}

/**
 * Whether the user's Export PDF or HTML goes on: true at once when every cell font draws
 * itself, else the answer to the list of fonts that will be replaced (font-embedding.md,
 * 10). The PDF writer needs each font's bytes (`unreadable`), so an installed font the
 * browser will not hand over is replaced there too. A check that fails never stops the
 * export.
 */
export async function confirmReplacedCellFonts(
  families: Iterable<string>,
  ask: (fonts: string, families: string[]) => Promise<boolean>,
  similar: string,
  unreadable = true,
): Promise<boolean> {
  let fonts: string
  let replaced: string[]
  try {
    const { rows } = await cellFontState(families)
    const found = replacedFonts(rows, { unreadable })
    fonts = replacedFontsList(found, similar)
    replaced = found.map((font) => font.family)
  } catch {
    return true
  }
  return !fonts || ask(fonts, replaced)
}
