// SPDX-License-Identifier: Apache-2.0
// An SVG picture's, picture fill's or background's SVG beside its PNG fallback: the
// Office 2016 asvg:svgBlip extension (docs/spec/pptx-mapping.md, Export).
import type { OpenedPptx, PictureElement, Slide } from '@gladoffice/pptx-engine'
import { fromBase64 } from '@gladoffice/platform/base64'

const SVG_BLIP_URI = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}'
const ASVG = 'http://schemas.microsoft.com/office/drawing/2016/SVG/main'
const IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const TYPES = '[Content_Types].xml'

/** The SVG an `image/svg+xml` data URL carries (base64 or percent-encoded); null otherwise. */
function svgFromDataUrl(src: string): Uint8Array | null {
  const m = /^data:image\/svg\+xml((?:;[^,;]*)*?)(;base64)?,(.*)$/is.exec(src)
  if (!m) return null
  try {
    const bytes = m[2]
      ? fromBase64(m[3]!.replace(/\s+/g, ''))
      : new TextEncoder().encode(decodeURIComponent(m[3]!))
    return bytes.byteLength ? bytes : null
  } catch {
    return null
  }
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a.byteLength === b.byteLength && a.every((v, i) => v === b[i])

/** A picture (an SVG, say) as a media part (shared with identical bytes), its content type and an
 * image relationship from the slide; returns the relationship id. */
export function addImagePart(
  opened: OpenedPptx,
  slide: Slide,
  bytes: Uint8Array,
  ext: string,
  mime: string,
): string {
  const { archive } = opened
  let max = 0
  let path: string | undefined
  for (const [name, existing] of archive.entries) {
    const m = /^ppt\/media\/image(\d+)\./.exec(name)
    if (!m) continue
    max = Math.max(max, Number(m[1]))
    if (!path && name.endsWith(`.${ext}`) && same(existing, bytes)) path = name
  }
  if (!path) archive.entries.set((path = `ppt/media/image${max + 1}.${ext}`), bytes)
  const types = archive.readText(TYPES)
  if (types && !new RegExp(`<Default\\s[^>]*Extension="${ext}"`, 'i').test(types))
    archive.entries.set(
      TYPES,
      new TextEncoder().encode(
        types.replace(
          '</Types>',
          () => `<Default Extension="${ext}" ContentType="${mime}"/></Types>`,
        ),
      ),
    )
  const relsPath = slide.path.replace(/([^/]+)$/, '_rels/$1.rels')
  const rels =
    archive.readText(relsPath) ??
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
  const ids = [...rels.matchAll(/\bId="rId(\d+)"/g)].map((m) => Number(m[1]))
  const rid = `rId${Math.max(0, ...ids) + 1}`
  const target = `../media/${path.slice('ppt/media/'.length)}`
  archive.entries.set(
    relsPath,
    new TextEncoder().encode(
      rels.replace(
        '</Relationships>',
        () => `<Relationship Id="${rid}" Type="${IMAGE}" Target="${target}"/></Relationships>`,
      ),
    ),
  )
  return rid
}

/**
 * `xml` with the SVG behind `src` beside the PNG its first `<a:blip>` shows: the media
 * part and a relationship from `slide` (any part with a path: a slide, layout or master),
 * and `a:extLst` with the svgBlip as the blip's last child, after its effects. Null (and
 * nothing written) when `src` is not an SVG data URL, or the blip is missing or already
 * has an extension list.
 */
export function withSvgBlip(
  opened: OpenedPptx,
  slide: Slide,
  xml: string,
  src: string,
): string | null {
  const svg = svgFromDataUrl(src)
  if (
    !svg ||
    !/<a:blip\b/.test(xml) ||
    /<a:blip\b[^>]*>(?:(?!<\/a:blip>)[\s\S])*<a:extLst>/.test(xml)
  )
    return null
  const rid = addImagePart(opened, slide, svg, 'svg', 'image/svg+xml')
  const ext = `<a:extLst><a:ext uri="${SVG_BLIP_URI}"><asvg:svgBlip xmlns:asvg="${ASVG}" r:embed="${rid}"/></a:ext></a:extLst>`
  return /^(?:(?!<a:blip\b)[\s\S])*<a:blip\b[^>]*\/>/.test(xml)
    ? xml.replace(
        /<a:blip\b([^>]*?)\s*\/>/,
        (_, attrs: string) => `<a:blip${attrs}>${ext}</a:blip>`,
      )
    : xml.replace('</a:blip>', () => `${ext}</a:blip>`)
}

/** Add the SVG behind `src` to a picture just written with its PNG (`withSvgBlip`). */
export function addSvgBlip(
  opened: OpenedPptx,
  slide: Slide,
  picture: PictureElement,
  src: string,
): boolean {
  const xml = withSvgBlip(opened, slide, picture.anchor.originalXml, src)
  if (xml === null) return false
  picture.anchor.originalXml = xml
  return true
}
