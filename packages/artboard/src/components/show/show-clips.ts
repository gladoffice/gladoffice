// SPDX-License-Identifier: Apache-2.0
// A clip drawn in presenter view's two windows is one clip (docs/spec/editors/presentation.md,
// Presenter view, Clips).

/** copies closer than this (s) are left alone: a seek is heard, a small drift is not */
const DRIFT = 0.3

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

  /** a copy comes on, as the others stand; returns its leaving */
  join(id: string, copy: HTMLMediaElement): () => void {
    const copies = this.#copies.get(id) ?? new Set()
    this.#copies.set(id, copies)
    const changed = (e: Event) => {
      if (e.type === 'seeked') {
        const sent = this.#sent.get(copy)
        this.#sent.delete(copy)
        if (sent !== undefined && Math.abs(sent - copy.currentTime) < DRIFT) return
      }
      // at its end it pauses: the other, a little behind, plays to its own
      if (e.type === 'pause' && copy.ended) return
      for (const other of copies) if (other !== copy) this.#match(other, copy)
    }
    for (const other of copies) this.#match(copy, other)
    copies.add(copy)
    for (const type of EVENTS) copy.addEventListener(type, changed)
    return () => {
      copies.delete(copy)
      for (const type of EVENTS) copy.removeEventListener(type, changed)
    }
  }

  #match(copy: HTMLMediaElement, to: HTMLMediaElement) {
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

const EVENTS = ['play', 'pause', 'seeked'] as const
