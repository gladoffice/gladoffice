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
  /** stop an editor preview and restore the elements it changed */
  cancel(): void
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
export function artboardPlayer(root: HTMLElement, timeline: Timeline): Player {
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
  /** where each element's motion paths have taken it (PowerPoint keeps it there) */
  const moved = new Map<HTMLElement, { x: number; y: number; runs: Animation[] }>()
  /** points along a path: the browser's own path geometry (straight to the end without it) */
  function samples(d: string): { x: number; y: number }[] {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', d)
    svg.appendChild(path)
    svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden')
    document.body.appendChild(svg)
    try {
      const total = path.getTotalLength()
      const out: { x: number; y: number }[] = []
      for (let i = 0; i <= 32; i++) {
        const p = path.getPointAtLength((total * i) / 32)
        out.push({ x: p.x, y: p.y })
      }
      return out
    } catch {
      const n = (d.match(/-?\d*\.?\d+/g) || []).map(Number)
      return [
        { x: 0, y: 0 },
        { x: n[n.length - 2] || 0, y: n[n.length - 1] || 0 },
      ]
    } finally {
      svg.remove()
    }
  }
  function kindOf(effect: string): string {
    if (EXIT.indexOf(effect) >= 0) return 'exit'
    if (EMPHASIS.indexOf(effect) >= 0) return 'emphasis'
    if (effect === 'path') return 'path'
    if (MEDIA.indexOf(effect) >= 0) return 'media'
    return 'entrance'
  }
  /** what a step plays on: its element, or one paragraph of it (By Paragraph builds) */
  function target(s: { id: string; paragraph?: number }): string {
    return s.paragraph == null ? s.id : s.id + '#' + s.paragraph
  }
  /** a target's first or last effect that moves it (media commands do not) */
  function edgeKind(of: { id: string; paragraph?: number }, last: boolean): string | null {
    let found: string | null = null
    for (const s of all) {
      const kind = kindOf(s.effect)
      if (target(s) !== target(of) || kind === 'media') continue
      if (!last) return kind
      found = kind
    }
    return found
  }

  function nodes(s: { id: string; paragraph?: number }): HTMLElement[] {
    // compared, not put in a selector: an id from a file may hold any character
    const own: HTMLElement[] = Array.prototype.filter.call(
      root.querySelectorAll('[data-el-id]'),
      (n: HTMLElement) => n.getAttribute('data-el-id') === s.id,
    )
    if (s.paragraph == null) return own
    const at = String(s.paragraph)
    const out: HTMLElement[] = []
    for (const n of own)
      Array.prototype.forEach.call(n.querySelectorAll('[data-para-index]'), (p: HTMLElement) => {
        if (p.getAttribute('data-para-index') === at) out.push(p)
      })
    return out
  }
  /** text a count up is changing, with what it said (put back when the count ends) */
  const counted = new Map<Text, string>()
  let frames: number[] = []
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
  const nextFrame = (fn: () => void): number =>
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(fn)
      : (setTimeout(fn, 16) as unknown as number)
  const cancelFrame = (id: number) =>
    typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)
  /** a count up: the number in the element's text shows the frame for the time played */
  function countUp(el: HTMLElement, s: Timeline['auto'][number], start: number) {
    const count = s.count
    if (!count || !count.frames.length) return
    // reduced motion: the final number at once
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    const walker = document.createTreeWalker(el, 4)
    let node: Text | null = null
    for (let n = walker.nextNode(); n; n = walker.nextNode())
      if ((n as Text).data.indexOf(count.number) >= 0) {
        node = n as Text
        break
      }
    if (!node) return
    const text = node
    const original = counted.has(text) ? (counted.get(text) as string) : text.data
    counted.set(text, original)
    const at = original.indexOf(count.number)
    const last = count.frames.length - 1
    const show = (i: number) => {
      text.data = original.slice(0, at) + count.frames[i] + original.slice(at + count.number.length)
    }
    show(0)
    const from = clock() + start
    const tick = () => {
      const t = s.duration > 0 ? (clock() - from) / s.duration : 1
      const i = Math.min(last, Math.max(0, Math.floor(t * last)))
      show(i)
      if (i < last) frames.push(nextFrame(tick))
      else {
        text.data = original
        counted.delete(text)
      }
    }
    frames.push(nextFrame(tick))
  }
  /** stop every count up and put its text back */
  function endCounts() {
    for (const id of frames) cancelFrame(id)
    frames = []
    counted.forEach((data, node) => (node.data = data))
    counted.clear()
  }
  function clearTimers() {
    for (const t of timers) clearTimeout(t)
    timers = []
    endCounts()
  }
  /** start a group of steps; returns the ms until the last one ends */
  function play(steps: Timeline['auto']): number {
    let start = 0
    let end = 0
    for (const s of steps) {
      start += s.delay
      // a clip's play, pause or stop: it stays where it is and its player obeys
      const kind = kindOf(s.effect)
      // a motion path: along the path from where earlier paths left it, and it stays there
      if (kind === 'path') {
        const points = samples(s.path || 'M0 0')
        for (const el of nodes(s)) {
          const at = moved.get(el) || { x: 0, y: 0, runs: [] }
          const frames = points.map((p) => ({ translate: `${at.x + p.x}px ${at.y + p.y}px` }))
          if (typeof el.animate === 'function')
            at.runs.push(
              el.animate(frames, {
                duration: s.duration,
                delay: start,
                fill: 'both',
                easing: 'ease-in-out',
              }),
            )
          const last = points[points.length - 1] || { x: 0, y: 0 }
          moved.set(el, { x: at.x + last.x, y: at.y + last.y, runs: at.runs })
        }
        end = Math.max(end, start + s.duration)
        continue
      }
      if (kind === 'media') {
        const command = s.effect
        for (const el of nodes(s)) {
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
      for (const el of nodes(s)) {
        let easing = s.effect === 'fade' ? 'ease-out' : 'cubic-bezier(.2,.7,.2,1)'
        if (s.effect === 'typewriter') {
          const chars = (el.textContent || '').length
          easing = `steps(${Math.max(4, Math.min(80, chars))},end)`
        }
        el.style.animation = 'none'
        void el.offsetWidth
        el.style.animation = `artboard-${s.effect} ${s.duration}ms ${easing} ${start}ms both`
        // an entrance shows the element; an emphasis or an exit plays on what is there
        if (kind === 'entrance') el.classList.remove('artboard-anim-hidden')
        if (s.effect === 'count-up') countUp(el, s, start)
        // once played, drop the animation: its end state is the element itself, and a
        // lingering wipe would keep clipping shadows and italic overhangs
        const previous = ends.get(el)
        if (previous) el.removeEventListener('animationend', previous)
        const done = (e: Event) => {
          if (e.target !== el) return
          // an exit leaves the element hidden
          if (kind === 'exit') el.classList.add('artboard-anim-hidden')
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
      moved.forEach((m, el) => {
        for (const run of m.runs) run.cancel()
        el.style.translate = ''
      })
      moved.clear()
      for (const s of all) {
        for (const el of nodes(s)) {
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
          if (edgeKind(s, false) === 'entrance') el.classList.add('artboard-anim-hidden')
          else el.classList.remove('artboard-anim-hidden')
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
    cancel() {
      clearTimers()
      for (const [el, done] of ends) el.removeEventListener('animationend', done)
      ends.clear()
      moved.forEach((m, el) => {
        for (const run of m.runs) run.cancel()
        el.style.translate = ''
      })
      moved.clear()
      for (const s of all) {
        for (const el of nodes(s)) {
          el.style.animation = ''
          el.classList.remove('artboard-anim-hidden')
          if (kindOf(s.effect) === 'media') {
            const media = el.querySelector('video, audio') as HTMLMediaElement | null
            if (media) {
              media.pause()
              media.currentTime = 0
            }
          }
        }
      }
    },
    finish() {
      clearTimers()
      clickIndex = timeline.clicks.length
      // every motion path played: each element where its paths end
      moved.forEach((m) => m.runs.forEach((run) => run.cancel()))
      moved.clear()
      for (const s of all)
        if (kindOf(s.effect) === 'path')
          for (const el of nodes(s)) {
            const at = moved.get(el) || { x: 0, y: 0, runs: [] }
            const points = samples(s.path || 'M0 0')
            const last = points[points.length - 1] || { x: 0, y: 0 }
            moved.set(el, { x: at.x + last.x, y: at.y + last.y, runs: [] })
          }
      moved.forEach((m, el) => (el.style.translate = `${m.x}px ${m.y}px`))
      for (const s of all) {
        if (kindOf(s.effect) === 'media') continue
        for (const el of nodes(s)) {
          el.style.animation = ''
          // the end state: gone after an exit, there otherwise
          if (edgeKind(s, true) === 'exit') el.classList.add('artboard-anim-hidden')
          else el.classList.remove('artboard-anim-hidden')
        }
      }
    },
  }
}

/** the player's source, embedded in exported HTML */
export const PLAYER_SOURCE = artboardPlayer.toString()
