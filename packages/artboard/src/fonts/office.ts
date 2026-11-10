// SPDX-License-Identifier: Apache-2.0
/**
 * Office fonts the app does not ship, drawn with metric-compatible faces from our own
 * origin (docs/spec/parity/slides-replacement.md, row 47): Calibri with Carlito, Cambria
 * with Caladea, Arial with Liberation Sans, Times New Roman with Liberation Serif,
 * Courier New with Liberation Mono. Each face has the same advance widths, so text
 * wraps where PowerPoint wraps it. The rules carry the Office name, so documents keep
 * it, and image and PDF export embed the face like any other.
 */

/** Office names (lower case) → the family whose files draw them. */
const ALIASES: Record<string, 'carlito' | 'caladea' | 'sans' | 'serif' | 'mono'> = {
  calibri: 'carlito',
  'calibri light': 'carlito',
  cambria: 'caladea',
  arial: 'sans',
  helvetica: 'sans',
  'times new roman': 'serif',
  times: 'serif',
  'courier new': 'mono',
  courier: 'mono',
}

/** Whether the family is drawn with a metric-compatible face. */
export function hasOfficeFace(family: string): boolean {
  return family.toLowerCase() in ALIASES
}

/** The metric-compatible face family that draws an Office family, if any. */
export function officeFamily(family: string): (typeof ALIASES)[string] | undefined {
  return ALIASES[family.toLowerCase()]
}

/** @font-face rules for an Office family (empty when it is not one). */
export async function officeFaceRules(family: string): Promise<string> {
  const key = ALIASES[family.toLowerCase()]
  if (!key) return ''
  const { OFFICE_FACES } = await import('./office-files')
  // Calibri Light is Calibri's light weight; Carlito has none, so it draws as regular
  return OFFICE_FACES[key]
    .map(
      // the screen draws the WOFF2 file; a PDF export embeds the TrueType one (pdf-faces.ts)
      ([weight, style, , web]) =>
        `@font-face{font-family:${JSON.stringify(family)};font-style:${style};font-weight:${weight};font-display:swap;src:url(${JSON.stringify(web)}) format("woff2");}`,
    )
    .join('\n')
}
