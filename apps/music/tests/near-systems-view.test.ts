// SPDX-License-Identifier: Apache-2.0
// What works in the part of a long score that is not drawn (docs/spec/music/editor.md, Long scores).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { ALL_KEPT } from '../src/near-systems'
import type { Player } from '../src/player.svelte'
import { open, score, setupEditor } from './editor-open'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
setupEditor()

it('bar numbers, the selection and the cursor reach the systems of a long score not drawn yet', async () => {
  const observed = new Map<Element, (near: boolean) => void>()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(target: Element) {
        observed.set(target, (near) => this.callback([{ isIntersecting: near }]))
      }
      disconnect() {}
    },
  )
  const scrolled: Element[] = []
  Element.prototype.scrollIntoView = function () {
    scrolled.push(this)
  }
  const doc = score()
  const [bar] = doc.sections[0]!.bars
  doc.sections[0]!.bars = Array.from({ length: 400 }, () => structuredClone(bar!))
  // stopped in bar 200
  const { bpm } = doc.global
  const player = {
    playing: false,
    front: true,
    duration: 2_000,
    lastRender: null,
    cursorVisible: true,
    at: (199.5 * 4 * 60) / bpm,
    position: () => 0,
    setLoop: () => {},
    setMetronome: () => {},
  } as unknown as Player
  const { controller, host, resize } = await open(doc, player, false)
  resize(960)
  await vi.waitFor(() => expect(host.querySelector('.music-bar-number')).not.toBeNull(), {
    timeout: 15_000,
  })
  const systems = [...host.querySelectorAll('.music-system')]
  expect(systems.length).toBeGreaterThan(ALL_KEPT)
  expect(host.querySelectorAll('.music-system-svg > svg')).toHaveLength(0)
  expect([...host.querySelectorAll('.music-bar-number')].map((n) => n.textContent)).toEqual(
    Array.from({ length: 400 }, (_, i) => `${i + 1}`),
  )
  // the view goes where the music is
  const playing = host.querySelector('.music-cursor')!.closest('.music-system')!
  expect(playing.querySelector('.music-bar-number[data-key="199"]')).not.toBeNull()
  expect(scrolled).toContain(playing)

  // a note far away is selected: its system comes into view, is drawn, and shows it
  const number = host.querySelector('.music-bar-number[data-key="299"]')!
  const far = number.closest('.music-system')!
  const target = far.querySelector('.music-system-svg')!
  controller.select({ section: controller.doc.sections[0]!.id, bar: 300, note: 3 })
  flushSync()
  expect(scrolled.at(-1)).toBe(target)
  expect(host.querySelector('.music-selected')).toBeNull()
  observed.get(target)!(true)
  await vi.waitFor(() => expect(far.querySelector('.music-selected.focus')).not.toBeNull())
  expect(target.querySelector('svg')).not.toBeNull()
  flushSync()
  expect(scrolled.at(-1)).toBe(far.querySelector('.music-selected.focus'))
  // the bar number, which may have the focus, is still the same element
  expect(number.isConnected).toBe(true)
})
