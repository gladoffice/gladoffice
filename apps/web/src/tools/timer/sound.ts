// SPDX-License-Identifier: Apache-2.0
// The sound at a countdown's end: three rising chimes, made on the spot by Web Audio.

let context: AudioContext | undefined

/**
 * Opens the sound in the press that starts a countdown: a browser lets no page sound later
 * without one. It sleeps until the end.
 */
export async function readySound(): Promise<void> {
  try {
    context ??= new AudioContext()
    await context.resume()
    if (!ringing) await context.suspend()
  } catch {
    // no sound output: the page and the tab's title still tell the end
  }
}

let ringing: (() => void) | undefined

/** Rings for about five seconds; `over` is called at its end, also when it is stopped. */
export function ring(over: () => void): void {
  stopRinging()
  try {
    context ??= new AudioContext()
  } catch {
    return over()
  }
  const sound = context
  const volume = sound.createGain()
  volume.connect(sound.destination)
  const begin = sound.currentTime + 0.05
  for (const round of [0, 1, 2])
    for (const [note, frequency] of [659.25, 783.99, 1046.5].entries()) {
      const at = begin + round * 1.6 + note * 0.18
      const bell = sound.createOscillator()
      const fade = sound.createGain()
      bell.frequency.value = frequency
      fade.gain.setValueAtTime(0, at)
      fade.gain.linearRampToValueAtTime(0.25, at + 0.01)
      fade.gain.exponentialRampToValueAtTime(0.0001, at + 1.1)
      bell.connect(fade).connect(volume)
      bell.start(at)
      bell.stop(at + 1.15)
    }
  const timer = setTimeout(() => ringing?.(), 5000)
  ringing = () => {
    ringing = undefined
    clearTimeout(timer)
    volume.disconnect()
    void sound.suspend().catch(() => {})
    over()
  }
  void sound.resume().catch(() => {})
}

export const stopRinging = (): void => ringing?.()
