// SPDX-License-Identifier: Apache-2.0
/**
 * The Sheets `render` tool (docs/spec/sheets-agent.md, Render): the grid as the user
 * sees it (Univer's canvas with the floating charts and pictures over it), or the active
 * sheet laid out as it prints (the Print and Export PDF pages).
 */
import { IRenderManagerService } from '@univerjs/engine-render'
import type { AgentImage, ToolExecution } from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import {
  MAX_RENDER_PAGES,
  bytesImage,
  canvasImage,
  fitCanvas,
  renderRatio,
  renderScale,
  renderTool,
} from '@gladoffice/platform/agent-render'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { OpExecutorContext } from '../op-executor'
import { queueCtxVisualInstall } from '../visual-actions'

export const SHEETS_RENDER = renderTool(
  'Picture of the active sheet. Without range or print: the grid as the user sees it now (the visible rows and columns, charts, pictures and the selection). range (A1 on the active sheet, e.g. A1:H40) or print: true lays it out as it prints, with its Page Layout settings, and returns up to 4 pages.',
  {
    range: {
      type: 'string',
      description: 'A1 range on the active sheet to lay out as printed, e.g. A1:H40',
    },
    print: {
      type: 'boolean',
      description: 'Lay out the active sheet (its print area, else its used range) as printed',
    },
  },
)

/** how long a render waits for Univer to size a grid that is on screen */
const GRID_WAIT_MS = 5000

const A1_RANGE = /^\$?[A-Z]{1,3}\$?[1-9]\d{0,6}(:\$?[A-Z]{1,3}\$?[1-9]\d{0,6})?$/i

export async function renderSheet(
  ctx: OpExecutorContext,
  input: Record<string, unknown>,
): Promise<ToolExecution> {
  const scale = renderScale(input)
  const { range, print } = input
  if (range !== undefined && (typeof range !== 'string' || !A1_RANGE.test(range.trim())))
    throw new AgentSurfaceError('invalid', 'range must be an A1 range such as A1:H40.')
  if (print !== undefined && typeof print !== 'boolean')
    throw new AgentSurfaceError('invalid', 'print must be true or false.')
  const worksheet = ctx.workbook.getActiveSheet()
  if (!worksheet) throw new AgentSurfaceError('stale', 'No sheet is active.')
  const name = worksheet.getSheetName()
  if (range === undefined && !print) {
    let canvas: HTMLCanvasElement
    let image: AgentImage
    try {
      const grid = await visibleGrid(ctx)
      if (!grid) {
        // a background tab's frame is hidden, so its grid has no size: the active sheet
        // is laid out as printed instead (an AI that made the tab can still look at it)
        const printed = await printedPages(ctx, worksheet, name, undefined, scale)
        return {
          ...printed,
          output: `This tab is in the background, so its grid is not on screen; the active sheet is shown as printed. ${printed.output}`,
        }
      }
      canvas = fitCanvas(grid, scale)
      image = await canvasImage(canvas)
    } catch (error) {
      // WebKit taints the grid canvas (Univer draws SVG pictures into it): the visible
      // cells are laid out as printed instead
      if (!(error instanceof DOMException && error.name === 'SecurityError')) throw error
      const visible = worksheet.getVisibleRange()
      if (!visible) throw new AgentSurfaceError('unsupported', 'The grid is not on screen.')
      const cells = `${columnLabel(visible.startColumn)}${visible.startRow + 1}:${columnLabel(visible.endColumn)}${visible.endRow + 1}`
      const printed = await printedPages(ctx, worksheet, name, cells, scale)
      return {
        ...printed,
        output: `This browser cannot copy the grid picture; the visible cells ${cells} are shown as printed. ${printed.output}`,
      }
    }
    return {
      output: `Rendered the visible grid of sheet "${name}" at ${canvas.width}×${canvas.height}.`,
      summary: 'Rendered the grid',
      images: [image],
    }
  }
  return printedPages(
    ctx,
    worksheet,
    name,
    typeof range === 'string' ? range.trim() : undefined,
    scale,
  )
}

/**
 * Univer's canvas, with the floating charts and pictures it shows drawn over it; null
 * when the grid has no size (the tab is in the background).
 */
