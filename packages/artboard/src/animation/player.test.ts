// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { Timeline } from './timeline'
import { artboardPlayer, PLAYER_SOURCE } from './player'
import { countUpFrames } from './countup'

function setup() {
  const root = document.createElement('div')
  root.innerHTML = ['a', 'b', 'c', 'd'].map((id) => `<div data-el-id="${id}">${id}</div>`).join('')
  const timeline: Timeline = {
    auto: [{ id: 'a', effect: 'fly-up', duration: 600, delay: 0 }],
    clicks: [
      [{ id: 'b', effect: 'fade', duration: 400, delay: 0 }],
      [{ id: 'c', effect: 'typewriter', duration: 400, delay: 0 }],
    ],
  }
  const el = (id: string) => root.querySelector(`[data-el-id="${id}"]`) as HTMLElement
  return { root, timeline, el }
}

function run(make: typeof artboardPlayer) {
  it('count-up plays in the show and the HTML export', () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="n"><p><span>$</span><span>1,900 t</span></p></div>'
    const span = root.querySelectorAll('span')[1]!
    const count = countUpFrames('$1,900 t', 1200)!
    const p = make(root, {
      auto: [{ id: 'n', effect: 'count-up', duration: 1200, delay: 0, count }],
      clicks: [],
    })
    p.reset()
    void p.playAuto()
    expect(span.textContent).toBe('0 t')
    vi.advanceTimersByTime(400)
    const middle = Number(span.textContent!.replace(/\D/g, ''))
    expect(middle).toBeGreaterThan(500)
    expect(middle).toBeLessThan(1900)
    vi.advanceTimersByTime(1000)
    expect(span.textContent).toBe('1,900 t')
    // finishing early shows the number as written
    p.reset()
    void p.playAuto()
    vi.advanceTimersByTime(100)
    p.finish()
    expect(span.textContent).toBe('1,900 t')
    vi.useRealTimers()
  })

  it('count-up shows the final number with reduced motion', () => {
    const was = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce') })) as never
    try {
      const root = document.createElement('div')
      root.innerHTML = '<div data-el-id="n">48 ha</div>'
      const p = make(root, {
        auto: [
          {
            id: 'n',
            effect: 'count-up',
            duration: 1200,
            delay: 0,
            count: countUpFrames('48 ha', 1200)!,
          },
        ],
        clicks: [],
      })
      p.reset()
      void p.playAuto()
      expect(root.textContent).toBe('48 ha')
    } finally {
      window.matchMedia = was
    }
  })

  it('reset hides every animated element and nothing else', () => {
    const { root, timeline, el } = setup()
    make(root, timeline).reset()
    for (const id of ['a', 'b', 'c'])
      expect(el(id).classList.contains('artboard-anim-hidden')).toBe(true)
    expect(el('d').classList.contains('artboard-anim-hidden')).toBe(false)
  })

  it('playAuto reveals auto steps with their animation, and resolves', async () => {
    vi.useFakeTimers()
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    const done = p.playAuto()
    expect(el('a').classList.contains('artboard-anim-hidden')).toBe(false)
    expect(el('a').style.animation).toContain('artboard-fly-up')
    expect(el('b').classList.contains('artboard-anim-hidden')).toBe(true)
    vi.advanceTimersByTime(700)
    await done
    vi.useRealTimers()
  })

  it('an element id with quotes or brackets still animates', () => {
    const root = document.createElement('div')
    const id = 'a"] b\\[x'
    const node = document.createElement('div')
    node.setAttribute('data-el-id', id)
    root.append(node)
    const timeline: Timeline = {
      auto: [],
      clicks: [[{ id, effect: 'fade', duration: 400, delay: 0 }]],
    }
    const p = make(root, timeline)
    p.reset()
    expect(node.classList.contains('artboard-anim-hidden')).toBe(true)
    expect(p.next()).toBe(true)
    expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
  })

  it('next reveals click steps one at a time, then returns false', () => {
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    expect(p.next()).toBe(true)
    expect(el('b').classList.contains('artboard-anim-hidden')).toBe(false)
    expect(el('c').classList.contains('artboard-anim-hidden')).toBe(true)
    expect(p.next()).toBe(true)
    expect(el('c').classList.contains('artboard-anim-hidden')).toBe(false)
    expect(p.next()).toBe(false)
  })

  it('drops the animation once it has played, so wipes leave nothing clipped', () => {
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    p.next()
    p.next()
    expect(el('c').style.animation).toContain('artboard-typewriter')
    el('c').dispatchEvent(new Event('animationend'))
    expect(el('c').style.animation).toBe('')
    expect(el('c').classList.contains('artboard-anim-hidden')).toBe(false)
  })

  it('a Play step starts its clip on its click and never hides it', () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="m"><video></video></div>'
    const video = root.querySelector('video')!
    const play = vi.fn(() => Promise.resolve())
    Object.assign(video, { play, pause: vi.fn() })
    const player = make(root, {
      auto: [],
      clicks: [[{ id: 'm', effect: 'play', duration: 0, delay: 0 }]],
    })
    player.reset()
    expect(root.firstElementChild!.classList.contains('artboard-anim-hidden')).toBe(false)
    player.next()
    vi.runAllTimers()
    expect(play).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })

  it('an emphasis plays on a shown element; an exit leaves it hidden', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="e">e</div>'
    const e = root.firstElementChild as HTMLElement
    const player = make(root, {
      auto: [],
      clicks: [
        [{ id: 'e', effect: 'pulse', duration: 300, delay: 0 }],
        [{ id: 'e', effect: 'fade-out', duration: 300, delay: 0 }],
      ],
    })
    // it starts with an emphasis: it is on the slide from the start
    player.reset()
    expect(e.classList.contains('artboard-anim-hidden')).toBe(false)
    player.next()
    expect(e.style.animation).toContain('artboard-pulse')
    e.dispatchEvent(new Event('animationend'))
    expect(e.classList.contains('artboard-anim-hidden')).toBe(false)
    player.next()
    expect(e.style.animation).toContain('artboard-fade-out')
    e.dispatchEvent(new Event('animationend'))
    expect(e.classList.contains('artboard-anim-hidden')).toBe(true)
    // the end state after an exit: gone
    player.reset()
    player.finish()
    expect(e.classList.contains('artboard-anim-hidden')).toBe(true)
  })

  it('finish shows the end state immediately', () => {
    const { root, timeline, el } = setup()
    const p = make(root, timeline)
    p.reset()
    p.finish()
    for (const id of ['a', 'b', 'c']) {
      expect(el(id).classList.contains('artboard-anim-hidden')).toBe(false)
      expect(el(id).style.animation).toBe('')
    }
    expect(p.next()).toBe(false)
  })
}

