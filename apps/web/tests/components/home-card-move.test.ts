// SPDX-License-Identifier: Apache-2.0
// Home's card move motion (docs/spec/shell.md, Home choices › Card move motion).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('../../src/lib/workspace.svelte', async () => {
  const { workspace } = await import('./fake-shell.svelte')
  return {
    workspace,
    recent: { files: [], loaded: false, sort: 'date', starred: [] },
    clearRecent: vi.fn(),
    forgetRecent: vi.fn(),
    setRecentSort: vi.fn(),
    toggleStar: vi.fn(),
    createTab: vi.fn(),
    activate: vi.fn(),
    openFile: vi.fn(),
    openFiles: vi.fn(),
  }
})
vi.mock('../../src/components/TemplateShelf.svelte', () => ({ default: () => {} }))
vi.mock('@gladoffice/templates', () => ({ templateLibrary: { index: [] } }))

import Home from '../../src/components/Home.svelte'
import { workspace } from './fake-shell.svelte'

let component: ReturnType<typeof mount> | undefined
let target: HTMLElement
let reduced = false
/** the moves the cards made: the card, its keyframes and its timing */
let moves: { card: string; keyframes: Keyframe[]; duration: number; easing?: string }[]

const slot = (id: string) => target.querySelector(`.create-card.${id}`)?.closest('.create-slot')
const order = () =>
  [...target.querySelectorAll<HTMLElement>('.create-card')].map((card) => card.dataset.kind)

beforeEach(() => {
  localStorage.clear()
  moves = []
  reduced = false
  workspace.active = 'home'
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && /reduce/.test(query),
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'requestIdleCallback',
    vi.fn(() => 1),
  )
  vi.stubGlobal('cancelIdleCallback', vi.fn())
  // A grid of four columns, 200 × 140 px cells, read from each slot's place in the DOM.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = this.classList.contains('create-slot')
      ? [...this.parentElement!.children].indexOf(this)
      : -1
    const left = index < 0 ? 0 : (index % 4) * 200
    const top = index < 0 ? 0 : Math.floor(index / 4) * 140
    const size = index < 0 ? 0 : 1
    return new DOMRect(left, top, 180 * size, 120 * size)
  })
  // jsdom has no Web Animations: record each one and finish it on the next task.
  Element.prototype.animate = function (
    this: Element,
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions,
  ) {
    const timing = typeof options === 'number' ? { duration: options } : (options ?? {})
    const frames = (keyframes ?? []) as Keyframe[]
    // Svelte first runs a zero-length placeholder until the DOM settles
    if (frames.length && Number(timing.duration) > 0)
      moves.push({
        card: (this.querySelector('.create-card') as HTMLElement | null)?.dataset.kind ?? '',
        keyframes: frames,
        duration: Number(timing.duration),
        easing: timing.easing,
      })
    const animation = {
      playState: 'finished',
      currentTime: Number(timing.duration) || 0,
      effect: null,
      onfinish: null as null | (() => void),
      cancel() {},
    }
    setTimeout(() => animation.onfinish?.())
    return animation as unknown as Animation
  }
  target = document.createElement('div')
  document.body.append(target)
  component = mount(Home, { target })
  flushSync()
})

afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  delete (Element.prototype as { animate?: unknown }).animate
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** the translation a keyframe's transform holds, in px */
function offset(frame: Keyframe): [number, number] {
  const match = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(String(frame.transform))
  return match ? [Number(match[1]), Number(match[2])] : [0, 0]
}

it('a Home card move glides both swapped cards to their new places without resizing them', async () => {
  fireEvent.click(within(target).getByRole('button', { name: 'Move Document right' }))
  flushSync()
  expect(order().slice(0, 2)).toEqual(['sheets', 'docs'])
  await vi.waitFor(() => expect(moves).toHaveLength(2))
  const docs = moves.find((move) => move.card === 'docs')!
  const sheets = moves.find((move) => move.card === 'sheets')!
  for (const move of [docs, sheets]) {
    expect(move.duration).toBeGreaterThanOrEqual(250)
    expect(move.duration).toBeLessThanOrEqual(350)
    // a translation only: no scale, and no fade
    for (const frame of move.keyframes) {
      expect(String(frame.transform)).not.toMatch(/scale/)
      expect(frame.opacity).toBeUndefined()
    }
    // it ends where the card now is
    expect(offset(move.keyframes.at(-1)!)).toEqual([0, 0])
  }
  // Document starts one cell back to the left, Spreadsheet one cell to the right
  expect(offset(docs.keyframes[0]!)).toEqual([-200, 0])
  expect(offset(sheets.keyframes[0]!)).toEqual([200, 0])
  // the easing slows down: the first step covers more ground than the last
  const steps = docs.keyframes.map((frame) => offset(frame)[0])
  expect(steps[1]! - steps[0]!).toBeGreaterThan(steps.at(-1)! - steps.at(-2)!)
  // focus is on the moved card's controls at once, and the card is still its link
  expect(document.activeElement).toBe(slot('docs')!.querySelector('.card-move-right'))
  expect(slot('docs')!.querySelector('a.create-card')!.getAttribute('href')).toBe('#/new/doc')
})

it('Home cards change places at once with reduced motion', async () => {
  reduced = true
  fireEvent.click(within(target).getByRole('button', { name: 'Move Spreadsheet left' }))
  flushSync()
  expect(order().slice(0, 2)).toEqual(['sheets', 'docs'])
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(moves).toEqual([])
})

it('only a Move animates the Home cards', async () => {
  // hiding and restoring change the cards' places with their own motion
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Document' }))
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(slot('docs')).toBeUndefined()
  expect(moves).toEqual([])
  fireEvent.click(within(target).getByRole('button', { name: 'Restore' }))
  flushSync()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(slot('docs')).toBeDefined()
  expect(moves).toEqual([])
})
