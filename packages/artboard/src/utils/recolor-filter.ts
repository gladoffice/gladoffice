// SPDX-License-Identifier: Apache-2.0
// Picture recolour effects as SVG filters (docs/spec/pptx-picture-recolor.md): pure
// markup the page and the SVG export draw a picture through. Written by Dot for
// packages/pptx-artboard, moved here so the renderer can use it.
import type { ImageRecolor } from '../types'

/** `#rgb`, `#rrggbb` or `#rrggbbaa` as upper-case `#RRGGBB[AA]`, else null. */
function hexColor(css: string): string | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(css.trim())
  if (!m) return null
  const hex = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!
  return `#${hex.toUpperCase()}`
}

const validColor = (color: unknown) => typeof color === 'string' && !!hexColor(color)

/** Only finite, schema-valid parameters enter SVG or DrawingML markup. */
export function validRecolor(recolor: ImageRecolor): boolean {
  switch (recolor.kind) {
    case 'grayscale':
      return true
    case 'duotone':
      return (
        Array.isArray(recolor.colors) &&
        recolor.colors.length === 2 &&
        recolor.colors.every(validColor)
      )
    case 'biLevel':
      return Number.isFinite(recolor.threshold) && recolor.threshold >= 0 && recolor.threshold <= 1
    case 'clrChange':
      return validColor(recolor.from) && validColor(recolor.to) && typeof recolor.useA === 'boolean'
    default:
      return false
  }
}

const channel = (color: string, index: number): number =>
  index === 3 && color.length === 7 ? 255 : parseInt(color.slice(index * 2 + 1, index * 2 + 3), 16)
const rgb = (color: string) => [0, 1, 2].map((i) => channel(color, i) / 255)

/** Match the compatibility renderer's sRGB luminance, leaving source alpha alone. */
function grayscale(bias = 0, scale = 1): string {
  const row = `${[0.299, 0.587, 0.114].map((v) => String(v * scale)).join(' ')} 0 ${String(bias)}`
  return `<feColorMatrix in="SourceGraphic" type="matrix" values="${row} ${row} ${row} 0 0 0 1 0"/>`
}

function transfer(channel: string, type: 'table' | 'discrete', values: string): string {
  return `<feFunc${channel} type="${type}" tableValues="${values}"/>`
}

/** A component table selects precisely one of the 256 possible source-byte values. */
const match = (value: number) =>
  Array.from({ length: 256 }, (_, i) => (i === value ? 1 : 0)).join(' ')

function colorChange(recolor: Extract<ImageRecolor, { kind: 'clrChange' }>): string {
  const from = hexColor(recolor.from)!
  const to = hexColor(recolor.to)!
  const parts = [
    // Make a binary match per RGB channel with opaque alpha, then AND the matches.
    `<feComponentTransfer in="SourceGraphic" result="channels">${[0, 1, 2].map((i) => transfer('RGB'[i]!, 'discrete', match(channel(from, i)))).join('')}<feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer>`,
    '<feColorMatrix in="channels" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 1 1 0 -2" result="rgbMatch"/>',
  ]
  let mask = 'rgbMatch'
  if (recolor.useA) {
    parts.push(
      `<feComponentTransfer in="SourceGraphic" result="alphaMatch">${transfer('A', 'discrete', match(channel(from, 3)))}</feComponentTransfer>`,
      '<feComposite in="rgbMatch" in2="alphaMatch" operator="in" result="match"/>',
    )
    mask = 'match'
  }
  parts.push(`<feComposite in="SourceGraphic" in2="${mask}" operator="out" result="unchanged"/>`)
  if (recolor.useA) {
    parts.push(
      `<feFlood flood-color="${to.slice(0, 7)}" flood-opacity="${String(channel(to, 3) / 255)}" result="replacement"/>`,
      `<feComposite in="replacement" in2="${mask}" operator="in" result="changed"/>`,
    )
  } else {
    // Only the matching pixels change RGB. Their existing opacity is retained.
    parts.push(
      `<feComposite in="SourceGraphic" in2="${mask}" operator="in" result="matched"/>`,
      `<feColorMatrix in="matched" type="matrix" values="${rgb(to)
        .map((v) => `0 0 0 0 ${String(v)}`)
        .join(' ')} 0 0 0 1 0" result="changed"/>`,
    )
  }
  parts.push('<feMerge><feMergeNode in="unchanged"/><feMergeNode in="changed"/></feMerge>')
  return parts.join('')
}

/** A complete SVG filter; the caller assigns its id. No DOM or image decoding needed. */
export function recolorFilter(recolor: ImageRecolor | undefined): string {
  if (!recolor || !validRecolor(recolor)) return ''
  let body: string
  switch (recolor.kind) {
    case 'grayscale':
      body = grayscale()
      break
    case 'duotone': {
      const dark = rgb(hexColor(recolor.colors[0])!)
      const light = rgb(hexColor(recolor.colors[1])!)
      body = `${grayscale()}<feComponentTransfer>${[0, 1, 2].map((i) => transfer('RGB'[i]!, 'table', `${String(dark[i]!)} ${String(light[i]!)}`)).join('')}</feComponentTransfer>`
      break
    }
    case 'biLevel':
      // Integer luminance coefficients avoid rounding white below a threshold of 1.
      // The scaled cutoff still lands on the discrete transfer's inclusive 0.5 boundary.
      body = `${grayscale(0.5 - recolor.threshold * 1000, 1000)}<feComponentTransfer>${['R', 'G', 'B'].map((c) => transfer(c, 'discrete', '0 1')).join('')}</feComponentTransfer>`
      break
    case 'clrChange':
      body = colorChange(recolor)
  }
  return `<filter x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">${body}</filter>`
}
