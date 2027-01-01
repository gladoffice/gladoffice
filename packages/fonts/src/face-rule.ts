// SPDX-License-Identifier: Apache-2.0
import type { HostedFace } from './hosted'

/**
 * One @font-face rule; `src` is the file's URL in the place the rule is used: the loader's
 * stylesheets, Sheets printing, and the font site's `font.css` files (docs/spec/architecture.md,
 * Fonts site), which the build writes with this module alone.
 */
export function fontFaceRule(
  family: string,
  face: Omit<HostedFace, 'file' | 'sha256'>,
  ranges: string[],
  src: string,
): string {
  const [lo, hi] = face.weight
  const range = face.r === undefined ? '' : `unicode-range:${ranges[face.r]};`
  const stretch = face.stretch ? `font-stretch:${face.stretch[0]}% ${face.stretch[1]}%;` : ''
  return `@font-face{font-family:${JSON.stringify(family)};font-style:${face.italic ? 'italic' : 'normal'};font-weight:${lo === hi ? lo : `${lo} ${hi}`};${stretch}font-display:swap;src:url(${JSON.stringify(src)}) format("woff2");${range}}`
}

/**
 * A face's name in a font site download (Fonts site, Stylesheets and downloads): its weight
 * or weight range, then `-italic` for an italic face: `400`, `100-900`, `400-italic`. Every
 * slice of a face has the same key; the download `<slug>-<key>.zip` holds them.
 */
export function faceKey(face: Pick<HostedFace, 'weight' | 'italic'>): string {
  const [lo, hi] = face.weight
  return `${lo === hi ? lo : `${lo}-${hi}`}${face.italic ? '-italic' : ''}`
}
