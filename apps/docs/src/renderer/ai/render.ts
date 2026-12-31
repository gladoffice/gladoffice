// SPDX-License-Identifier: Apache-2.0
/**
 * The Docs `render` tool (docs/spec/docs-shared-agent.md, Render): pages of the
 * pagination preview, drawn as the PDF export draws its page pictures but with their
 * text. A closed preview opens for the render and closes again. The tool's definition,
 * which the catalog lists at once, is `./render-tool`; this module loads with the first call.
 */
import type { Editor } from '@tiptap/core'
import type { AgentImage, AgentProgress, ToolExecution } from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import {
  bytesImage,
  canvasImage,
  renderPages,
  renderRatio,
  renderScale,
  ruledCanvas,
  ruledRatio,
} from '@gladoffice/platform/agent-render'
import { waitForFullContent } from '@gladoffice/docs-core/phased-content'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { documentFonts } from '../gladoffice-fonts'
import { isBlankPicture } from './blank-picture'
import type { DocsPagePreview } from './render-tool'

/** How long a preview that was just opened may take to lay out its first page. */
const PREVIEW_WAIT_MS = 15_000

const previewPages = (doc: Document) =>
  Array.from(doc.querySelectorAll<HTMLElement>('.pagination-preview .pv-page'))

/** Pages in the preview, waiting for a freshly opened one to lay them out and settle. */
async function laidOutPages(doc: Document, signal: AbortSignal): Promise<HTMLElement[]> {
  const deadline = Date.now() + PREVIEW_WAIT_MS
  let previous = -1
  for (;;) {
    if (signal.aborted) throw new AgentSurfaceError('stale', 'The run was stopped.')
    const count = previewPages(doc).length
    // the preview lays pages out in passes: the count holds still once it is done
    if (count > 0 && count === previous) return previewPages(doc)
    if (Date.now() > deadline)
      throw new AgentSurfaceError('unsupported', 'The page preview did not lay out the pages.')
    previous = count
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
}

/** How long a blank render of a document with content waits before it tries again. */
const RETRY_MS = 1500

/** No text and no picture, table or other object: a blank page is all there is. */
function documentIsEmpty(editor: Editor): boolean {
  let empty = true
  editor.state.doc.descendants((node) => {
    if (!empty) return false
    if ((node.isText && node.text!.trim()) || (node.isLeaf && !node.isText && node.isAtom))
      empty = false
    return empty
  })
  return empty
}

const PT_PER_PX = 0.75

/** a page picture with rulers in points, for a page of `width` × `height` CSS px */
async function ruledPicture(
  jpeg: Uint8Array,
  [width, height]: readonly [number, number],
  grid: boolean,
): Promise<AgentImage> {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }))
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvasImage(ruledCanvas(canvas, width * PT_PER_PX, height * PT_PER_PX, { grid }))
}

/** The first preview page on screen, else the first page (0-based). */
function pageInView(pages: readonly HTMLElement[]): number {
  const view = pages[0]?.ownerDocument.defaultView
  const index = pages.findIndex((page) => {
    const box = page.getBoundingClientRect()
    return box.bottom > 0 && box.top < (view?.innerHeight ?? 0)
  })
  return Math.max(0, index)
}

export async function renderDocs(
  editor: Editor,
  preview: DocsPagePreview,
  input: Record<string, unknown>,
  signal: AbortSignal,
  isCurrent: () => boolean,
  /** Each step reports, which keeps a slow render's call alive (agent-rpc.md, Long calls). */
  progress: (progress: AgentProgress) => void = () => {},
): Promise<ToolExecution> {
  const scale = renderScale(input)
  const doc = editor.view.dom.ownerDocument
  // the preview lays out the whole document
  await waitForFullContent(editor.view)
  const opened = !preview.shown
  if (opened) preview.show(true)
  try {
    const pages = await laidOutPages(doc, signal)
    const indexes = renderPages(input, pages.length, opened ? 0 : pageInView(pages), 1)
    progress({ done: 0, total: indexes.length })
    const { sheetPictures } = await import('../../web/pdf-export/render')
    const rulers = input.rulers === true
    /** the CSS px size of each drawn page */
    let sizes: (readonly [number, number])[] = []
    const draw = async () => {
      sizes = []
      try {
        return await sheetPictures(
          indexes.map((index) => pages[index]!),
          () => isCurrent() && !signal.aborted,
          documentFonts(editor),
          (width, height) => {
            sizes.push([width, height])
            return rulers
              ? ruledRatio(width * PT_PER_PX, height * PT_PER_PX, scale) * PT_PER_PX
              : renderRatio(width, height, scale)
          },
          (done, total) => progress({ done, total }),
        )
      } catch (error) {
        if (error instanceof Error && error.name === 'PdfExportCancelled')
          throw new AgentSurfaceError(
            'stale',
            'The document or its preview changed during the render.',
          )
        throw error
      }
    }
    const blanks = async (pictures: Uint8Array[]) =>
      Promise.all(pictures.map((jpeg) => isBlankPicture(jpeg)))
    let pictures = await draw()
    let blank = await blanks(pictures)
    const empty = documentIsEmpty(editor)
    // the one page of a document with content came out blank: the preview had not
    // caught up with the document, so it tries once more and then says so
    if (!empty && pages.length === 1 && blank.every(Boolean)) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
      if (signal.aborted) throw new AgentSurfaceError('stale', 'The run was stopped.')
      pictures = await draw()
      blank = await blanks(pictures)
      if (blank.every(Boolean))
        throw new AgentSurfaceError(
          'stale',
          'The page preview showed no content although the document has content; nothing was rendered. Render again in a moment, and do not describe the page until a render shows it.',
        )
    }
    const images: AgentImage[] = rulers
      ? await Promise.all(
          pictures.map((jpeg, i) => ruledPicture(jpeg, sizes[i]!, input.grid === true)),
        )
      : pictures.map((jpeg) => bytesImage(jpeg, 'image/jpeg'))
    const numbers = indexes.map((index) => index + 1)
    const blankNumbers = numbers.filter((_, i) => blank[i])
    const note = !blankNumbers.length
      ? ''
      : empty
        ? ' The document is empty, so the page is blank.'
        : ` Page${blankNumbers.length > 1 ? 's' : ''} ${blankNumbers.join(', ')} ${blankNumbers.length > 1 ? 'are' : 'is'} blank.`
    return {
      output: `Rendered page${numbers.length > 1 ? 's' : ''} ${numbers.join(', ')} of ${pages.length}.${note}`,
      summary: t(numbers.length === 1 ? 'aiSumRenderedPage' : 'aiSumRenderedPages', {
        pages: numbers.join(', '),
      }),
      images,
    }
  } finally {
    if (opened) preview.show(false)
  }
}
