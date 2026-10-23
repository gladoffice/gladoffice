// SPDX-License-Identifier: Apache-2.0
/**
 * The in-app `design_check` (docs/spec/agent-editors.md, Design critic): the validator
 * verdict and the critic's findings, measured with Pretext and the faces the text draws
 * with, the ground behind text on pictures measured on the page drawn without its text, and
 * optionally an overlay picture of each page with its findings boxed and numbered.
 */
import type { ToolExecution } from '@gladoffice/platform'
import { canvasImage } from '@gladoffice/platform/agent-render'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { loadTextFonts } from '../keep/measure'
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { pageHeight } from '../utils/pages'
import {
  critiqueDesign,
  estimateLayouter,
  picturePages,
  type Box,
  type CriticIssue,
  type GroundSample,
  type TextLayouter,
} from './critic'
import { drawPage } from './render'
import { checkDesign } from './validate'

/** issues listed in a result */
export const MAX_LISTED = 60
/** overlay pictures a call returns (agent-core MAX_TOOL_IMAGES) */
const MAX_OVERLAYS = 4
/** pages whose ground is drawn for one check; the others are composited from their fills */
const MAX_GROUNDS = 16
/** the long side of a ground picture */
const GROUND_LONG_SIDE = 640

/** Pretext, laying out lines as the canvas draws them; undefined where there is no canvas. */
export async function pretextLayouter(): Promise<TextLayouter | undefined> {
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
          { whiteSpace: 'pre-wrap' },
        )
        const lines: string[] = []
        let width = 0
        walkRichInlineLineRanges(prepared, maxWidth, (range) => {
          width = Math.max(width, range.width)
          lines.push(
            materializeRichInlineLineRange(prepared, range)
              .fragments.map((f) => f.text)
              .join(''),
          )
        })
        return { lines: lines.length ? lines : [''], width }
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
  const lums: number[] = []
  for (let y = y0; y < y1; y += stride)
    for (let x = x0; x < x1; x += stride) {
      const i = (y * pixels.width + x) * 4
      const d = pixels.data
      lums.push(0.2126 * LINEAR[d[i]!]! + 0.7152 * LINEAR[d[i + 1]!]! + 0.0722 * LINEAR[d[i + 2]!]!)
    }
  lums.sort((a, b) => a - b)
  const mean = lums.reduce((s, v) => s + v, 0) / lums.length
  const std = Math.sqrt(lums.reduce((s, v) => s + (v - mean) ** 2, 0) / lums.length)
  return {
    lo: lums[Math.floor(lums.length * 0.1)]!,
    hi: lums[Math.min(lums.length - 1, Math.floor(lums.length * 0.9))]!,
    std,
  }
}

/**
 * The page with its text transparent: what stands behind each text. The text stays, so an
 * auto-layout page keeps its layout.
 */
function withoutText(page: Page): Page {
  const strip = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) =>
      el.type === 'text'
        ? { ...el, opacity: 0 }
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
      const canvas = await rasterizePageToCanvas(withoutText(page), doc.width, height, {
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
): Promise<{ issues: CriticIssue[]; estimate: boolean }> {
  await loadTextFonts(pages.map((i) => doc.pages[i]!)).catch(() => undefined)
  const pretext = await pretextLayouter()
  const ground = await groundSampler(doc, pages)
  const issues = critiqueDesign(doc, {
    layouter: pretext ?? estimateLayouter,
    pages,
    ground,
    ...(pretext ? {} : { estimate: true }),
  })
  return { issues, estimate: !pretext }
}

export async function designCheck(
  doc: ArtboardDocument,
  input: Record<string, unknown>,
): Promise<ToolExecution> {
  const verdict = checkDesign(doc)
  const pages = pagesInput(input, doc.pages.length)
  const { issues, estimate } = await critiqueInApp(doc, pages)
  const counts = { error: 0, warn: 0, info: 0 }
  for (const i of issues) counts[i.severity]++
  const images = []
  const drawnPages: number[] = []
  if (input.overlay === true) {
    const byPage = new Map<number, CriticIssue[]>()
    for (const i of issues) byPage.set(i.page, [...(byPage.get(i.page) ?? []), i])
    for (const page of pages.filter((p) => byPage.has(p)).slice(0, MAX_OVERLAYS)) {
      const marks = byPage.get(page)!.map((i) => ({ n: i.n, box: i.box, severity: i.severity }))
      images.push(await canvasImage(await drawPage(doc, page, 1, { marks })))
      drawnPages.push(page)
    }
  }
  const listed = issues.slice(0, MAX_LISTED)
  const output = {
    valid: !verdict.errors.length,
    ...verdict,
    counts,
    issues: listed,
    ...(issues.length > listed.length
      ? { truncated: `${issues.length - listed.length} more issue(s); check fewer pages` }
      : {}),
    ...(drawnPages.length
      ? {
          overlay: `pictures of pages ${drawnPages.join(', ')}: issues boxed and numbered, rulers in page px`,
        }
      : {}),
    ...(estimate ? { estimate: true } : {}),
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
