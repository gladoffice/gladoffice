// SPDX-License-Identifier: Apache-2.0
// The Voice lane's Record (docs/spec/video.md, 3. Audio rows): the microphone, asked for
// only when Record is pressed, recorded with MediaRecorder (as media/screenRecording.ts
// records the screen), with a level for the meter while it records. The microphone itself
// is the shared @gladoffice/platform/microphone (Music's Record melody opens it too).
import {
  canOpenMicrophone,
  deniedMicrophone,
  openMicrophone,
  releaseMicrophone,
} from '@gladoffice/platform/microphone'

export interface VoiceTake {
  /** end the recording */
  stop(): void
  /** the input's level now, 0 to 1 */
  level(): number
  /** the bytes recorded so far */
  size(): number
  /** the recorded audio once stopped; null when nothing was recorded */
  done: Promise<Blob | null>
}

export { deniedMicrophone, openMicrophone, releaseMicrophone }

/** the browser can record from a microphone */
export const canRecordVoice = (): boolean =>
  canOpenMicrophone() && typeof MediaRecorder !== 'undefined'

/** Record `stream` until `stop`: WebM with Opus where the browser writes it, else MP4. */
export function recordVoice(stream: MediaStream): VoiceTake {
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  )
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }

  // the meter: the input's loudness (RMS) from an analyser that is never heard
  let context: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  try {
    context = new AudioContext()
    analyser = context.createAnalyser()
    analyser.fftSize = 1024
    context.createMediaStreamSource(stream).connect(analyser)
  } catch {
    analyser = null
  }
  const samples = new Float32Array(1024)
  const level = () => {
    if (!analyser) return 0
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (const s of samples) sum += s * s
    // RMS of speech sits around 0.05 to 0.3: scaled so a normal voice fills most of the meter
    return Math.min(1, Math.sqrt(sum / samples.length) * 4)
  }

  const done = new Promise<Blob | null>((resolve) => {
    recorder.onstop = () => {
      releaseMicrophone(stream)
      void context?.close().catch(() => {})
      const mime = recorder.mimeType || type || 'audio/webm'
      resolve(chunks.length ? new Blob(chunks, { type: mime }) : null)
    }
  })
  recorder.start(250)
  return {
    stop: () => {
      if (recorder.state !== 'inactive') recorder.stop()
    },
    level,
    size: () => chunks.reduce((sum, chunk) => sum + chunk.size, 0),
    done,
  }
}
