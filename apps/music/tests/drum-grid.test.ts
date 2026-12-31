// SPDX-License-Identifier: Apache-2.0
// The drum grid (docs/spec/music/editor.md, Tracks in the panel › Drum grid).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import type { DrumPattern } from '@gladoffice/music-core'
import { MusicController } from '../src/controller.svelte'
import DrumGrid from '../src/DrumGrid.svelte'
import { starterScore } from '../src/starter'
import { en } from '../src/strings'

let grid: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (grid) void unmount(grid)
  document.body.replaceChildren()
})

function open(section = false) {
  const controller = new MusicController(starterScore('Song'))
  grid = mount(DrumGrid, {
    target: document.body,
    props: {
      get doc() {
        return controller.doc
      },
      strings: en,
      get section() {
        return section ? controller.doc.sections[0]! : null
      },
      apply: (ops: unknown[]) => 'step' in controller.apply(ops),
    },
  })
  flushSync()
  const row = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('.music-drum-row')].find(
      (candidate) => candidate.querySelector('span')!.textContent === name,
    )!
  return {
    controller,
    row,
    step: (name: string, n: number) =>
      row(name).querySelectorAll<HTMLButtonElement>('.music-step')[n - 1]!,
    steps: () => (controller.doc.tracks.find((t) => t.id === 'kick')!.pattern as DrumPattern).steps,
    press(button: HTMLElement) {
      button.click()
      flushSync()
    },
  }
}

it('a press in the drum grid goes loud, soft and off, one undo step each', () => {
  const { controller, step, steps, press } = open()
  expect(document.querySelectorAll('.music-drum-row')).toHaveLength(3)
  expect(step('Kick', 1).getAttribute('aria-pressed')).toBe('true')
  const heard = [1, 2, 3].map(() => {
    press(step('Kick', 3))
    return [steps()[2], step('Kick', 3).getAttribute('aria-label')]
  })
  expect(heard).toEqual([
    [1, 'Step 3: loud'],
    [0.5, 'Step 3: soft'],
    [0, 'Step 3: off'],
  ])
  controller.undo()
  expect(steps()[2]).toBe(0.5)
  // the other steps stay as a style wrote them
  expect(steps()[0]).toBe(1)
})

it('with a section in Mix for the grid edits that section alone, and ↺ takes it back', () => {
  const { controller, row, step, steps, press } = open(true)
  const before = steps()
  const own = () => controller.doc.sections[0]!.patterns
  expect(row('Kick').querySelector('.music-tool')).toBeNull()
  press(step('Kick', 3))
  expect((own()!.kick as DrumPattern).steps[2]).toBe(1)
  expect(steps()).toEqual(before)
  press(row('Kick').querySelector<HTMLElement>('.music-tool')!)
  expect(own()).toBeUndefined()
  // a drum silent there is an empty row that a press lets play again
  controller.apply([
    {
      op: 'setTrackPattern',
      track: 'kick',
      section: controller.doc.sections[0]!.id,
      pattern: null,
    },
  ])
  flushSync()
  expect(row('Kick').querySelectorAll('[aria-pressed="true"]')).toHaveLength(0)
  press(step('Kick', 5))
  expect((own()!.kick as DrumPattern).steps.filter(Boolean)).toHaveLength(1)
})

it('the drum grid is one Tab stop with arrow keys', () => {
  const { controller, step } = open()
  const stops = () => [...document.querySelectorAll('.music-step[tabindex="0"]')]
  expect(stops()).toEqual([step('Kick', 1)])
  step('Kick', 1).focus()
  const key = (name: string) => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    )
    flushSync()
  }
  key('ArrowRight')
  key('ArrowDown')
  expect(document.activeElement).toBe(step('Snare', 2))
  key('End')
  expect(document.activeElement).toBe(step('Snare', 16))
  expect(stops()).toEqual([step('Snare', 16)])
  key('ArrowRight')
  expect(document.activeElement).toBe(step('Snare', 16))
  // a row a file keeps shorter
  const shorter = structuredClone(controller.doc)
  ;(shorter.tracks.find((t) => t.id === 'kick')!.pattern as DrumPattern).steps.length = 12
  controller.doc = shorter
  flushSync()
  key('ArrowUp')
  expect(document.activeElement).toBe(step('Kick', 12))
  expect(stops()).toEqual([step('Kick', 12)])
})
