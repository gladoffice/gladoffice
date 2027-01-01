// SPDX-License-Identifier: Apache-2.0
/**
 * The in-app `design_check` (docs/spec/agent-editors.md, Design critic): the validator
 * verdict and the critic's findings, measured with Pretext and the faces the text draws
 * with, the ground behind text on pictures measured on the page drawn without its text, and
 * optionally an overlay picture of each page with its findings boxed and numbered; for the
 * dock's review (docs/spec/ai.md, Design review) the fact check against the user's words and one
 * contact sheet of every page.
 */
import type { ToolExecution } from '@gladoffice/platform'
import { RENDER_LONG_SIDE, canvasImage, sheetCanvas } from '@gladoffice/platform/agent-render'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { resolveKind } from '../export/html/kind'
import { loadTextFonts } from '../keep/measure'
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { pageHeight } from '../utils/pages'
import {
  estimateLayouter,
  pictureHeaderSize,
  picturePages,
  type Box,
  type CriticIssue,
  type GroundSample,
  type TextLayouter,
} from './critic'
import { checkDeck } from './accessibility'
import { critiqueWithFixes } from './design-fix'
import { documentStyle, type StyleRules } from './style-never'
import type { DesignService } from '../restyle/service'
import { factCheck, pageTexts, reviewErrors, reviewMeasures } from './design-review'
import { drawPage } from './render'
import { checkDesign } from './validate'
import { forEachPictureSource } from '../template-rules/picture-sources.mjs'
import { isVideo } from '../video/model'

/** issues listed in a result */
const MAX_LISTED = 60
/** overlay pictures a call returns (agent-core MAX_TOOL_IMAGES) */
const MAX_OVERLAYS = 4
/** close views the dock's review draws for its vision step */
const MAX_VIEWS = 8
/** the long side of a close view */
const VIEW_LONG_SIDE = 1280
/** pages whose ground is drawn for one check; the others are composited from their fills */
const MAX_GROUNDS = 16
/** the long side of a ground picture */
const GROUND_LONG_SIDE = 640

/** Pretext, laying out lines as the canvas draws them; undefined where there is no canvas. */
async function pretextLayouter(): Promise<TextLayouter | undefined> {
  try {
    const { prepareRichInline, walkRichInlineLineRanges, materializeRichInlineLineRange } =
      await import('@chenglou/pretext/rich-inline')
    const layouter: TextLayouter = {
      layout(runs, maxWidth) {
        const prepared = prepareRichInline(
          runs.map((r) => ({
            text: r.text,
            font: r.font,
            ...(r.letterSpacing ? { letterSpacing: r.letterSpacing } : {}),
          })),
          { whiteSpace: 'pre-wrap', wordBreak: runs[0]?.keepWords ? 'keep-all' : 'normal' },
        )
        const lines: string[] = []
        const widths: number[] = []
        let width = 0
        walkRichInlineLineRanges(prepared, maxWidth, (range) => {
          width = Math.max(width, range.width)
          widths.push(range.width)
          lines.push(
            materializeRichInlineLineRange(prepared, range)
              .fragments.map((f) => f.text)
              .join(''),
          )
        })
        return lines.length ? { lines, width, widths } : { lines: [''], width, widths: [0] }
      },
    }
    layouter.layout([{ text: 'x', font: '16px sans-serif', letterSpacing: 0 }], 100)
    return layouter
  } catch {
    return undefined
  }
}

const LINEAR = Array.from({ length: 256 }, (_, v) => {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
})

