// SPDX-License-Identifier: Apache-2.0
// Frame-sequence export of the SVG editor (docs/spec/svg-editor.md, Export): one PNG per
// planned frame, named frame-0001.png …, stored in a ZIP. The frames stream into the ZIP
// writer one at a time, so only one frame's picture is held besides the archive itself.
import { Zip, ZipPassThrough } from 'fflate'
import type { Project } from '../model/types'
import type { SvgText } from './svg-serialization'
import { frameSvg, type Rasterizer } from './png-export'
import { browserRasterizer } from './rasterize'
import { planFrames } from './video-export'

export interface FrameSequenceOptions {
  scale: number
  /** the project's fps when absent */
  fps?: number
  /** null: transparent frames (PNG with alpha) */
  background: string | null
  signal?: AbortSignal
  onProgress?: (frame: number, total: number) => void
  rasterize?: Rasterizer
  /** the embedded fonts: a frame is an SVG image, which sees no page fonts */
  text?: SvgText
}

/** ms of work between two breaks for the page */
const YIELD_EVERY = 30

/** The animation as a ZIP of PNG frames. Rejects with an AbortError when cancelled. */
export async function exportFrameSequence(
  project: Project,
  options: FrameSequenceOptions,
): Promise<Uint8Array> {
  const { signal } = options
  const rasterize = options.rasterize ?? browserRasterizer
  const plan = planFrames(project, {
    scale: options.scale,
    even: false,
    ...(options.fps ? { fps: options.fps } : {}),
  })
  const digits = Math.max(4, String(plan.count).length)
  const chunks: Uint8Array[] = []
  let failed: Error | null = null
  const zip = new Zip((err, chunk) => {
    if (err) failed = err
    else chunks.push(chunk)
  })
  try {
    let since = performance.now()
    for (let n = 0; n < plan.count; n++) {
      if (signal?.aborted) throw abortError()
      const png = await rasterize(
        frameSvg(project, plan.timeMs(n), options.background, false, options.text),
        plan.width,
        plan.height,
      )
      if (signal?.aborted) throw abortError()
      // PNG is compressed already: stored as it is
      const file = new ZipPassThrough(`frame-${String(n + 1).padStart(digits, '0')}.png`)
      zip.add(file)
      file.push(png, true)
      if (failed) throw failed
      options.onProgress?.(n + 1, plan.count)
      if (performance.now() - since > YIELD_EVERY) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        since = performance.now()
      }
    }
    zip.end()
    if (failed) throw failed
  } catch (err) {
    zip.terminate()
    throw err
  }
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

const abortError = () => new DOMException('Export cancelled', 'AbortError')
