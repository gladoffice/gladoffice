// SPDX-License-Identifier: Apache-2.0
// Insert › Screen Recording (docs/spec/editors.md, Video and audio): the screen, a window
// or a tab the user shares, recorded by the browser until they stop, as a video file.

interface ScreenRecording {
  /** end the recording (the browser's own Stop sharing ends it too) */
  stop(): void
  /** the recorded clip once it has stopped; null when nothing was recorded */
  done: Promise<File | null>
}

export const canRecordScreen = () =>
  typeof navigator !== 'undefined' &&
  !!navigator.mediaDevices?.getDisplayMedia &&
  typeof MediaRecorder !== 'undefined'

/** what the user shares; rejects when they decline */
export const openScreen = (): Promise<MediaStream> =>
  navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })

/** Ask the user what to share and record it. Rejects when they decline. */
export const startScreenRecording = async (): Promise<ScreenRecording> =>
  recordScreen(await openScreen())

interface RecordingOptions {
  videoBitsPerSecond?: number
  /** ms after which it ends by itself */
  limit?: number
  /** whether it ends by itself at so many bytes */
  full?: (bytes: number) => boolean
  onstart?: () => void
}

/** A recorder's option only Chrome has, and TypeScript not yet; the others pass it over. */
export const keyFramesEvery = (ms: number) => ({ videoKeyFrameIntervalDuration: ms })

/** Record what is shared: WebM where the browser writes it, else MP4 (Safari). */
export function recordScreen(stream: MediaStream, options: RecordingOptions = {}): ScreenRecording {
  try {
    return record(stream, options)
  } catch (err) {
    // the browser's sharing indicator must not stay on for a recording that never began
    for (const track of stream.getTracks()) track.stop()
    throw err
  }
}

function record(
  stream: MediaStream,
  { limit = Infinity, full, onstart, videoBitsPerSecond }: RecordingOptions,
): ScreenRecording {
  const type = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  )
  const recorder = new MediaRecorder(stream, {
    ...(type ? { mimeType: type } : {}),
    ...(videoBitsPerSecond ? { videoBitsPerSecond } : {}),
    // a screen at rest has few of its own, and a long recording is cut at one
    ...keyFramesEvery(5000),
  })
  const chunks: Blob[] = []
  let since = 0
  let bytes = 0
  recorder.onstart = () => {
    since = performance.now()
    onstart?.()
  }
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
    bytes += e.data.size
    // a timer would hardly run: the page is in the background while another window is recorded
    if (recorder.state === 'inactive') return
    if ((since && performance.now() - since >= limit) || full?.(bytes)) stop()
  }
  const done = new Promise<File | null>((resolve) => {
    recorder.onstop = () => {
      for (const track of stream.getTracks()) track.stop()
      const mime = (recorder.mimeType || type || 'video/webm').split(';')[0]!.trim()
      const ext = mime === 'video/mp4' ? 'mp4' : 'webm'
      // the video's name: an English key, shown in the UI language (shownName)
      const name = 'Screen Recording'
      resolve(chunks.length ? new File(chunks, `${name}.${ext}`, { type: mime }) : null)
    }
  })
  const stop = () => {
    if (recorder.state !== 'inactive') recorder.stop()
  }
  stream.getVideoTracks()[0]?.addEventListener('ended', stop)
  recorder.start(1000)
  return { stop, done }
}
