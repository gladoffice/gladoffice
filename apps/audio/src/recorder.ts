// SPDX-License-Identifier: Apache-2.0
/**
 * Recording from the microphone (docs/spec/audio.md, Editor › Record): the browser is asked
 * for the microphone only now; a level meter runs while recording.
 */
import { openMicrophone, releaseMicrophone } from '@gladoffice/platform/microphone'

export interface Recording {
  /** what was recorded, once Stop or the loss of the microphone ended it */
  done: Promise<Blob>
  /** stop and hand back what was recorded */
  stop(): Promise<Blob>
  /** the level meter runs, or rests behind another tab while recording goes on */
  meter(on: boolean): void
}

export async function startRecording(
  onLevel: (level: number) => void,
  signal?: AbortSignal,
): Promise<Recording> {
  // the browser's voice processing takes a held note for noise and turns it down
  const stream = await openMicrophone({
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  })
  // the editor closed while the browser asked: the microphone is released, nothing records
  if (signal?.aborted) {
    releaseMicrophone(stream)
    signal.throwIfAborted()
  }
  try {
    return record(stream, onLevel)
  } catch (error) {
    // the browser's microphone indicator must not stay on for a recording that never began
    releaseMicrophone(stream)
    throw error
  }
}

function record(stream: MediaStream, onLevel: (level: number) => void): Recording {
  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data)
  }
  const context = new AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  let frame = 0
  const meter = () => {
    analyser.getFloatTimeDomainData(samples)
    let peak = 0
    for (const v of samples) peak = Math.max(peak, Math.abs(v))
    onLevel(peak)
    frame = requestAnimationFrame(meter)
  }
  // before start: a microphone that disappears stops the recorder itself, once
  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      cancelAnimationFrame(frame)
      releaseMicrophone(stream)
      void context.close()
      onLevel(0)
      resolve(new Blob(chunks, { type: recorder.mimeType }))
    }
  })
  recorder.start()
  meter()
  return {
    done,
    meter(on) {
      cancelAnimationFrame(frame)
      frame = 0
      if (on) meter()
    },
    stop: () => {
      if (recorder.state !== 'inactive') recorder.stop()
      return done
    },
  }
}
