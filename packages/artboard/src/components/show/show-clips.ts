// SPDX-License-Identifier: Apache-2.0
// A clip drawn in presenter view's two windows is one clip (docs/spec/editors/presentation.md,
// Presenter view, Clips).

/** copies closer than this (s) are left alone: a seek is heard, a small drift is not */
const DRIFT = 0.3
/** the time between two looks at the drift (ms): a copy that seeks slowly is not sent on and on */
const LOOK = 5000

async function play(copy: HTMLMediaElement) {
  try {
    await copy.play()
  } catch (e) {
    if ((e as Error).name !== 'NotAllowedError' || copy.muted) return
    // no click in that window yet: it plays silent until the next one there
    copy.muted = true
    const heard = () => (copy.muted = false)
    copy.ownerDocument.addEventListener('click', heard, { capture: true, once: true })
    await copy.play().catch(() => undefined)
  }
}

export class ShowClips {
  readonly #copies = new Map<string, Set<HTMLMediaElement>>()
  /** where a copy was last sent: its `seeked` there is no one's jump */
  readonly #sent = new WeakMap<HTMLMediaElement, number>()
  /** copies the browser paused in a window out of sight */
  readonly #unseen = new WeakSet<HTMLMediaElement>()

  /** a copy comes on, as the others stand; returns its leaving. The one that is not `silent` is heard */
  join(id: string, copy: HTMLMediaElement, silent = false): () => void {
    const copies = this.#copies.get(id) ?? new Set()
    this.#copies.set(id, copies)
    // a loop's restart is a jump of the player's own, back from its last second
    let before = 0
    let restarted = false
    const looped = (e: Event) => {
      if (e.type === 'seeking')
        restarted = copy.loop && !copy.paused && before > copy.duration - 1 && copy.currentTime < 1
      else if (!copy.seeking) before = copy.currentTime
    }
    const changed = (e: Event) => {
      if (e.type === 'seeked') {
        const sent = this.#sent.get(copy)
        this.#sent.delete(copy)
        // a playing copy may have run on a little before this event came
        const ran = sent === undefined ? NaN : copy.currentTime - sent
        if (ran > -DRIFT && ran < (copy.paused ? DRIFT : 1)) return
        if (restarted) return
      }
      // at its end it pauses: the other, a little behind, plays to its own
      if (e.type === 'pause' && copy.ended) return
      // Chromium pauses a silent clip in a hidden window and plays it on once it is seen
      // again: no one's pause, and the copy then catches up with the other
      if (e.type === 'pause' && copy.ownerDocument.hidden) return void this.#unseen.add(copy)
      const back = e.type === 'play' && this.#unseen.delete(copy)
      for (const other of copies) {
        if (other === copy) continue
        if (back) this.#match(copy, other)
        else if (e.type === 'ratechange') other.playbackRate = copy.playbackRate
        // a play or pause both already have is the answer to the other's: it carries no position
        else if (e.type === 'seeked' || other.paused !== copy.paused) this.#match(other, copy)
      }
    }
    // the two players' clocks drift apart: the silent copy follows, the heard one is never sent
    let looked = 0
    const follow = () => {
      if (copy.paused || copy.ended || copy.seeking || Date.now() - looked < LOOK) return
      looked = Date.now()
      for (const other of copies)
        if (other !== copy && !other.paused && !other.seeking) this.#match(other, copy)
    }
    if (!silent) copy.addEventListener('timeupdate', follow)
    else for (const type of LOOP) copy.addEventListener(type, looped)
    for (const other of copies) this.#match(copy, other)
    copies.add(copy)
    for (const type of EVENTS) copy.addEventListener(type, changed)
    return () => {
      copies.delete(copy)
      copy.removeEventListener('timeupdate', follow)
      for (const type of LOOP) copy.removeEventListener(type, looped)
      for (const type of EVENTS) copy.removeEventListener(type, changed)
    }
  }

  #match(copy: HTMLMediaElement, to: HTMLMediaElement) {
    copy.playbackRate = to.playbackRate
    const gap = Math.abs(copy.currentTime - to.currentTime)
    // one copy of a loop may already be round again
    if ((to.loop && to.duration ? Math.min(gap, to.duration - gap) : gap) > DRIFT) {
      this.#sent.set(copy, to.currentTime)
      copy.currentTime = to.currentTime
    }
    if (to.paused && !copy.paused) copy.pause()
    else if (!to.paused && copy.paused) void play(copy)
  }
}

const LOOP = ['timeupdate', 'seeking'] as const
const EVENTS = ['play', 'pause', 'seeked', 'ratechange'] as const
