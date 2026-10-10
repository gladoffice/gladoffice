// SPDX-License-Identifier: Apache-2.0
// Picture blip effects and their pure SVG filters (docs/spec/pptx-picture-recolor.md).
import { validRecolor, type ImageRecolor } from '@gladoffice/artboard/model'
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

const channel = (color: string, index: number): number =>
  index === 3 && color.length === 7 ? 255 : parseInt(color.slice(index * 2 + 1, index * 2 + 3), 16)

function colorXml(color: string): string {
  const hex = hexColor(color)!
  const alpha = channel(hex, 3)
  return alpha === 255
    ? `<a:srgbClr val="${hex.slice(1, 7)}"/>`
    : `<a:srgbClr val="${hex.slice(1, 7)}"><a:alpha val="${Math.round((alpha / 255) * 100000)}"/></a:srgbClr>`
}

/** One recolour effect for a newly written picture's blip. */
export function recolorXml(recolor: ImageRecolor | undefined): string {
  if (!recolor || !validRecolor(recolor)) return ''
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

/** A complete SVG filter; the caller assigns its id (the renderer's own, re-exported). */
export { recolorFilter } from '@gladoffice/artboard/model'
