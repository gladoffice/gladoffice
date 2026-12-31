// SPDX-License-Identifier: Apache-2.0
// The mark of a living picture on its shape in a .pptx (docs/spec/living-photo.md, 5, PowerPoint):
// written with the shape, and read back into the living picture.
import type { CanvasElement } from '@gladoffice/artboard/model'
import { createImage, effectsOf, setEffects } from '@gladoffice/artboard/model'
import { fnv1a } from '@gladoffice/artboard/animation/random'
import { readLivingMark, type InFile } from '@gladoffice/artboard/export/living-mark'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { partPath } from '@gladoffice/platform/part-path'
import { shapeAlt, type OpenedPptx, type Slide, type SlideElement } from '@gladoffice/pptx-engine'
import { imageSizeFromBytes } from '@gladoffice/pptx-render'
import { extOf, MIME, type PptxSource } from './import-context'
import { EXTENSIONS, type LoadImage } from './load-data-url'
import { addImagePart } from './svg-blip'

const URI = '{5B0E5C0B-6C1D-4B8B-9A57-3F0D6E3C2A41}'
const NS = 'http://gladoffice.com/pptx/living'

/** whether a part still is the one the mark was written with */
const sum = (base64: string) => `${base64.length}:${fnv1a(base64)}`
const data = (src: string) => src.slice(src.indexOf(',') + 1)

/**
 * Writes the mark of `el`, if it has one, on its shape just added to `slide`; on a `clip` (its
 * bytes) also the photo, which nothing else there shows. False, and no mark, when the photo or
 * the masks cannot be loaded.
 */
export async function markLiving(
  opened: OpenedPptx,
  slide: Slide,
  shape: SlideElement,
  el: InFile,
  load: LoadImage,
  clip?: Uint8Array,
): Promise<boolean> {
  const mark = el.livingMark
  if (!mark) return true
  const attrs = [`data="${mark.settings}"`]
  if (clip) attrs.push(`clipSum="${sum(toBase64(clip))}"`)
  for (const [name, src] of [
    // a photo is in the file as it is drawn there
    ['photo', el.type === 'image' ? el.src : mark.photo],
    ['masks', mark.masks],
  ] as const) {
    if (!src) continue
    const image = await load(src)
    const mime = image && EXTENSIONS.has(image.ext) && MIME[image.ext]
    if (!mime) return false
    attrs.push(`${name}Sum="${sum(toBase64(image.bytes))}"`)
    if (clip || name === 'masks')
      attrs.push(`${name}="${addImagePart(opened, slide, image.bytes, image.ext, mime)}"`)
  }
  const ext = `<p:ext uri="${URI}"><glad:living xmlns:glad="${NS}" ${attrs.join(' ')}/></p:ext>`
  const { anchor } = shape
  anchor.originalXml = anchor.originalXml.replace(
    /<p:nvPr\s*\/>|<p:nvPr\b[^>]*>[\s\S]*?<\/p:nvPr>/,
    (own) =>
      own.endsWith('/>')
        ? `<p:nvPr><p:extLst>${ext}</p:extLst></p:nvPr>`
        : own.includes('</p:extLst>')
          ? own.replace('</p:extLst>', () => `${ext}</p:extLst>`)
          : own.replace('</p:nvPr>', () => `<p:extLst>${ext}</p:extLst></p:nvPr>`),
  )
  return true
}

/**
 * Makes the marked elements of a slide the living pictures they were (in place: groups and the
 * page hold them), and notes the clips in `source.living`. One whose clip, photo or masks are
 * not those of the mark stays what it is.
 */
export function readLiving(
  { archive }: Pick<OpenedPptx, 'archive'>,
  path: string,
  bySpid: ReadonlyMap<number, CanvasElement>,
  source: PptxSource,
): void {
  const xml = FEATURE_LIVING ? archive.readText(path) : null
  if (!xml?.includes(URI)) return
  const clips = (source.living ??= {})
  const rels = archive.readRels(path)
  for (const [pic] of xml.matchAll(/<p:pic\b[\s\S]*?<\/p:pic>/g)) {
    const mark = /<glad:living\b[^>]*>/.exec(pic)?.[0]
    const el = bySpid.get(Number(/<p:cNvPr\b[^>]*\sid="(\d+)"/.exec(pic)?.[1]))
    if (!mark || (el?.type !== 'media' && el?.type !== 'image')) continue
    const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(mark)?.[1]
    /** the picture the mark names, if it is still the same; undefined also when it names none */
    const part = (name: string) => {
      const rel = rels.get(attr(name) ?? '')
      const at = rel && partPath(path, rel.target)
      const bytes = at && archive.entries.get(at)
      const mime = at && MIME[extOf(at)]
      const base64 = bytes && mime ? toBase64(bytes) : ''
      return base64 && sum(base64) === attr(`${name}Sum`)
        ? `data:${mime};base64,${base64}`
        : undefined
    }
    const masks = part('masks')
    if (attr('masksSum') && !masks) continue
    const settings = attr('data') ?? ''
    if (el.type === 'image') {
      if (sum(data(el.src)) === attr('photoSum')) readLivingMark(el, settings, masks, false)
      continue
    }
    const src = part('photo')
    if (!src || sum(data(el.src)) !== attr('clipSum')) continue
    const { id, name, x, y, width, height, rotation, opacity, link, hidden } = el
    const image = createImage({ id, src, x, y, width, height, rotation, opacity })
    const size = imageSizeFromBytes(fromBase64(data(src)))
    if (size?.h) image.naturalAspect = Math.round((size.w / size.h) * 10000) / 10000
    const labels = Object.entries({ name, link, hidden, alt: shapeAlt(pic) })
    Object.assign(image, Object.fromEntries(labels.filter(([, v]) => v !== undefined)))
    const rest = effectsOf(el).filter((a) => a.effect !== 'play')
    setEffects(image, rest)
    if (!readLivingMark(image, settings, masks, true)) continue
    clips[id] = { ...el }
    for (const key of Object.keys(el)) delete (el as unknown as Record<string, unknown>)[key]
    Object.assign(el, image)
  }
}
