// SPDX-License-Identifier: Apache-2.0
// What a long score's drawings keep in memory (docs/spec/music/editor.md, Long scores).
/// <reference types="node" />
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { ALL_KEPT } from '../src/near-systems'
import { open, score, setupEditor } from './editor-open'

const layouts = vi.hoisted(() => [] as WeakRef<object>[])
vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
  systemSteps: function* (target: HTMLElement) {
    target.replaceChildren(document.createElement('svg'))
    yield
    return []
  },
}))
vi.mock('../src/full-score', async (original) => {
  const real = await original<typeof import('../src/full-score')>()
  return {
    ...real,
    layoutScore: (...args: Parameters<typeof real.layoutScore>) => {
      const systems = real.layoutScore(...args)
      // the last system is never edited: only a whole layout that is kept holds it
      layouts.push(new WeakRef(systems.at(-1)!))
      return systems
    },
  }
})
setupEditor()

it('an edit of a long score does not keep the layout it was drawn from', async () => {
  // the browser holds an observer's callback while it watches
  const watching = new Set<unknown>()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {
        watching.add(callback)
      }
      // every system is near, so all are drawn
      observe() {
        this.callback([{ isIntersecting: true }])
      }
      disconnect() {
        watching.delete(this.callback)
      }
    },
  )
  const doc = score()
  const [bar] = doc.sections[0]!.bars
  doc.sections[0]!.bars = Array.from({ length: 400 }, () => structuredClone(bar!))
  const { controller, host, resize } = await open(doc, undefined, false)
  resize(960)
  const drawn = () => host.querySelectorAll('.music-system-svg > svg').length
  const systems = host.querySelectorAll('.music-system').length
  expect(systems).toBeGreaterThan(ALL_KEPT)
  await vi.waitFor(() => expect(drawn()).toBe(systems), { timeout: 30_000 })

  const before = layouts.length
  for (let edit = 0; edit < 10; edit++) {
    const at = host.querySelectorAll('.music-system-svg > svg')[edit * 5]
    // the bar in the middle of that system
    const bar = Math.floor(((edit * 5 + 0.5) * 400) / systems) + 1
    const section = controller.doc.sections[0]!.id
    expect(
      controller.apply([{ op: 'setBarNotes', section, bar, notes: 'C4/8 D4/8 E4/4 C4/2' }]),
    ).toHaveProperty('step')
    flushSync()
    await vi.waitFor(() =>
      expect(host.querySelectorAll('.music-system-svg > svg')[edit * 5]).not.toBe(at),
    )
  }
  expect(layouts.length).toBeGreaterThanOrEqual(before + 10)
  setFlagsFromString('--expose_gc')
  const gc = runInNewContext('gc') as () => void
  await new Promise((done) => setTimeout(done, 50))
  gc()
  // the one shown and two that Svelte still holds, however many edits there were
  expect(layouts.filter((layout) => layout.deref()).length).toBeLessThanOrEqual(3)
})
