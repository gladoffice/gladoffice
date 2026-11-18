// SPDX-License-Identifier: Apache-2.0
/** Preview playback of mono speech through Web Audio; `stop` ends it, `ended` tells when it ends. */
export interface Playing {
  stop(): void
  ended: Promise<void>
}

export function playMono(audio: Float32Array, sampleRate: number): Playing {
  const context = new AudioContext()
  const buffer = context.createBuffer(1, Math.max(1, audio.length), sampleRate)
  buffer.copyToChannel(audio as Float32Array<ArrayBuffer>, 0)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  const ended = new Promise<void>((resolve) => {
    source.onended = () => {
      void context.close()
      resolve()
    }
  })
  source.start()
  return { stop: () => source.stop(), ended }
}
