// SPDX-License-Identifier: Apache-2.0
import type { HostedFace } from './hosted'

/**
 * One @font-face rule; `src` is the file's URL in the place the rule is used: the loader's
 * stylesheets, Sheets printing, and the font site's `font.css` files (docs/spec/architecture.md,
 * Fonts site), which the build writes with this module alone.
 */
export function fontFaceRule(
  family: string,
  face: HostedFace,
  ranges: string[],
  src: string,
): string {
  const [lo, hi] = face.weight
  const range = face.r === undefined ? '' : `unicode-range:${ranges[face.r]};`
  const stretch = face.stretch ? `font-stretch:${face.stretch[0]}% ${face.stretch[1]}%;` : ''
  return `@font-face{font-family:${JSON.stringify(family)};font-style:${face.italic ? 'italic' : 'normal'};font-weight:${lo === hi ? lo : `${lo} ${hi}`};${stretch}font-display:swap;src:url(${JSON.stringify(src)}) format("woff2");${range}}`
}

