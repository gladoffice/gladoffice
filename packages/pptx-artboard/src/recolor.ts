// SPDX-License-Identifier: Apache-2.0
// Picture blip effects and their pure SVG filters (docs/spec/pptx-picture-recolor.md).
import type { ImageRecolor } from '@gladoffice/artboard/model'
import { resolveColorNode, type PictureElement } from '@gladoffice/pptx-engine'
import { XMLParser } from 'fast-xml-parser'
import { hexColor } from './units'

const parser = new XMLParser({ ignoreAttributes: false, htmlEntities: true })

/** Restore source order when the engine sorted unlike colour types by luminance. */
function duotoneColors(picture: PictureElement, blip: string): [string, string] | undefined {
  const pair = picture.duotone
  if (!pair) return undefined
  const duo = /<a:duotone\b[^>]*>([\s\S]*?)<\/a:duotone>/.exec(blip)?.[1] ?? ''
  const colors = [
    ...duo.matchAll(/<a:(srgbClr|schemeClr|prstClr|sysClr)\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/a:\1>)/g),
  ]
  if (colors.length === 2 && colors[0]![1] !== colors[1]![1]) {
    // At least one endpoint is not theme-based. Resolve it and match the complete
    // RGBA value against the pair whose theme colours the engine already resolved.
    const index = colors.findIndex((color) => color[1] !== 'schemeClr')
    const literal = resolveColorNode(parser.parse(colors[index]![0]), undefined)
    const found = pair.findIndex((color) => color.toLowerCase() === literal?.toLowerCase())
    if (found >= 0) {
      const ordered: [string, string] =
        index === 0 ? [pair[found]!, pair[1 - found]!] : [pair[1 - found]!, pair[found]!]
      return [ordered[0].toLowerCase(), ordered[1].toLowerCase()]
    }
  }
  return [pair[0].toLowerCase(), pair[1].toLowerCase()]
}

/** The engine resolves colours, but merges grayscale with duotone and omits useA. */
export function pictureRecolor(picture: PictureElement | undefined): ImageRecolor | undefined {
  if (!picture) return undefined
  const blip = /<a:blip\b[^>]*>([\s\S]*?)<\/a:blip>/.exec(picture.anchor.originalXml)?.[1]
  if (!blip) return undefined
  for (const effect of blip.matchAll(/<a:(grayscl|duotone|biLevel|clrChange)\b([^>]*)>/g)) {
    switch (effect[1]) {
      case 'grayscl':
        return { kind: 'grayscale' }
      case 'duotone': {
        const colors = duotoneColors(picture, blip)
        if (colors) return { kind: 'duotone', colors }
        break
      }
      case 'biLevel':
        if (picture.biLevel != null) return { kind: 'biLevel', threshold: picture.biLevel }
        break
      case 'clrChange':
        if (picture.clrChange) {
          const attrs = parser.parse(`<a:clrChange${effect[2]}/>`)['a:clrChange']
          const useA = String(attrs?.['@_useA'] ?? 'true').trim()
          return {
            kind: 'clrChange',
            from: picture.clrChange.from.toLowerCase(),
            to: picture.clrChange.to.toLowerCase(),
            useA: useA !== 'false' && useA !== '0',
          }
        }
    }
  }
  return undefined
}

const validColor = (color: unknown) => typeof color === 'string' && !!hexColor(color)

/** Only finite, schema-valid parameters enter SVG or DrawingML markup. */
function valid(recolor: ImageRecolor): boolean {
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

function colorXml(color: string): string {
  const hex = hexColor(color)!
  const alpha = channel(hex, 3)
  return alpha === 255
    ? `<a:srgbClr val="${hex.slice(1, 7)}"/>`
    : `<a:srgbClr val="${hex.slice(1, 7)}"><a:alpha val="${Math.round((alpha / 255) * 100000)}"/></a:srgbClr>`
}

/** One recolour effect for a newly written picture's blip. */
export function recolorXml(recolor: ImageRecolor | undefined): string {
  if (!recolor || !valid(recolor)) return ''
  switch (recolor.kind) {
    case 'grayscale':
      return '<a:grayscl/>'
    case 'duotone':
      return `<a:duotone>${recolor.colors.map(colorXml).join('')}</a:duotone>`
    case 'biLevel':
      return `<a:biLevel thresh="${Math.round(recolor.threshold * 100000)}"/>`
    case 'clrChange':
      return `<a:clrChange useA="${recolor.useA ? 1 : 0}"><a:clrFrom>${colorXml(recolor.from)}</a:clrFrom><a:clrTo>${colorXml(recolor.to)}</a:clrTo></a:clrChange>`
  }
}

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
  if (!recolor || !valid(recolor)) return ''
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
