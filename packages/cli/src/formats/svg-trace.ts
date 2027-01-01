// SPDX-License-Identifier: Apache-2.0
/**
 * svg_apply's traceImage on the command line (docs/spec/svg-editor.md, AI, Outside agents):
 * the image layer's embedded picture decoded as `image read` decodes it, then traced by the
 * Trace image pipeline the app's worker runs (`@gladoffice/trace-wasm/headless`), in Node;
 * keepText with the recognizer and the fonts `image apply`'s recognizeText uses.
 */
import { readFileSync } from 'node:fs'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import type { HrefTracer } from '@gladoffice/svg/agent-ops'
import type { OcrRead } from '@gladoffice/image-editor/agent/ocr'
import { keptText, QUALITY_EDGE } from '@gladoffice/trace-wasm'
import { downscale, traceRgba } from '@gladoffice/trace-wasm/headless'
import type { CommandContext } from '../registry'
import { configureLocalFontFiles, traceWasmPath } from '../resources'
import type { PictureBrowser } from './image-browser'
import { loadPicture } from './image-file'

async function keepText(picture: Pixels, language: string, ctx: CommandContext) {
  const { loadRecognizer, readPixels } = await import('./ocr-node')
  // before ocr-lift, which imports it: the drawing's jsdom is installed by now
  await loadRecognizer()
  const [{ liftText }, { takeOut }] = await Promise.all([
    import('@gladoffice/image-editor/ocr-lift'),
    import('@gladoffice/image-editor/ocr-take-out'),
  ])
  configureLocalFontFiles()
  const size = downscale(picture, QUALITY_EDGE.high)
  const read: OcrRead = (pixels, code) => readPixels(pixels, code, ctx)
  const lifted = await liftText(size, { read, language, take: takeOut })
  return lifted && { ...lifted, size }
}

export function svgTracer(browser: PictureBrowser, ctx: CommandContext): HrefTracer {
  return async (href, request) => {
    if (!href.startsWith('data:'))
      throw new Error('it is not embedded in the drawing (a data: URL); embed it, then trace it')
    const wasm = traceWasmPath()
    if (!wasm)
      throw new Error('the image tracer (trace.wasm) is not built: run `bun run build:wasm`')
    const { doc } = await loadPicture('picture', browser, ctx, dataUrlBytes(href))
    const picture = doc.flatten()
    const kept = request.keepText
      ? await keptText(() => keepText(picture, request.language ?? 'eng', ctx))
      : undefined
    return traceRgba(readFileSync(wasm), picture, request, kept)
  }
}