/** the luminance spread of a box of a drawn page */
export function sampleGround(
  pixels: { data: Uint8ClampedArray; width: number; height: number },
  ratio: number,
  box: Box,
): GroundSample | undefined {
  const x0 = Math.max(0, Math.floor(box[0] * ratio))
  const y0 = Math.max(0, Math.floor(box[1] * ratio))
  const x1 = Math.min(pixels.width, Math.ceil((box[0] + box[2]) * ratio))
  const y1 = Math.min(pixels.height, Math.ceil((box[1] + box[3]) * ratio))
  if (x1 <= x0 || y1 <= y0) return undefined
  const stride = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 4000)))
  const px: { lum: number; rgb: [number, number, number] }[] = []
  for (let y = y0; y < y1; y += stride)
    for (let x = x0; x < x1; x += stride) {
      const i = (y * pixels.width + x) * 4
      const d = pixels.data
      const rgb: [number, number, number] = [d[i]!, d[i + 1]!, d[i + 2]!]
      px.push({
        lum: 0.2126 * LINEAR[rgb[0]]! + 0.7152 * LINEAR[rgb[1]]! + 0.0722 * LINEAR[rgb[2]]!,
        rgb,
      })
    }
  px.sort((a, b) => a.lum - b.lum)
  const mean = px.reduce((s, v) => s + v.lum, 0) / px.length
  const std = Math.sqrt(px.reduce((s, v) => s + (v.lum - mean) ** 2, 0) / px.length)
  const lo = px[Math.floor(px.length * 0.1)]!
  const hi = px[Math.min(px.length - 1, Math.floor(px.length * 0.9))]!
  // the colours too: text is composited over them as it is drawn
  return { lo: lo.lum, hi: hi.lum, loRgb: lo.rgb, hiRgb: hi.rgb, std }
}

/**
 * The page with its glyphs transparent: what stands behind each text. Text boxes keep
 * their backgrounds, run highlights and opacity, and an auto-layout page its layout.
 */
export function groundPage(page: Page): Page {
  const clear = (el: TextElement): TextElement => {
    const { shadow: _shadow, strokeColor: _stroke, strokeWidth: _width, ...rest } = el
    return {
      ...rest,
      color: 'transparent',
      ...(el.bulletColor ? { bulletColor: 'transparent' } : {}),
      ...(el.paragraphs
        ? {
            paragraphs: el.paragraphs.map((p) => ({
              ...p,
              runs: p.runs.map((r) => (r.color ? { ...r, color: 'transparent' } : r)),
            })),
          }
        : {}),
    }
  }
  const strip = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) =>
      el.type === 'text'
        ? clear(el)
        : el.type === 'group'
          ? { ...el, children: strip(el.children) }
          : el,
    )
  return { ...page, elements: strip(page.elements) }
}

async function groundSampler(
  doc: ArtboardDocument,
  pages: number[],
): Promise<((page: number, box: Box) => GroundSample | undefined) | undefined> {
  // pages with text on pictures first: their ground cannot be composited from fills
  const pictured = picturePages(doc, pages)
  const wanted = [...pictured, ...pages.filter((p) => !pictured.includes(p))].slice(0, MAX_GROUNDS)
  if (!wanted.length) return undefined
  const drawn = new Map<number, { pixels: ImageData; ratio: number }>()
  try {
    const { rasterizePageToCanvas, pictureFonts } = await import('../export/rasterize')
    const fonts = pictureFonts()
    for (const index of wanted) {
      const page = doc.pages[index]!
      const height = pageHeight(doc, page)
      const ratio = Math.min(1, GROUND_LONG_SIDE / Math.max(doc.width, height))
      const canvas = await rasterizePageToCanvas(groundPage(page), doc.width, height, {
        scale: ratio,
        number: index + 1,
        fonts,
      })
      const context = canvas.getContext?.('2d')
      if (!context) continue
      drawn.set(index, { pixels: context.getImageData(0, 0, canvas.width, canvas.height), ratio })
    }
  } catch {
    // no pixels: the critic reports what it cannot measure
  }
  if (!drawn.size) return undefined
  return (page, box) => {
    const d = drawn.get(page)
    return d ? sampleGround(d.pixels, d.ratio, box) : undefined
  }
}

