// SPDX-License-Identifier: Apache-2.0
// A screen recording watched for what changes in it (docs/spec/video.md, 15, Where things happen),
// decoded as the video export decodes clips.
import { WATCH, changeBetween, type ActionMark } from './action-zooms'

/** ms between two frames compared */
const EVERY = 500

/** the marks of `file`; none when this browser cannot decode it */
export async function watchClip(file: Blob): Promise<ActionMark[]> {
  const { BlobSource, CanvasSink, Input, MATROSKA, MP4, WEBM } =
    await import('../export/video/media')
  const input = new Input({ source: new BlobSource(file), formats: [WEBM, MATROSKA, MP4] })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) return []
    const marks: ActionMark[] = []
    let before: Uint8ClampedArray | undefined
    // a screen at rest has no frames: asked for by time, a change is dated when it came and not
    // when the rest before it began
    const end = (await track.computeDuration()) * 1000
    const times = Array.from({ length: Math.ceil(end / EVERY) }, (_, i) => i * EVERY)
    const sink = new CanvasSink(track, { ...WATCH, fit: 'fill', poolSize: 1 })
    let k = 0
    for await (const frame of sink.canvasesAtTimestamps(times.map((ms) => ms / 1000))) {
      const at = times[k++]!
      if (!frame) continue
      const context = frame.canvas.getContext('2d') as CanvasRenderingContext2D
      const { data } = context.getImageData(0, 0, WATCH.width, WATCH.height)
      const mark = before && changeBetween(before, data, at)
      if (mark) marks.push(mark)
      before = data
    }
    return marks
  } finally {
    input.dispose()
  }
}
