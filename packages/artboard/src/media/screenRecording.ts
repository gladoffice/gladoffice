// SPDX-License-Identifier: Apache-2.0
// Insert › Screen Recording (docs/spec/editors.md, Video and audio): the screen, a window
// or a tab the user shares, recorded by the browser until they stop, as a video file.

export interface ScreenRecording {
  /** end the recording (the browser's own Stop sharing ends it too) */
  stop(): void
  /** the recorded clip once it has stopped; null when nothing was recorded */
  done: Promise<File | null>
}

/** the browser can record the screen */
export const canRecordScreen = () =>
  typeof navigator !== 'undefined' &&
  !!navigator.mediaDevices?.getDisplayMedia &&
  typeof MediaRecorder !== 'undefined'

/**
 * Ask the user what to share and record it: WebM where the browser writes it, else MP4
 * (Safari). Rejects when they decline.
 */
export async function startScreenRecording(): Promise<ScreenRecording> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
  try {
    return record(stream)
  } catch (err) {
    // the browser's sharing indicator must not stay on for a recording that never began
    for (const track of stream.getTracks()) track.stop()
    throw err
  }
}

function record(stream: MediaStream): ScreenRecording {
  const type = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  )
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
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
