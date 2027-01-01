// SPDX-License-Identifier: Apache-2.0
// A screen recording watched for what changes in it (docs/spec/video.md, 15, Where things happen),
// decoded as the video export decodes clips. Runs in a worker (watch-clip.ts) and on the CLI's page.
import { WATCH, changeBetween, moved, type ActionMark } from './action-zooms'
import type { Watched } from './clip-zooms'

/** ms between two frames compared */
const EVERY = 500

/** What is seen in `file`: no marks in a film. Throws when the file cannot be decoded here. */
export async function watchFrames(
  file: Blob,
  progress: (share: number) => void = () => {},
): Promise<Watched> {
  const { BlobSource, CanvasSink, Input, MATROSKA, MP4, QTFF, WEBM } =
    await import('../export/video/media')
  const input = new Input({ source: new BlobSource(file), formats: [WEBM, MATROSKA, MP4, QTFF] })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw new Error('the video cannot be decoded here')
    const marks: ActionMark[] = []
    let before: Uint8ClampedArray | undefined
    let moves = 0
    // a screen at rest has no frames: asked for by time, a change is dated when it came and not
    // when the rest before it began
    const end = (await track.computeDuration()) * 1000
    const times = Array.from({ length: Math.ceil(end / EVERY) }, (_, i) => i * EVERY)
    const sink = new CanvasSink(track, { ...WATCH, fit: 'fill', poolSize: 1 })
    let k = 0
    for await (const frame of sink.canvasesAtTimestamps(times.map((ms) => ms / 1000))) {
      const at = times[k++]!
      progress(k / times.length)
      if (!frame) continue
      const context = frame.canvas.getContext('2d') as CanvasRenderingContext2D
      const { data } = context.getImageData(0, 0, WATCH.width, WATCH.height)
      const mark = before && changeBetween(before, data, at)
      if (mark) marks.push(mark)
      if (before && moved(before, data)) moves++
      before = data
    }
    const film = moves > times.length / 2
    return { marks: film ? [] : marks, aspect: track.displayWidth / track.displayHeight }
  } finally {
    input.dispose()
  }
}
