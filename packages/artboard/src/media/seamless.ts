// SPDX-License-Identifier: Apache-2.0
/**
 * A looping built-in sound without a gap at its join (docs/spec/living-photo.md, 4.5).
 * Chromium's `<audio loop>` is silent for 3 to 8 ms each time it starts over, a tick in steady
 * rain; Web Audio repeats the samples themselves. The element stays the player.
 */

/**
 * Repeats `el`'s sound from `read`'s bytes, a 16-bit mono WAV of ours, while `el` plays on at its
 * usual speed; moved, at another speed, or where Web Audio cannot start, the element itself is
 * heard. Returns what ends it. Self-contained: it is serialized into exported pages.
 */
export function seamlessLoop(el: HTMLMediaElement, read: () => Promise<ArrayBuffer>): () => void {
  let ctx: AudioContext | undefined
  /** the element's own sound, and the repeated samples' */
  let own: GainNode | undefined
  let out: GainNode | undefined
  let node: AudioBufferSourceNode | undefined
  let turn = 0
  const level = () => {
    if (out) out.gain.value = el.muted ? 0 : el.volume
  }
  const leave = () => {
    turn++
    node?.stop()
    node = undefined
    if (own) own.gain.value = 1
  }
  const play = async () => {
    if (node) return
    const mine = ++turn
    try {
      ctx ??= new AudioContext()
      // never settles where the browser wants a click first
      await ctx.resume()
      if (el.playbackRate !== 1) return
      const view = new DataView(await read())
      if (mine !== turn) return
      const samples = ctx.createBuffer(1, view.getUint32(40, true) / 2, view.getUint32(24, true))
      const to = samples.getChannelData(0)
      for (let i = 0; i < to.length; i++) to[i] = view.getInt16(44 + 2 * i, true) / 32768
      if (!own || !out) {
        own = ctx.createGain()
        out = ctx.createGain()
        own.connect(ctx.destination)
        out.connect(ctx.destination)
        ctx.createMediaElementSource(el).connect(own)
      }
      own.gain.value = 0
      level()
      node = ctx.createBufferSource()
      node.buffer = samples
      node.loop = true
      node.connect(out)
      node.start(0, el.currentTime % samples.duration)
    } catch {
      // the element is heard
    }
  }
  const on: Record<string, () => void> = {
    playing: () => void play(),
    pause: () => {
      leave()
      void ctx?.suspend()
    },
    // the element starting over by itself is a seek too, to its start
    seeked: () => {
      if (el.currentTime > 0.5) leave()
    },
    ratechange: leave,
    volumechange: level,
  }
  for (const type in on) el.addEventListener(type, on[type]!)
  if (!el.paused) void play()
  return () => {
    leave()
    for (const type in on) el.removeEventListener(type, on[type]!)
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
