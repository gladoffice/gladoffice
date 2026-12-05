// SPDX-License-Identifier: Apache-2.0
/**
 * Recording from the microphone (docs/spec/audio.md, Editor › Record): the browser is asked
 * for the microphone only now; a level meter runs while recording.
 */
import { openMicrophone, releaseMicrophone } from '@gladoffice/platform/microphone'

export interface Recording {
  /** stop and hand back what was recorded */
  stop(): Promise<Blob>
  /** the level meter runs, or rests behind another tab while recording goes on */
  meter(on: boolean): void
}

export async function startRecording(
  onLevel: (level: number) => void,
  signal?: AbortSignal,
): Promise<Recording> {
  const stream = await openMicrophone()
  // the editor closed while the browser asked: the microphone is released, nothing records
  if (signal?.aborted) {
    releaseMicrophone(stream)
    signal.throwIfAborted()
  }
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
  meter()
  recorder.start()
  return {
    meter(on) {
      cancelAnimationFrame(frame)
      frame = 0
      if (on) meter()
    },
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          cancelAnimationFrame(frame)
          releaseMicrophone(stream)
          void context.close()
          onLevel(0)
          resolve(new Blob(chunks, { type: recorder.mimeType }))
        }
        recorder.stop()
      }),
  }
}
