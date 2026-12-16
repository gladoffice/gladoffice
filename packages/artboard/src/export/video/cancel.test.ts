// SPDX-License-Identifier: Apache-2.0
// Cancel reaches a video export at every await before the frames start (docs/spec/video.md):
// a Cancel pressed while the caption font loads ends the export, and no worker starts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage } from '../../utils/factory'
import type { ArtboardDocument } from '../../types'

let fontLoaded: (() => void) | undefined
vi.mock('./captions', () => ({
  captionSpans: () => [{ start: 0, end: 1000, text: 'Hello' }],
  captionMeasurer: () => new Promise((resolve) => (fontLoaded = () => resolve(undefined))),
  captionPicture: async () => null,
}))
vi.mock('./encoder', async (original) => ({
  ...(await original<typeof import('./encoder')>()),
  browserEncoders: async () => ({}),
  chooseEncoder: async () => ({ kind: 'webcodecs', container: 'mp4', codec: 'avc1.640028' }),
}))

afterEach(() => vi.unstubAllGlobals())

describe('video export cancel', () => {
  it('a Cancel while the caption font loads ends the export before a worker starts', async () => {
    const made = vi.fn()
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          made()
        }
        postMessage() {}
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
    const page = { ...createPage(), advanceAfter: 1000 }
    const doc: ArtboardDocument = {
      ...createDocument({ width: 640, height: 360 }),
      kind: 'video',
      pages: [page],
    }
    const job = new AbortController()
    const exporting = exportVideo(
      doc,
      { format: 'mp4', resolution: 'page', fps: 10, perPage: 1000, pages: [0], captions: true },
      { onProgress: () => {}, signal: job.signal },
    )
    await vi.waitFor(() => expect(fontLoaded).toBeDefined())
    job.abort()
    fontLoaded!()
    await expect(exporting).rejects.toMatchObject({ name: 'AbortError' })
    expect(made).not.toHaveBeenCalled()
  })

  it('a Cancel ends the export while the caption font never arrives', async () => {
    fontLoaded = undefined
    const { exportVideo } = await import('./index')
    const page = { ...createPage(), advanceAfter: 1000 }
    const doc: ArtboardDocument = {
      ...createDocument({ width: 640, height: 360 }),
      kind: 'video',
      pages: [page],
    }
    const job = new AbortController()
    const exporting = exportVideo(
      doc,
      { format: 'mp4', resolution: 'page', fps: 10, perPage: 1000, pages: [0], captions: true },
      { onProgress: () => {}, signal: job.signal },
    )
    await vi.waitFor(() => expect(fontLoaded).toBeDefined())
    // the font request stays pending: Cancel alone ends the export
    job.abort()
    await expect(exporting).rejects.toMatchObject({ name: 'AbortError' })
  }, 5000)

  it('a Cancel while the worker finishes the file is not undone by its finished file', async () => {
    let started: (() => void) | undefined
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: ((e: { data: unknown }) => void) | null = null
        constructor() {
          started = () => undefined
        }
        // the worker had finished the file when the Cancel reached it
        postMessage(msg: { type: string }) {
          if (msg.type === 'cancel')
            this.onmessage?.({ data: { type: 'done', blob: new Blob(['mp4']), ext: 'mp4' } })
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
    const page = { ...createPage(), advanceAfter: 1000 }
    const doc: ArtboardDocument = {
      ...createDocument({ width: 640, height: 360 }),
      kind: 'video',
      pages: [page],
    }
    const job = new AbortController()
    const exporting = exportVideo(
      doc,
      { format: 'mp4', resolution: 'page', fps: 10, perPage: 1000, pages: [0] },
      { onProgress: () => {}, signal: job.signal },
    )
    await vi.waitFor(() => expect(started).toBeDefined())
    job.abort()
    await expect(exporting).rejects.toMatchObject({ name: 'AbortError' })
  }, 5000)
})
