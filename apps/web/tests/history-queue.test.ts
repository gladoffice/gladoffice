// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shell's one history queue (docs/spec/libraries.md, 3, Late completions): while a Back
// is under way, every later step waits for it to land, then runs in order.
import { afterEach, expect, it, vi } from 'vitest'
import { historyBack, historyPush, historyReplace, historyStep } from '../src/lib/history-queue'

afterEach(() => vi.restoreAllMocks())

it('steps asked for while a Back is under way run once it has landed, in order', async () => {
  history.replaceState(null, '', '#/doc')
  history.pushState(null, '', '#/pictures')
  let land!: () => void
  vi.spyOn(history, 'back').mockImplementation(() => {
    // the browser lands later
    land = () => {
      history.replaceState(null, '', '#/doc')
      dispatchEvent(new PopStateEvent('popstate'))
    }
  })
  const landed = historyBack()
  const seen: string[] = []
  void historyStep(() => seen.push(location.hash))
  historyReplace('#/new')
  // nothing ran on the entry being left
  expect(seen).toEqual([])
  expect(location.hash).toBe('#/pictures')
  land()
  await landed
  expect(seen).toEqual(['#/doc'])
  expect(location.hash).toBe('#/new')
})

it('with no Back under way a step runs at once, as a plain history call', () => {
  history.replaceState(null, '', '#/home')
  historyPush('#/a', { templateDepth: 1 })
  expect(location.hash).toBe('#/a')
  expect(history.state).toEqual({ templateDepth: 1 })
  // a replace keeps the entry's state unless told otherwise
  historyReplace('#/b')
  expect(history.state).toEqual({ templateDepth: 1 })
  historyReplace('#/c', null)
  expect(history.state).toBeNull()
})