function pagesInput(input: Record<string, unknown>, count: number): number[] {
  if (input.pages === undefined) return Array.from({ length: count }, (_, i) => i)
  const pages = input.pages
  if (!Array.isArray(pages) || !pages.length || !pages.every((p) => Number.isInteger(p)))
    throw new AgentSurfaceError('invalid', 'pages must list 0-based page indexes.')
  const outside = (pages as number[]).find((p) => p < 0 || p >= count)
  if (outside !== undefined)
    throw new AgentSurfaceError(
      'invalid',
      `Page ${outside} does not exist; pages run from 0 to ${count - 1}.`,
    )
  return [...new Set(pages as number[])]
}

/** Every finding of the listed pages, measured as the app measures. */
export async function critiqueInApp(
  doc: ArtboardDocument,
  pages: number[],
  style?: StyleRules,
): Promise<{ issues: CriticIssue[]; estimate: boolean }> {
  await loadTextFonts(pages.map((i) => doc.pages[i]!)).catch(() => undefined)
  const pretext = await pretextLayouter()
  const ground = await groundSampler(doc, pages)
  const issues = critiqueWithFixes(doc, {
    layouter: pretext ?? estimateLayouter,
    pages,
    ground,
    ...(pretext ? {} : { estimate: true }),
    ...(style ? { style } : {}),
  })
  return { issues, estimate: !pretext }
}

/**
 * The document as the validator reads it: a picture the editor placed from GladOffice's
 * template or picture site (an address no design op can give) counts as present.
 */
function withPlacedPictures(doc: ArtboardDocument): ArtboardDocument {
  let placed = false
  forEachPictureSource(doc, ({ holder }) => {
    if (holder.src && !/^(data|asset):/i.test(holder.src)) placed = true
  })
  if (!placed) return doc
  const copy = structuredClone(doc)
  forEachPictureSource(copy, ({ field, holder }) => {
    if (holder.src && !/^(data|asset):/i.test(holder.src))
      holder.src = field === 'image' ? '' : 'data:image/png;base64,'
  })
  return copy
}

const TEMPLATE_PICTURES_HINT =
  'These frames still show the template\'s own pictures. Keep one only if it shows this topic; otherwise replace it with a library picture (picture_search, then picture_replace) or empty the frame (src ""). The same picture on several pages repeats: give each page its own or empty the frames.'

/** The template's own pictures still in place (never replaced), by picture. */
export function templatePictures(doc: ArtboardDocument) {
  const byName = new Map<string, { picture: string; ids: string[]; pages: number[] }>()
  doc.pages.forEach((page, index) => {
    const walk = (els: CanvasElement[]) => {
      for (const el of els) {
        if (el.type === 'group') walk(el.children)
        if (el.type !== 'image' || !el.src || !el.pictureOrigin) continue
        if (el.picture !== el.pictureOrigin || el.src.startsWith('data:')) continue
        const entry = byName.get(el.picture) ?? { picture: el.picture, ids: [], pages: [] }
        entry.ids.push(el.id)
        if (!entry.pages.includes(index)) entry.pages.push(index)
        byName.set(el.picture, entry)
      }
    }
    walk(page.elements)
  })
  const pictures = [...byName.values()]
  return pictures.length
    ? { templatePictures: { pictures: pictures.slice(0, 12), hint: TEMPLATE_PICTURES_HINT } }
    : {}
}

/**
 * The pages with a line, rule, outline, chart or diagram within a fifth of the short side of a
 * text: where a crossing hides at contact-sheet size (docs/spec/agent-editors.md, Design critic, views).
 */
