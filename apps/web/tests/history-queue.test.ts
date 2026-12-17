// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shell's one history queue (docs/spec/libraries.md, 3, Late completions): while a Back
// is under way, every later step waits for it to land, then runs in order.
import { afterEach, expect, it, vi } from 'vitest'
import { historyBack, historyPush, historyReplace, historyStep } from '../src/lib/history-queue'

afterEach(() => vi.restoreAllMocks())

it('steps asked for while a Back is under way run once it has landed, in order', async () => {
  history.replaceState(null, '', '#/doc')
  history.pushState(null, '', '#/image-lib')
  let land!: () => void
  vi.spyOn(history, 'back').mockImplementation(() => {
    // the browser lands later
    land = () => {
      history.replaceState(null, '', '#/doc')
      dispatchEvent(new PopStateEvent('popstate'))
      dispatchEvent(new HashChangeEvent('hashchange'))
    }
  })
  const landed = historyBack()
  const seen: string[] = []
  void historyStep(() => seen.push(location.hash))
  historyReplace('#/new')
  // nothing ran on the entry being left
  expect(seen).toEqual([])
  expect(location.hash).toBe('#/image-lib')
  land()
  await landed
  expect(seen).toEqual(['#/doc'])
  expect(location.hash).toBe('#/new')
})

it('a Back that changes the hash lands after the shell has followed its hashchange', async () => {
  // the browser fires hashchange a task after popstate; the shell follows the address there,
  // so a step run at popstate saw the shell move to the landed tab after it (libraries.md, 3)
  history.replaceState(null, '', '#/blank')
  history.pushState(null, '', '#/templates')
  let followed = ''
  const shell = () => (followed = location.hash)
  addEventListener('hashchange', shell)
  let popstate!: () => void
  let hashchange!: () => void
  vi.spyOn(history, 'back').mockImplementation(() => {
    popstate = () => {
      history.replaceState(null, '', '#/blank')
      dispatchEvent(new PopStateEvent('popstate'))
    }
    hashchange = () => dispatchEvent(new HashChangeEvent('hashchange'))
  })
  try {
    let done = false
    const landed = historyBack().then(() => (done = true))
    const seen: string[] = []
    void historyStep(() => seen.push(followed))
    popstate()
    await Promise.resolve()
    expect(done).toBe(false)
    expect(seen).toEqual([])
    hashchange()
    await landed
    expect(seen).toEqual(['#/blank'])
  } finally {
    removeEventListener('hashchange', shell)
  }
})

it('a Back whose hashchange never comes still lands, so the queue never stalls', async () => {
  // a history call outside the queue made the address the landed one before the Back landed
  history.replaceState(null, '', '#/blank')
  history.pushState(null, '', '#/templates')
  vi.spyOn(history, 'back').mockImplementation(() => {
    history.replaceState(null, '', '#/blank')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await historyBack()
  let ran = false
  await historyStep(() => (ran = true))
  expect(ran).toBe(true)
})

it('a Back onto the same hash lands at its popstate', async () => {
  history.replaceState(null, '', '#/home')
  history.pushState({ templateDepth: 1 }, '', '#/home')
  vi.spyOn(history, 'back').mockImplementation(() => {
    history.replaceState(null, '', '#/home')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await historyBack()
  let ran = false
  await historyStep(() => (ran = true))
  expect(ran).toBe(true)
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

it("a push's computed state reads the entry it lands on, after a pending Back", async () => {
  // review r4 P2: a preview closed (Back under way), another card chosen at once: depth 2
  // from the gallery, never 3 from the departing preview
  const depth = () => (history.state as { templateDepth?: number } | null)?.templateDepth ?? 0
  history.replaceState(null, '', '#/home')
  history.pushState({ templateDepth: 1 }, '', '#/templates')
  history.pushState({ templateDepth: 2 }, '', '#/templates/a')
  let land!: () => void
  vi.spyOn(history, 'back').mockImplementation(() => {
    land = () => {
      history.replaceState({ templateDepth: 1 }, '', '#/templates')
      dispatchEvent(new PopStateEvent('popstate'))
      dispatchEvent(new HashChangeEvent('hashchange'))
    }
  })
  const landed = historyBack()
  historyPush('#/templates/b', () => ({ templateDepth: depth() + 1 }))
  land()
  await landed
  expect(location.hash).toBe('#/templates/b')
  expect(history.state).toEqual({ templateDepth: 2 })
})