async function visibleGrid(ctx: OpExecutorContext): Promise<HTMLCanvasElement | null> {
  let grid: HTMLCanvasElement | undefined
  try {
    grid = ctx.runtime.univer
      .__getInjector()
      .get(IRenderManagerService)
      .getRenderById(ctx.workbook.getId())
      ?.engine.getCanvasElement()
  } catch {
    // no renderer: a workbook without a view
  }
  if (!grid) throw new AgentSurfaceError('unsupported', 'The grid is not on screen.')
  // Univer sizes its canvas a frame or more after the grid shows: a render of a new sheet on
  // a busy machine gave the AI a 1×1 picture (web.yml burn-in, 2026-12-20). A hidden window
  // paints no frames, so Univer would never size it
  const deadline = performance.now() + GRID_WAIT_MS
  while (
    !document.hidden &&
    grid.width <= 1 &&
    grid.getBoundingClientRect().width > 1 &&
    performance.now() < deadline
  )
    await nextPaint()
  if (grid.width <= 1 || grid.height <= 1) return null
  const out = document.createElement('canvas')
  out.width = grid.width
  out.height = grid.height
  const context = out.getContext('2d')
  if (!context) throw new AgentSurfaceError('unsupported', 'The grid could not be drawn.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, out.width, out.height)
  context.drawImage(grid, 0, 0)
  const bounds = grid.getBoundingClientRect()
  const ratio = grid.width / Math.max(1, bounds.width)
  const floats = Array.from(document.querySelectorAll<HTMLElement>('[data-print-visual]')).filter(
    (node) => {
      const box = node.getBoundingClientRect()
      return (
        box.width > 0 &&
        box.right > bounds.left &&
        box.left < bounds.right &&
        box.bottom > bounds.top &&
        box.top < bounds.bottom
      )
    },
  )
  if (floats.length) {
    // loaded only when a render shows a chart or picture
    const [{ domToCanvas }, { pictureFonts }] = await Promise.all([
      import('modern-screenshot'),
      import('@gladoffice/fonts/picture'),
    ])
    const pictureFont = pictureFonts()
    for (const node of floats) {
      const box = node.getBoundingClientRect()
      const picture = await domToCanvas(node, { scale: ratio, font: await pictureFont(node) })
      context.drawImage(
        picture,
        (box.left - bounds.left) * ratio,
        (box.top - bounds.top) * ratio,
        box.width * ratio,
        box.height * ratio,
      )
    }
  }
  return out
}

/** The active sheet (or `range` of it) as print pages, the first MAX_RENDER_PAGES of them. */
async function printedPages(
  ctx: OpExecutorContext,
  worksheet: NonNullable<ReturnType<OpExecutorContext['workbook']['getActiveSheet']>>,
  name: string,
  range: string | undefined,
  scale: number,
): Promise<ToolExecution> {
  if (!ctx.state.flags.preloadComplete)
    throw new AgentSurfaceError(
      'busy',
      'The workbook has not finished loading; render the visible grid or retry shortly.',
    )
  // the print layout loads with the first printed render, out of Sheets' first open; a failed
  // load is the call's error as it stands, not a layout refusal
  const { sheetPrintPayload } = await import('../page-layout-actions')
  let payload
  try {
    payload = await sheetPrintPayload(
      { requestVisualInstall: () => queueCtxVisualInstall(ctx.visualContext(), ctx.runtime) },
      worksheet,
      ctx.state,
      range ? [range] : undefined,
    )
  } catch (error) {
    // PrintError: nothing to print, or too many cells
    throw new AgentSurfaceError(
      'invalid',
      error instanceof Error ? error.message : 'The sheet could not be laid out.',
    )
  }
  const [
    { preparePictureFrame },
    { ownOriginDataUrl, pagePictures },
    { pagePicture },
    { pictureFonts },
  ] = await Promise.all([
    import('../../web/print-pages'),
    import('@gladoffice/pdf-text/page-svg'),
    import('@gladoffice/pdf-text'),
    import('@gladoffice/fonts/picture'),
  ])
  // its own frame: a print the user started keeps the shared print frame
  const frame = await preparePictureFrame(payload)
  try {
    const doc = frame.contentDocument
    if (!doc) throw new AgentSurfaceError('unsupported', 'The print layout could not be prepared.')
    const pages = Array.from(doc.querySelectorAll<HTMLElement>('.sheet-page'))
    const images: AgentImage[] = []
    const pictureFont = pictureFonts()
    for (const page of pages.slice(0, MAX_RENDER_PAGES)) {
      const { width, height } = page.getBoundingClientRect()
      // the frame's markup and stylesheets, as Export PDF draws its pages (print-pages.ts);
      // the font slices of this page alone, not of every page a large range lays out
      const font = await pictureFont(page)
      const svg = await pagePictures(doc.body, font ? font.cssText : '', ownOriginDataUrl).svg(page)
      // the sandboxed frame decodes no pictures itself: pagePicture draws here
      const jpeg = await pagePicture(page, svg, renderRatio(width, height, scale))
      images.push(bytesImage(jpeg, 'image/jpeg'))
    }
    const shown =
      pages.length > MAX_RENDER_PAGES
        ? `the first ${MAX_RENDER_PAGES} of ${pages.length} printed pages`
        : `${pages.length} printed page(s)`
    return {
      output: `Rendered ${shown} of ${range ? `${range} on ` : ''}sheet "${name}".${payload.visualsMissing ? ' Some charts or pictures were not ready and are missing; render again.' : ''}`,
      summary: 'Rendered the print layout',
      images,
    }
  } finally {
    frame.remove()
  }
}
