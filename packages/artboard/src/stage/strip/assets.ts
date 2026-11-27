// SPDX-License-Identifier: Apache-2.0
// A library asset as the platformer draws it (docs/spec/slides-stage.md, 3.1): its metadata,
// its size, and its picture as a data URL (one frame of a pixel asset's clips). String work
// only, so stills are made in Node too.
import { svgDataUrl } from '../../utils/generated-icon'

/** what the platformer reads of an asset's `<gladoffice:asset>` metadata */
export interface StripAssetMeta {
  id?: string
  style?: string
  view?: string
  rig?: string
  ground?: number | null
  bones?: Record<string, { parent?: string | null; pivot?: number[]; tip?: number[] }>
  poses?: Record<string, Record<string, number>>
  pixel?: { grid?: number[]; frames?: { fps: number; clips: Record<string, string[]> } }
}

const metaCache = new Map<string, StripAssetMeta>()

/** the asset's metadata; empty when it has none */
export function assetMeta(svg: string): StripAssetMeta {
  let meta = metaCache.get(svg)
  if (!meta) {
    const found = /<gladoffice:asset[^>]*>([\s\S]*?)<\/gladoffice:asset>/.exec(svg)
    try {
      meta = found ? (JSON.parse(found[1]!) as StripAssetMeta) : {}
    } catch {
      meta = {}
    }
    metaCache.set(svg, meta)
  }
  return meta
}

/** the asset's viewBox: x, y, width, height */
export function viewBoxOf(svg: string): [number, number, number, number] {
  const box = /viewBox="([^"]+)"/
    .exec(svg)?.[1]
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  if (box && box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0)
    return box as [number, number, number, number]
  const w = Number(/\swidth="([\d.]+)"/.exec(svg)?.[1] ?? 100)
  const h = Number(/\sheight="([\d.]+)"/.exec(svg)?.[1] ?? 100)
  return [0, 0, w, h]
}

/** a pixel asset: its art pixels drawn whole */
export const isPixel = (svg: string) => !!assetMeta(svg).pixel

/** the frame names of a pixel asset's clip (empty when it has no such clip) */
export const clipFrames = (svg: string, clip: string): string[] =>
  assetMeta(svg).pixel?.frames?.clips[clip] ?? []

/** the markup without its metadata, and with only the frame `skin` shown (pixel clips) */
export function frameSvg(svg: string, skin?: string): string {
  const bare = svg.replace(/<metadata>[\s\S]*?<\/metadata>/, '')
  if (!skin) return bare
  return bare.replace(
    /<g(\s[^>]*?)data-gladoffice-skin="([^"]+)"([^>]*)>/g,
    (_, before: string, name: string, after: string) => {
      const rest = `${before}data-gladoffice-skin="${name}"${after}`.replace(
        /\sopacity="[^"]*"/,
        '',
      )
      return name === skin ? `<g${rest}>` : `<g${rest} opacity="0">`
    },
  )
}

const urls = new Map<string, string>()

/** the asset (or one frame of it) as an image data URL, cached for the session */
export function assetUrl(svg: string, skin?: string): string {
  const key = skin ? `${skin}\n${svg}` : svg
  let url = urls.get(key)
  if (!url) {
    url = svgDataUrl(frameSvg(svg, skin))
    urls.set(key, url)
  }
  return url
}
