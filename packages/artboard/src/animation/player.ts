// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { Timeline } from './timeline'

type Player = {
  /** hide every animated element (the page's start state) */
  reset(): void
  /** play the auto steps; resolves when they have finished */
  playAuto(): Promise<void>
  /** play the next click step; false when there is none left */
  next(): boolean
  /** jump to the end state: everything visible, no motion */
  finish(): void
}

/**
 * Plays a page's entrance animations inside `root` (elements are found by `data-el-id`)
 * using the keyframes of ANIMATION_CSS.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body (no imports, no helpers).
 */
export function oabPlayer(root: HTMLElement, timeline: Timeline): Player {
  let clickIndex = 0
  let timers: ReturnType<typeof setTimeout>[] = []
  const all = timeline.auto.concat(...timeline.clicks)
  const ends = new Map<HTMLElement, (e: Event) => void>()
  // what an effect does to its element (kept in here: the player is serialized on its own)
  const EXIT = [
    'disappear',
    'fade-out',
    'fly-out-down',
    'fly-out-up',
    'fly-out-left',
    'fly-out-right',
    'wipe-out',
    'zoom-out',
    'shrink-turn',
  ]
  const EMPHASIS = ['pulse', 'spin', 'grow', 'teeter']
  const MEDIA = ['play', 'pause', 'stop']
  function kindOf(effect: string): string {
    if (EXIT.indexOf(effect) >= 0) return 'exit'
    if (EMPHASIS.indexOf(effect) >= 0) return 'emphasis'
    if (MEDIA.indexOf(effect) >= 0) return 'media'
    return 'entrance'
  }
  /** an element's first or last effect that moves it (media commands do not) */
  function edgeKind(id: string, last: boolean): string | null {
    let found: string | null = null
    for (const s of all) {
      const kind = kindOf(s.effect)
      if (s.id !== id || kind === 'media') continue
      if (!last) return kind
      found = kind
    }
    return found
  }

  function nodes(id: string): HTMLElement[] {
    return Array.prototype.slice.call(root.querySelectorAll(`[data-el-id="${id}"]`))
  }
  function clearTimers() {
    for (const t of timers) clearTimeout(t)
    timers = []
  }
  /** start a group of steps; returns the ms until the last one ends */
  function play(steps: Timeline['auto']): number {
    let start = 0
    let end = 0
    for (const s of steps) {
      start += s.delay
      // a clip's play, pause or stop: it stays where it is and its player obeys
      const kind = kindOf(s.effect)
      if (kind === 'media') {
        const command = s.effect
        for (const el of nodes(s.id)) {
          const media = el.querySelector('video, audio') as HTMLMediaElement | null
          if (!media) continue
          timers.push(
            setTimeout(() => {
              if (command === 'play') void Promise.resolve(media.play()).catch(() => undefined)
              else {
                media.pause()
                if (command === 'stop') media.currentTime = 0
              }
            }, start),
          )
        }
        end = Math.max(end, start)
        continue
      }
      for (const el of nodes(s.id)) {
        let easing = s.effect === 'fade' ? 'ease-out' : 'cubic-bezier(.2,.7,.2,1)'
        if (s.effect === 'typewriter') {
          const chars = (el.textContent || '').length
          easing = `steps(${Math.max(4, Math.min(80, chars))},end)`
        }
        el.style.animation = 'none'
        void el.offsetWidth
        el.style.animation = `oab-${s.effect} ${s.duration}ms ${easing} ${start}ms both`
        // an entrance shows the element; an emphasis or an exit plays on what is there
        if (kind === 'entrance') el.classList.remove('oab-anim-hidden')
        // once played, drop the animation: its end state is the element itself, and a
        // lingering wipe would keep clipping shadows and italic overhangs
        const previous = ends.get(el)
        if (previous) el.removeEventListener('animationend', previous)
        const done = (e: Event) => {
          if (e.target !== el) return
          // an exit leaves the element hidden
          if (kind === 'exit') el.classList.add('oab-anim-hidden')
          el.style.animation = ''
          el.removeEventListener('animationend', done)
          ends.delete(el)
        }
        ends.set(el, done)
        el.addEventListener('animationend', done)
      }
      end = Math.max(end, start + s.duration)
    }
    return end
  }

  return {
    reset() {
      clearTimers()
      clickIndex = 0
      for (const s of all) {
        for (const el of nodes(s.id)) {
          if (kindOf(s.effect) === 'media') {
            const media = el.querySelector('video, audio') as HTMLMediaElement | null
            if (media) {
              media.pause()
              media.currentTime = 0
            }
            continue
          }
          el.style.animation = ''
          // hidden until its entrance; shown when it starts with an emphasis or an exit
          if (edgeKind(s.id, false) === 'entrance') el.classList.add('oab-anim-hidden')
          else el.classList.remove('oab-anim-hidden')
        }
      }
    },
    playAuto() {
      const ms = play(timeline.auto)
      return new Promise((resolve) => {
        timers.push(setTimeout(resolve, ms))
      })
    },
    next() {
      if (clickIndex >= timeline.clicks.length) return false
      play(timeline.clicks[clickIndex])
      clickIndex += 1
      return true
    },
    finish() {
      clearTimers()
      clickIndex = timeline.clicks.length
      for (const s of all) {
        if (kindOf(s.effect) === 'media') continue
        for (const el of nodes(s.id)) {
          el.style.animation = ''
          // the end state: gone after an exit, there otherwise
          if (edgeKind(s.id, true) === 'exit') el.classList.add('oab-anim-hidden')
          else el.classList.remove('oab-anim-hidden')
        }
      }
    },
  }
}

/** the player's source, embedded in exported HTML */
export const PLAYER_SOURCE = oabPlayer.toString()
