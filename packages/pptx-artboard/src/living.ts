// SPDX-License-Identifier: Apache-2.0
// Living pictures in a .pptx (docs/spec/living-photo.md, 5, PowerPoint): the settings our mark on a
// picture or clip keeps, read back into the living picture; and a save, which leaves the clips
// of the living pictures nobody changed as they are.
import type {
  ArtboardDocument,
  CanvasElement,
  ImageElement,
  MediaElement,
  Page,
} from '@gladoffice/artboard/model'
import { createImage, effectsOf, setEffects } from '@gladoffice/artboard/model'
import { playsWithSlide, setPlaysWithSlide } from '@gladoffice/artboard/animation/effects'
import { livingStep } from '@gladoffice/artboard/animation/living'
import { fnv1a } from '@gladoffice/artboard/animation/random'
import { livingMark, readLivingMark } from '@gladoffice/artboard/export/living-mark'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { partPath } from '@gladoffice/platform/part-path'
import { shapeAlt, type OpenedPptx, type Slide, type SlideElement } from '@gladoffice/pptx-engine'
import { extOf, MIME } from './import-context'
import { EXTENSIONS, type LoadImage } from './load-data-url'
import { canonical, unlabelled } from './save-compare'
import { addImagePart } from './svg-blip'

const URI = '{5B0E5C0B-6C1D-4B8B-9A57-3F0D6E3C2A41}'
const NS = 'http://gladoffice.com/pptx/living'

/** whether a part still is the one the mark was written with */
const sum = (base64: string) => `${base64.length}:${fnv1a(base64)}`
const data = (src: string) => src.slice(src.indexOf(',') + 1)

/**
 * Writes the settings of the living picture `el` on its shape just added to `slide`; on a `clip`
 * (its bytes) also the photo, which nothing else there shows. A picture that cannot be loaded
 * leaves no mark.
 */
export async function markLiving(
  opened: OpenedPptx,
  slide: Slide,
  shape: SlideElement,
  el: ImageElement,
  load: LoadImage,
  clip?: Uint8Array,
): Promise<void> {
  const text = livingMark(el)
  if (!text) return
  const attrs = [`data="${toBase64(new TextEncoder().encode(text))}"`]
  if (clip) attrs.push(`clipSum="${sum(toBase64(clip))}"`)
  for (const [name, src] of [
    ['photo', el.src],
    ['masks', el.living?.masks],
  ] as const) {
    if (!src) continue
    const image = await load(src)
    const mime = image && EXTENSIONS.has(image.ext) && MIME[image.ext]
    if (!mime) return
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
}

/** the clip a living picture is in the file, and how the picture looked then */
export interface LivingClip {
  clip: MediaElement
  look: string
}

/** all of a living picture that its clip shows: not its place, name, link, hiding or other effects */
const lookOf = (el: ImageElement) =>
  canonical([
    { ...unlabelled(el), alt: undefined, hidden: undefined, locked: undefined },
    livingStep(el)?.duration,
    // a clip stretches to a box of another shape, the photo is cut to it
    Math.round((100 * el.width) / el.height),
  ])

/**
 * Makes the marked elements of a slide the living pictures they were (in place: groups and the
 * page hold them). One whose clip, photo or masks are not those of the mark stays what it is.
 */
export function readLiving(
  { archive }: Pick<OpenedPptx, 'archive'>,
  path: string,
  bySpid: ReadonlyMap<number, CanvasElement>,
  clips: Record<string, LivingClip>,
): void {
  const xml = FEATURE_LIVING ? archive.readText(path) : null
  if (!xml?.includes(URI)) return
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
    let text: string
    try {
      text = new TextDecoder().decode(fromBase64(attr('data') ?? ''))
    } catch {
      continue
    }
    if (el.type === 'image') {
      if (sum(data(el.src)) === attr('photoSum')) readLivingMark(el, text, masks, false)
      continue
    }
    const src = part('photo')
    if (!src || sum(data(el.src)) !== attr('clipSum')) continue
    const { id, name, x, y, width, height, rotation, opacity } = el
    const image = createImage({ id, src, x, y, width, height, rotation, opacity })
    if (name) image.name = name
    if (el.link) image.link = el.link
    const alt = shapeAlt(pic)
    if (alt !== undefined) image.alt = alt
    if (el.hidden) image.hidden = true
    const rest = { ...el }
    setPlaysWithSlide(rest, false, 0)
    setEffects(image, effectsOf(rest))
    if (!readLivingMark(image, text, masks, true)) continue
    clips[id] = { clip: { ...el }, look: lookOf(image) }
    for (const key of Object.keys(el)) delete (el as unknown as Record<string, unknown>)[key]
    Object.assign(el, image)
  }
}

/**
 * `doc` with each living picture that still looks as its clip in the file shows it as that clip,
 * so a save keeps the clip; `kept`: those clips, by element id. The others are written as photos.
 */
export function asClips(
  doc: ArtboardDocument,
  clips: Record<string, LivingClip>,
): { doc: ArtboardDocument; kept: Record<string, LivingClip> } {
  const kept: Record<string, LivingClip> = {}
  const each = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) => {
      if (el.type === 'group') {
        const children = each(el.children)
        return children.some((c, i) => c !== el.children[i]) ? { ...el, children } : el
      }
      const was = clips[el.id]
      if (!was || el.type !== 'image' || !el.living || lookOf(el) !== was.look) return el
      kept[el.id] = was
      const { x, y, width, height, rotation, name, link, hidden, alt } = el
      const out = { ...was.clip, x, y, width, height, rotation, name, link, hidden, alt }
      setEffects(
        out as MediaElement,
        effectsOf(el).filter((a) => a.effect !== 'living-photo'),
      )
      if (playsWithSlide(was.clip)) {
        const [play] = effectsOf(was.clip).filter((a) => a.effect === 'play')
        setPlaysWithSlide(out as MediaElement, true, play!.order)
      }
      return out as MediaElement
    })
  const pages: Page[] = doc.pages.map((page) => ({ ...page, elements: each(page.elements) }))
  return { doc: Object.keys(kept).length ? { ...doc, pages } : doc, kept }
}
