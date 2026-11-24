// SPDX-License-Identifier: Apache-2.0
/**
 * The Code & Text `render` tool (docs/spec/agent-editors.md, Render): the preview pane
 * of a Markdown, HTML, CSV or SVG file as the user sees it.
 */
import type { ToolExecution } from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { contentOf } from '@gladoffice/ui/content-frame'
import {
  RENDER_LONG_SIDE,
  canvasImage,
  renderRatio,
  renderScale,
  renderTool,
  svgCanvas,
} from '@gladoffice/platform/agent-render'

export const TEXT_RENDER = renderTool(
  "Picture of the preview pane (Markdown, HTML, CSV or SVG files) as the user sees it: the top of the preview, the pane's size.",
  {},
)

/** `preview` is the preview pane's picture (SVG) or frame, null while it is hidden. */
export async function renderPreview(
  preview: HTMLElement | null,
  input: Record<string, unknown>,
  /** the step's summary in the interface language */
  summary = 'Rendered the preview',
): Promise<ToolExecution> {
  const scale = renderScale(input)
  if (!preview)
    throw new AgentSurfaceError(
      'unsupported',
      'The preview is hidden or this file type has none; the user can turn the preview on.',
    )
  if (preview instanceof HTMLImageElement) {
    await preview.decode()
    const width = preview.naturalWidth || preview.width || RENDER_LONG_SIDE
    const height = preview.naturalHeight || preview.height || RENDER_LONG_SIDE
    const ratio = renderRatio(width, height, scale)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * ratio))
    canvas.height = Math.max(1, Math.round(height * ratio))
    const context = canvas.getContext('2d')
    if (!context) throw new AgentSurfaceError('unsupported', 'The picture could not be drawn.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(preview, 0, 0, canvas.width, canvas.height)
    return {
      output: `Rendered the SVG preview (${width}×${height}) at ${canvas.width}×${canvas.height}.`,
      summary,
      images: [await canvasImage(canvas)],
    }
  }
  const frame = preview as HTMLIFrameElement
  // The preview is on the content origin, out of reach (docs/spec/architecture.md, Outside
  // content): its page, sanitised and with no script, is drawn again for the picture in a
  // hidden frame that runs nothing either, from the top.
  const html = contentOf(frame)?.html
  if (typeof html !== 'string')
    throw new AgentSurfaceError('unsupported', 'The preview is not ready yet.')
  const width = frame.clientWidth
  const height = frame.clientHeight
  const copy = await drawnCopy(html, width, height)
  try {
    return await capture(copy, width, height, scale, summary)
  } finally {
    copy.remove()
  }
}

/** a hidden frame with the preview's page, no script and no network (its own CSP), loaded */
async function drawnCopy(html: string, width: number, height: number): Promise<HTMLIFrameElement> {
  const copy = document.createElement('iframe')
  copy.setAttribute('sandbox', 'allow-same-origin')
  copy.setAttribute('aria-hidden', 'true')
  copy.tabIndex = -1
  copy.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;height:${height}px;border:0`
  const loaded = new Promise((done) => copy.addEventListener('load', done, { once: true }))
  copy.srcdoc = trustedHtml(html)
  document.body.append(copy)
  await loaded
  return copy
}

async function capture(
  frame: HTMLIFrameElement,
  width: number,
  height: number,
  scale: number,
  summary: string,
): Promise<ToolExecution> {
  const doc = frame.contentDocument
  if (!doc?.documentElement)
    throw new AgentSurfaceError('unsupported', 'The preview is not ready yet.')
  const total = doc.documentElement.scrollHeight
  // loaded only when the AI renders a preview
  const [{ domToForeignObjectSvg }, { pictureFonts }] = await Promise.all([
    import('modern-screenshot'),
    import('@gladoffice/fonts/picture'),
  ])
  const svg = await domToForeignObjectSvg(doc.documentElement, {
    width,
    height,
    // only the font slices the preview draws (docs/spec/fonts.md, Exports): every slice
    // of every family can be too large a picture for WebKit
    font: await pictureFonts()(doc.documentElement),
    // the preview loads nothing remote; neither does its picture
    fetchFn: async (url) => (/^(data|blob):/i.test(url) ? false : 'data:,'),
  })
  const ratio = renderRatio(width, height, scale)
  const canvas = await svgCanvas(svg, width, height, ratio)
  return {
    output: `Rendered the top of the preview (${width}×${height} CSS px of ${total}) at ${canvas.width}×${canvas.height}.`,
    summary,
    images: [await canvasImage(canvas)],
  }
}
