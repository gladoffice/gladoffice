// SPDX-License-Identifier: Apache-2.0
/**
 * The artboard `render` tool (docs/spec/agent-editors.md, Render): pages drawn with the
 * canvas's own `PageRenderer`, as the image export draws them.
 */
import type { ToolExecution } from '@gladoffice/platform'
import {
  canvasImage,
  renderPages,
  renderRatio,
  renderScale,
  renderTool,
} from '@gladoffice/platform/agent-render'
import { ensureDocumentFonts } from '../fonts/loader'
import type { ArtboardDocument } from '../types'
import { pageHeight } from '../utils/pages'

export const ARTBOARD_RENDER = renderTool(
  'Picture of pages (slides) of the open design as the user and its exports see them. pages lists 0-based page indexes, up to 4 (default: the current page). A tall web page is drawn whole; raise scale to read it.',
  {
    pages: {
      type: 'array',
      items: { type: 'integer', minimum: 0 },
      minItems: 1,
      maxItems: 4,
      description: '0-based page indexes (default: the current page)',
    },
  },
)

export async function renderArtboard(
  doc: ArtboardDocument,
  current: number,
  input: Record<string, unknown>,
): Promise<ToolExecution> {
  const scale = renderScale(input)
  const indexes = renderPages(input, doc.pages.length, current, 0)
  const pages = indexes.map((index) => doc.pages[index]!)
  await ensureDocumentFonts({ pages }).catch(() => undefined)
  // the rasterizer (modern-screenshot) loads on the first render
  const { rasterizePageToCanvas, pictureFonts } = await import('../export/rasterize')
  // the pages share their picture fonts: each font file is fetched once
  const fonts = pictureFonts()
  const images = []
  const sizes = []
  for (const [i, page] of pages.entries()) {
    const height = pageHeight(doc, page)
    const canvas = await rasterizePageToCanvas(page, doc.width, height, {
      scale: renderRatio(doc.width, height, scale),
      number: indexes[i]! + 1,
      fonts,
    })
    images.push(await canvasImage(canvas))
    sizes.push(
      `page ${indexes[i]}: ${doc.width}×${height} px drawn at ${canvas.width}×${canvas.height}`,
    )
  }
  return {
    output: `Rendered ${sizes.join('; ')}.`,
    summary: indexes.length === 1 ? `Rendered page ${indexes[0]}` : 'Rendered pages',
    images,
  }
}
