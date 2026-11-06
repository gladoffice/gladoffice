// SPDX-License-Identifier: Apache-2.0
/**
 * The math font in equation pictures (docs/spec/fonts.md, The math font). Slides, Design
 * and Sheets draw an equation into a picture from a `data:` SVG, which sees no web font:
 * once the page has drawn in the hosted math font (the device has no Cambria Math), the
 * picture carries that face whole, as a data URL.
 */
import { toBase64 } from '@gladoffice/platform/base64'
import { HOSTED, MATH_FAMILY } from './hosted'
import { ensureFont, familyFaces } from './loader'
import { fontFileUrl } from './urls'

/** The equation font stack, as Docs draws equations. */
export const MATH_STACK = "'Cambria Math', 'STIX Two Math', serif"

/** Declare the math font, so a preview without Cambria Math draws in it. */
export function useMathFont(): Promise<void> {
  return ensureFont(MATH_FAMILY)
}

let inlined: Promise<string> | null = null

/**
 * The math font's @font-face with its file inlined, for an equation picture; '' when the
 * page has not drawn in it (Cambria Math drew instead) or the file cannot be read.
 */
export async function mathPictureCss(): Promise<string> {
  if (typeof document === 'undefined' || !document.fonts) return ''
  await document.fonts.ready
  const family = MATH_FAMILY.toLowerCase()
  const used = [...document.fonts].some(
    (face) =>
      face.family.replace(/^["']|["']$/g, '').toLowerCase() === family && face.status === 'loaded',
  )
  if (!used) return ''
  inlined ??= faceCss().then((css) => {
    if (!css) inlined = null
    return css
  })
  return inlined
}

async function faceCss(): Promise<string> {
  try {
    const face = (await familyFaces(MATH_FAMILY))?.faces[0]
    if (!face) return ''
    const response = await fetch(fontFileUrl(HOSTED[MATH_FAMILY]!.slug, face.file))
    if (!response.ok) return ''
    const data = toBase64(new Uint8Array(await response.arrayBuffer()))
    return `@font-face{font-family:${JSON.stringify(MATH_FAMILY)};src:url(data:font/woff2;base64,${data}) format("woff2")}`
  } catch {
    return ''
  }
}

/** Forget the inlined face (tests). */
export function resetMathPictureCss(): void {
  inlined = null
}
