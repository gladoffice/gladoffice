// SPDX-License-Identifier: Apache-2.0
/**
 * Recording from the microphone (docs/spec/audio.md, Editor › Record): the browser is asked
 * for the microphone only now; a level meter runs while recording.
 */
export interface Recording {
  /** stop and hand back what was recorded */
  stop(): Promise<Blob>
}

export async function startRecording(
  onLevel: (level: number) => void,
  signal?: AbortSignal,
): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  // the editor closed while the browser asked: the microphone is released, nothing records
  if (signal?.aborted) {
    for (const track of stream.getTracks()) track.stop()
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
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          cancelAnimationFrame(frame)
          for (const track of stream.getTracks()) track.stop()
          void context.close()
          onLevel(0)
          resolve(new Blob(chunks, { type: recorder.mimeType }))
        }
        recorder.stop()
      }),
  }
}
