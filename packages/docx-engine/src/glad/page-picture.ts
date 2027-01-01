// SPDX-License-Identifier: Apache-2.0
// The picture or texture behind every page (docs/spec/docs-word-fidelity.md, 19). Word tiles both
// from the page's corner: a texture at its own size in inches, a picture a device pixel a pixel.

export interface PagePicture {
  src: string
  /** width of one tile; absent when the pixels are the size */
  widthPx?: number
}

export interface PagePictureFill {
  rId: string
  texture: boolean
}

/** the picture of the page background; a pattern is not a picture to tile */
export function pagePictureFill(documentXml: string): PagePictureFill | null {
  const background = /<w:background\b[^>]*[^/]>([\s\S]*?)<\/w:background>/.exec(documentXml)?.[1]
  const fill = (background && /<v:fill\b[^>]*>/.exec(background)?.[0]) || ''
  const type = /\btype="(tile|frame)"/.exec(fill)?.[1]
  const rId = /\br:id="([^"]+)"/.exec(fill)?.[1]
  return type && rId ? { rId, texture: type === 'tile' } : null
}

export function pagePictureOf(src: string | null, texture: boolean): PagePicture | undefined {
  const base64 = /^data:image\/[\w.+-]+;base64,(.+)$/.exec(src ?? '')?.[1]
  if (!src || !base64) return undefined
  if (!texture) return { src }
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const widthPx = inchesWide(new DataView(bytes.buffer)) * 96
  return widthPx >= 1 && Number.isFinite(widthPx)
    ? { src, widthPx: Math.round(widthPx * 100) / 100 }
    : { src }
}

/** width by the resolution in a PNG's pHYs chunk or a JPEG's JFIF header; 0 without one */
function inchesWide(data: DataView): number {
  const u16 = (at: number) => (at + 2 <= data.byteLength ? data.getUint16(at) : 0)
  const u32 = (at: number) => (at + 4 <= data.byteLength ? data.getUint32(at) : 0)
  if (u32(0) === 0x89504e47) {
    for (let at = 8; at + 8 < data.byteLength; at += u32(at) + 12) {
      const perMetre = u32(at + 4) === 0x70485973 && data.getUint8(at + 16) === 1 && u32(at + 8)
      if (perMetre) return u32(16) / (perMetre * 0.0254)
      if (u32(at + 4) === 0x49444154) return 0
    }
    return 0
  }
  if (u16(0) !== 0xffd8) return 0
  let perInch = 0
  for (let at = 2; at + 9 < data.byteLength; at += u16(at + 2) + 2) {
    const marker = u16(at)
    if (marker === 0xffe0 && u32(at + 4) === 0x4a464946) {
      const unit = data.getUint8(at + 11)
      perInch = unit === 1 ? u16(at + 12) : unit === 2 ? u16(at + 12) * 2.54 : 0
    }
    // the frame header, whose width stands after its height
    if (marker >= 0xffc0 && marker <= 0xffc2) return perInch ? u16(at + 7) / perInch : 0
    if (marker < 0xff00 || u16(at + 2) < 2) return 0
  }
  return 0
}