describe('artboardPlayer', () => run(artboardPlayer))

describe('PLAYER_SOURCE (serialized, no closure)', () => {
  // biome-ignore lint/security/noGlobalEval: proves the player survives toString()
  const revived = new Function(`return ${PLAYER_SOURCE}`)() as typeof artboardPlayer
  run(revived)
})

describe('motion paths', () => {
  it('a motion path plays along its path and stays at its end', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="m">m</div>'
    document.body.appendChild(root)
    const m = root.firstElementChild as HTMLElement
    const animate = vi.fn(() => ({ cancel: vi.fn() }))
    Object.assign(m, { animate })
    const player = artboardPlayer(root, {
      auto: [],
      clicks: [[{ id: 'm', effect: 'path', duration: 500, delay: 0, path: 'M0 0 L300 0' }]],
    })
    player.reset()
    // a path does not hide the element before it plays
    expect(m.classList.contains('artboard-anim-hidden')).toBe(false)
    player.next()
    expect(animate).toHaveBeenCalledOnce()
    const frames = (animate.mock.calls[0] as unknown as [{ translate: string }[]])[0]
    expect(frames.at(-1)!.translate).toBe('300px 0px')
    // shown finished (going back to the slide): where the path ends
    player.finish()
    expect(m.style.translate).toBe('300px 0px')
    player.reset()
    expect(m.style.translate).toBe('')
    root.remove()
  })
})

describe('By Paragraph builds', () => {
  it('a by-paragraph build plays paragraph by paragraph', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<div data-el-id="t"><div data-para-index="0">One</div><div data-para-index="1">Two</div></div>'
    const para = (i: number) => root.querySelector(`[data-para-index="${i}"]`) as HTMLElement
    const box = root.querySelector('[data-el-id="t"]') as HTMLElement
    const p = artboardPlayer(root, {
      auto: [],
      clicks: [
        [{ id: 't', effect: 'fade', duration: 400, delay: 0, paragraph: 0 }],
        [{ id: 't', effect: 'fade', duration: 400, delay: 0, paragraph: 1, more: true }],
      ],
    })
    p.reset()
    // the paragraphs hide, the box stays
    expect(box.classList.contains('artboard-anim-hidden')).toBe(false)
    expect(para(0).classList.contains('artboard-anim-hidden')).toBe(true)
    expect(para(1).classList.contains('artboard-anim-hidden')).toBe(true)
    p.next()
    expect(para(0).classList.contains('artboard-anim-hidden')).toBe(false)
    expect(para(0).style.animation).toContain('artboard-fade')
    expect(para(1).classList.contains('artboard-anim-hidden')).toBe(true)
    p.next()
    expect(para(1).classList.contains('artboard-anim-hidden')).toBe(false)
    p.reset()
    p.finish()
    expect(para(0).classList.contains('artboard-anim-hidden')).toBe(false)
    expect(para(1).classList.contains('artboard-anim-hidden')).toBe(false)
  })
})
