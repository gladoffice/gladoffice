// SPDX-License-Identifier: Apache-2.0
// Apart from artwork.ts, whose fonts need a browser: the CLI and the agent's core read these too.
import { fromBase64 } from '@gladoffice/platform/base64'

const SVG_DATA_URL = /^data:image\/svg\+xml((?:;[^,;]*)*?)(;base64)?,/i

/** an SVG library asset's markup: it carries `<gladoffice:asset>` metadata (svg-asset-library.md, 1) */
export const isLibraryAsset = (svg: string): boolean => /<gladoffice:asset[\s>]/.test(svg)

/** the markup an SVG data URL carries; null for anything else */
export function svgText(src: string): string | null {
  const m = SVG_DATA_URL.exec(src)
  if (!m) return null
  const body = src.slice(m[0].length)
  try {
    return m[2]
      ? new TextDecoder().decode(fromBase64(body.replace(/\s+/g, '')))
      : decodeURIComponent(body)
  } catch {
    return m[2] ? null : body
  }
}
