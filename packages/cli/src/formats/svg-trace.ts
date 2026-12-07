// SPDX-License-Identifier: Apache-2.0
/**
 * svg_apply's traceImage on the command line (docs/spec/svg-editor.md, AI, Outside agents):
 * the image layer's embedded picture decoded as `image read` decodes it, then traced by the
 * Trace image pipeline the app's worker runs (`@gladoffice/trace-wasm/headless`), in Node.
 */
import { readFileSync } from 'node:fs'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import type { HrefTracer } from '@gladoffice/svg/agent-ops'
import { traceRgba } from '@gladoffice/trace-wasm/headless'
import type { CommandContext } from '../registry'
import { traceWasmPath } from '../resources'
import type { PictureBrowser } from './image-browser'
import { loadPicture } from './image-file'

export function svgTracer(browser: PictureBrowser, ctx: CommandContext): HrefTracer {
  return async (href, request) => {
    if (!href.startsWith('data:'))
      throw new Error('it is not embedded in the drawing (a data: URL); embed it, then trace it')
    const wasm = traceWasmPath()
    if (!wasm)
      throw new Error('the image tracer (trace.wasm) is not built: run `bun run build:wasm`')
    const { doc } = await loadPicture('picture', browser, ctx, dataUrlBytes(href))
    return traceRgba(readFileSync(wasm), doc.flatten(), request)
  }
}
