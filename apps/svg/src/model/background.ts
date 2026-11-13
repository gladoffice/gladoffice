// SPDX-License-Identifier: Apache-2.0
// The artboard background (docs/spec/svg-editor.md, Artboard settings).

/** A new document's background. */
export const NEW_BACKGROUND = '#ffffff'

/** "None": a transparent artboard, as the importers give a file without a background. */
export const NO_BACKGROUND = 'rgba(0,0,0,0)'

/** False for None and any other fully transparent colour. */
export function hasBackground(color: string): boolean {
  const text = color.trim()
  return !(
    text === '' ||
    /^(?:none|transparent)$/i.test(text) ||
    /^#(?:[\da-f]{3}0|[\da-f]{6}00)$/i.test(text) ||
    /^rgba?\(.*[,/]\s*0*(?:\.0*)?%?\s*\)$/i.test(text)
  )
}
