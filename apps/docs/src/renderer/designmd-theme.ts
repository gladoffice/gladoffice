// SPDX-License-Identifier: Apache-2.0
// Design tab › Themes › Import DESIGN.md… (docs/spec/stylepick.md 8.1, Importing a DESIGN.md as
// a theme): a project's DESIGN.md as the document theme, its colours and fonts saved in the
// docx theme part like a built-in theme, and the sizes of Heading 1–4 and Normal when the file
// has a type scale. The parser is stylepick's, loaded only on this command.
import { HOSTED } from '@gladoffice/fonts'
import type { StyleUpsert, ThemeColors, ThemeFonts } from '@gladoffice/docx-engine'
import type { StyleMap } from '@gladoffice/docx-engine'
import { defaultParagraphStyleId, headingStyleId } from './style-gallery'

export interface DesignMdDocTheme {
  /** the system's name, from the file's first heading */
  name: string
  fonts: ThemeFonts
  colors: ThemeColors
  /** Heading 1–4 and Normal at the file's sizes */
  styles: StyleUpsert[]
  /** families the file names that we do not serve, and the family kept */
  missing: { family: string; kept: string }[]
}

const norm = (family: string) => family.toLowerCase().replace(/[\s_-]+/g, '')
let served: Map<string, string> | undefined
const servedFamily = (family: string) =>
  (served ??= new Map(
    Object.entries(HOSTED)
      .filter(([, h]) => !h.math)
      .map(([f]) => [norm(f), f]),
  )).get(norm(family))

/**
 * The document theme of a DESIGN.md over the current theme fonts; rejects with an error
 * whose `code` is `no-tokens` for a file without colour tokens.
 */
export async function designMdDocTheme(
  markdown: string,
  current: ThemeFonts | null,
  styles?: StyleMap,
): Promise<DesignMdDocTheme> {
  const { docTheme, parseDesignMd } = await import('@gladoffice/stylepick/designmd')
  const theme = parseDesignMd(markdown)
  const missing: DesignMdDocTheme['missing'] = []
  const font = (named: string | undefined, kept: string) => {
    const family = named ? servedFamily(named) : undefined
    if (named && !family) missing.push({ family: named, kept })
    return family ?? kept
  }
  const base: ThemeFonts = current ?? { major: 'Calibri Light', minor: 'Calibri' }
  const major = font(theme.fonts.heading, base.major)
  const minor = font(theme.fonts.body, base.minor)
  const values = docTheme(theme, { major, minor })
  const name = theme.name ?? 'DESIGN.md'
  const sizes = values.sizes ?? {}
  const upserts: StyleUpsert[] = []
  for (const level of [1, 2, 3, 4] as const) {
    const pt = sizes[`h${level}`]
    if (pt === undefined) continue
    const styleId = headingStyleId(styles, level) ?? `Heading${level}`
    upserts.push({
      styleId,
      ...(styles?.has(styleId)
        ? {}
        : { name: `heading ${level}`, builtIn: true, basedOn: 'Normal' }),
      rPr: { sizeHalfPoints: Math.round(pt * 2) },
    })
  }
  if (sizes.body !== undefined)
    upserts.push({
      styleId: defaultParagraphStyleId(styles) ?? 'Normal',
      rPr: { sizeHalfPoints: Math.round(sizes.body * 2) },
    })
  return {
    name,
    fonts: { ...base, major, minor },
    colors: { name, ...values.colors },
    styles: upserts,
    missing,
  }
}

/** whether an error is a DESIGN.md without colour tokens */
export const noTokens = (error: unknown): boolean =>
  !!error && typeof error === 'object' && (error as { code?: unknown }).code === 'no-tokens'
