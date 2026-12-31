// SPDX-License-Identifier: Apache-2.0
/**
 * A looping built-in sound without a gap at its join (docs/spec/living-photo.md, 4.5).
 * Chromium's `<audio loop>` is silent for 3 to 8 ms each time it starts over, a tick in steady
 * rain; Web Audio repeats the samples themselves. The element stays the player (its controls,
 * volume and mute), only its own sound is taken away.
 */

/**
 * Plays `el`'s sound from `read`'s bytes, a 16-bit mono WAV of ours, while `el` plays; where
 * that cannot be, the element is heard as it is. Returns what ends it. Self-contained: it is
 * serialized into exported pages.
 */
export function seamlessLoop(el: HTMLMediaElement, read: () => Promise<ArrayBuffer>): () => void {
  let ctx: AudioContext | undefined
  let gain: GainNode | undefined
  let buffer: AudioBuffer | undefined
  let node: AudioBufferSourceNode | undefined
  let asked = false
  let gone = false
  const level = () => {
    if (gain) gain.gain.value = el.muted ? 0 : el.volume
  }
  const stop = () => {
    node?.stop()
    node = undefined
  }
  const start = () => {
    if (!ctx || !gain || !buffer || node || el.paused || gone) return
    node = ctx.createBufferSource()
    node.buffer = buffer
    node.loop = true
    node.connect(gain)
    level()
    node.start(0, el.currentTime % buffer.duration)
  }
  const play = async () => {
    if (asked) return start()
    asked = true
    let made: AudioContext | undefined
    try {
      const view = new DataView(await read())
      made = new AudioContext()
      const samples = made.createBuffer(1, view.getUint32(40, true) / 2, view.getUint32(24, true))
      const to = samples.getChannelData(0)
      for (let i = 0; i < to.length; i++) to[i] = view.getInt16(44 + 2 * i, true) / 32768
      // never settles where the browser wants a click first: the element is heard until then
      await made.resume()
      if (gone) return void made.close()
      const out = made.createGain()
      out.connect(made.destination)
      // from here on the element itself is silent; connected to nothing at all, its clock stops
      const silent = made.createGain()
      silent.gain.value = 0
      silent.connect(made.destination)
      made.createMediaElementSource(el).connect(silent)
      ctx = made
      gain = out
      buffer = samples
      start()
    } catch {
      void made?.close()
    }
  }
  const onPlay = () => void play()
  el.addEventListener('playing', onPlay)
  el.addEventListener('pause', stop)
  el.addEventListener('volumechange', level)
  if (!el.paused) onPlay()
  return () => {
    gone = true
    stop()
    el.removeEventListener('playing', onPlay)
    el.removeEventListener('pause', stop)
    el.removeEventListener('volumechange', level)
    void ctx?.close()
  }
}

/** marks a player in an exported page for `seamlessScript` */
export const SEAMLESS = 'data-seamless'

/** the script that starts the page's marked players' loops; '' for a page without one */
export const seamlessScript = (markup: string): string =>
  markup.includes(` ${SEAMLESS}=`)
    ? `[].forEach.call(document.querySelectorAll('audio[${SEAMLESS}]'), function (m) {
  (${seamlessLoop.toString()})(m, function () { return fetch(m.src).then(function (r) { return r.arrayBuffer(); }); });
});`
    : ''