function linedPages(doc: ArtboardDocument, pages: number[]): number[] {
  const out: number[] = []
  for (const index of pages) {
    const page = doc.pages[index]!
    const near = 0.2 * Math.min(doc.width, pageHeight(doc, page))
    const texts: number[][] = []
    const lines: number[][] = []
    const walk = (els: CanvasElement[], dx: number, dy: number) => {
      for (const el of els) {
        if (!el || el.hidden) continue
        const box = [el.x + dx, el.y + dy, el.width, el.height]
        if (el.type === 'group') walk(el.children, el.x + dx, el.y + dy)
        else if (el.type === 'text' && el.text?.trim()) texts.push(box)
        else if (el.type === 'line' || el.type === 'chart') lines.push(box)
        else if (el.type === 'shape') {
          const fill =
            typeof el.fill === 'string' &&
            el.fill !== 'transparent' &&
            !/^#[0-9a-f]{6}00$/i.test(el.fill)
          if (!fill && el.strokeWidth > 0) lines.push(box)
          else if (Math.min(el.width, el.height) <= 8) lines.push(box)
        }
      }
    }
    walk(page.elements, 0, 0)
    const gap = (a: number[], b: number[]) =>
      Math.max(
        0,
        a[0]! - (b[0]! + b[2]!),
        b[0]! - (a[0]! + a[2]!),
        a[1]! - (b[1]! + b[3]!),
        b[1]! - (a[1]! + a[3]!),
      )
    if (lines.some((l) => texts.some((t) => gap(l, t) <= near))) out.push(index)
  }
  return out
}

/** Every page drawn small and numbered in one picture; undefined when it cannot be drawn. */
async function contactSheet(doc: ArtboardDocument) {
  try {
    // tiles a little larger than the sheet keeps, so they are drawn down, never up
    const scale = Math.min(1, 1.5 / Math.ceil(Math.sqrt(doc.pages.length)))
    const tiles = []
    for (let index = 0; index < doc.pages.length; index++)
      tiles.push({
        canvas: await drawPage(doc, index, scale, { rulers: false }),
        label: String(index + 1),
      })
    return await canvasImage(sheetCanvas(tiles))
  } catch {
    return undefined
  }
}

/**
 * A video's motion findings and measures (docs/spec/motion/checker.md), loaded on use: the
 * checker and the library pieces' tempos only for a video.
 */
async function motionOf(doc: ArtboardDocument) {
  if (!isVideo(doc)) return undefined
  const [{ motionCheck }, { loadPieceTempos, piecesWithoutTempo }] = await Promise.all([
    import('../video/motion-check'),
    import('../video/piece-tempo'),
  ])
  const tempos = await loadPieceTempos(piecesWithoutTempo(doc))
  const { findings, measures } = motionCheck(doc, {
    tempo: (piece) => tempos.get(piece),
    pictureSize: pictureHeaderSize,
  })
  return { findings: findings.slice(0, MAX_LISTED), measures }
}

/**
 * The rules of the document's style, where it has one and the host gives them; else none.
 * Rules the host could not read (offline before they were cached) leave the check out and say
 * so, never a clean result.
 */
async function styleRulesOf(
  doc: ArtboardDocument,
  design: Pick<DesignService, 'styleRules'> | undefined,
): Promise<{ rules?: StyleRules; unread?: string }> {
  const style = documentStyle(doc)
  if (!style || !design?.styleRules) return {}
  return design.styleRules(style).then(
    (rules) => (rules ? { rules } : {}),
    () => ({
      unread: `not run: the ${style} style's rules could not be read; check again when online`,
    }),
  )
}

/** What Check accessibility finds in a presentation; the contrast is among the critic's issues. */
function accessibilityOf(doc: ArtboardDocument, pages: number[]) {
  if (resolveKind(doc) !== 'deck') return {}
  const found = checkDeck(doc).filter((f) => pages.includes(f.page))
  if (!found.length) return {}
  return {
    accessibility: {
      count: found.length,
      findings: found.slice(0, MAX_LISTED / 2),
    },
  }
}

