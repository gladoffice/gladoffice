// SPDX-License-Identifier: Apache-2.0
// Captions off in the Export dialog, or `--no-captions` in the CLI (docs/spec/video.md, 6 and
// 10): the frames the worker draws get no caption to burn in. The worker is stubbed; the job
// it is handed is what draws the frames (run.ts draws a caption only from `job.captions`).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage } from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import type { VideoJob } from './run'

vi.mock('./captions', async (original) => ({
  ...(await original<typeof import('./captions')>()),
  // the caption face needs a browser's fonts
  captionMeasurer: async () => undefined,
}))
vi.mock('./encoder', async (original) => ({
  ...(await original<typeof import('./encoder')>()),
  browserEncoders: async () => ({}),
  chooseEncoder: async () => ({ kind: 'webcodecs', container: 'mp4', codec: 'avc1.640028' }),
}))

afterEach(() => vi.unstubAllGlobals())

/** the job `exportVideo` hands its worker, which answers at once */
async function jobOf(doc: ArtboardDocument, captions: boolean): Promise<VideoJob> {
  let job: VideoJob | undefined
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: ((e: { data: unknown }) => void) | null = null
      postMessage(msg: { type: string; job?: VideoJob }) {
        if (msg.type !== 'start') return
        job = msg.job
        queueMicrotask(() =>
          this.onmessage?.({ data: { type: 'done', blob: new Blob([]), ext: 'mp4' } }),
        )
      }
      terminate() {}
    },
  )
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return null
      }
    },
  )
  const { exportVideo } = await import('./index')
  await exportVideo(
    doc,
    { format: 'mp4', resolution: 'page', fps: 10, perPage: 1000, pages: [0], captions },
    { onProgress: () => {} },
  )
  return job!
}

describe('captions in the exported frames', () => {
  it('a video exported with Captions off burns no caption into its frames', async () => {
    const doc: ArtboardDocument = {
      ...createDocument({ width: 640, height: 360 }),
      kind: 'video',
      pages: [{ ...createPage(), advanceAfter: 1000 }],
      captions: { cues: [{ id: 'a', start: 200, end: 800, text: 'Private note' }] },
    }
    expect((await jobOf(doc, true)).captions).toEqual([
      expect.objectContaining({ cue: 0, start: 200, end: 800 }),
    ])
    expect((await jobOf(doc, false)).captions).toBeUndefined()
  })
})