export async function designCheck(
  doc: ArtboardDocument,
  input: Record<string, unknown>,
  /** text that counts as the user's besides the brief: the document before the run */
  given = '',
  /** the editor's design service: the `style` check's rules (critic-style.ts) */
  design?: Pick<DesignService, 'styleRules'>,
): Promise<ToolExecution> {
  const verdict = checkDesign(withPlacedPictures(doc))
  const pages = pagesInput(input, doc.pages.length)
  const styleRules = await styleRulesOf(doc, design)
  const { issues, estimate } = await critiqueInApp(doc, pages, styleRules.rules)
  const counts = { error: 0, warn: 0, info: 0 }
  for (const i of issues) counts[i.severity]++
  const images = []
  const sheet = input.sheet === true ? await contactSheet(doc) : undefined
  if (sheet) images.push(sheet)
  const drawnPages: number[] = []
  const viewed: number[] = []
  if (input.views === true) {
    // the dock's vision step: pages with findings, then pages where lines run near text
    const byPage = new Map<number, CriticIssue[]>()
    for (const i of issues) byPage.set(i.page, [...(byPage.get(i.page) ?? []), i])
    const wanted = [...new Set([...pages.filter((p) => byPage.has(p)), ...linedPages(doc, pages)])]
    for (const page of wanted.slice(0, MAX_VIEWS)) {
      const marks = (byPage.get(page) ?? []).map((i) => ({
        n: i.n,
        box: i.box,
        severity: i.severity,
      }))
      images.push(
        await canvasImage(await drawPage(doc, page, VIEW_LONG_SIDE / RENDER_LONG_SIDE, { marks })),
      )
      viewed.push(page)
    }
  } else if (input.overlay === true) {
    const byPage = new Map<number, CriticIssue[]>()
    for (const i of issues) byPage.set(i.page, [...(byPage.get(i.page) ?? []), i])
    for (const page of pages.filter((p) => byPage.has(p)).slice(0, MAX_OVERLAYS - images.length)) {
      const marks = byPage.get(page)!.map((i) => ({ n: i.n, box: i.box, severity: i.severity }))
      images.push(await canvasImage(await drawPage(doc, page, 1, { marks })))
      drawnPages.push(page)
    }
  }
  const listed = issues.slice(0, MAX_LISTED)
  const motion = await motionOf(doc)
  const facts =
    typeof input.brief === 'string'
      ? factCheck(pageTexts(doc), `${input.brief}\n${given}`)
      : undefined
  const output = {
    valid: !verdict.errors.length,
    ...verdict,
    counts,
    issues: listed,
    ...(issues.length > listed.length
      ? { truncated: `${issues.length - listed.length} more issue(s); check fewer pages` }
      : {}),
    ...(sheet ? { sheet: 'the first picture: every page, numbered from 1' } : {}),
    ...(viewed.length
      ? {
          views: `pictures ${sheet ? 2 : 1}-${viewed.length + (sheet ? 1 : 0)}: pages ${viewed.map((p) => p + 1).join(', ')} (numbered from 1), issues boxed and numbered, rulers in page px`,
        }
      : {}),
    ...(drawnPages.length
      ? {
          overlay: `pictures of pages ${drawnPages.join(', ')}: issues boxed and numbered, rulers in page px`,
        }
      : {}),
    ...(facts
      ? {
          facts,
          measures: reviewMeasures({ errors: verdict.errors.length + reviewErrors(issues), facts }),
        }
      : {}),
    ...(estimate ? { estimate: true } : {}),
    ...(styleRules.unread ? { styleCheck: styleRules.unread } : {}),
    ...templatePictures(doc),
    ...accessibilityOf(doc, pages),
    // a fail is the motion checker's, not the validator's: the design stays valid
    ...(motion ? { motion } : {}),
  }
  const problems = counts.error + counts.warn
  return {
    output: JSON.stringify(output),
    summary: verdict.errors.length
      ? 'Design has errors'
      : problems
        ? `${problems} design issue(s)`
        : 'Design is valid',
    ...(images.length ? { images } : {}),
  }
}
