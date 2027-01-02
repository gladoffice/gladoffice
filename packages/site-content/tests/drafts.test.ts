// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryStorage } from '../../platform/tests/memory-storage'
import { draftsOf, isOutdated, type Draft } from '../src/drafts'

const never = (error: unknown) => {
  throw error
}
const draft = (more: Partial<Draft> = {}): Draft => ({
  entry: 'posts/a.md',
  base: 'a1',
  text: 'A',
  values: { title: 'Typed' },
  files: [{ path: 'public/p.png', content: new Uint8Array([1]) }],
  at: 1,
  ...more,
})
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('a draft survives closing the tab, and a save removes it', async () => {
  const storage = new MemoryStorage()
  const drafts = draftsOf(storage, 'Ada/Bakery', 'main')
  drafts.keep(draft({ values: { title: 'T' } }), never)
  drafts.keep(draft(), never)
  expect(await storage.keys('settings')).toEqual([])
  expect(await drafts.get('posts/a.md')).toEqual(draft())
  await vi.advanceTimersByTimeAsync(1000)

  const later = draftsOf(storage, 'ada/bakery', 'main')
  expect(await later.get('posts/a.md')).toEqual(draft())
  expect((await later.all()).map(({ entry }) => entry)).toEqual(['posts/a.md'])
  expect(isOutdated(draft(), 'a1')).toBe(false)
  expect(isOutdated(draft(), 'b2')).toBe(true)
  await later.remove('posts/a.md')
  expect(await storage.keys('settings')).toEqual([])
})

it('typing without a pause is kept every five seconds', async () => {
  const storage = new MemoryStorage()
  const drafts = draftsOf(storage, 'ada/bakery', 'main')
  for (let at = 1; at <= 11; at++) {
    drafts.keep(draft({ at }), never)
    await vi.advanceTimersByTimeAsync(500)
  }
  const [kept] = await storage.all<Draft>('settings', '')
  expect(kept?.at).toBe(10)
})

it('closing the page writes what still waits, and a save forgets it', async () => {
  const storage = new MemoryStorage()
  const drafts = draftsOf(storage, 'ada/bakery', 'main')
  drafts.keep(draft(), never)
  await drafts.flush()
  expect(await drafts.all()).toHaveLength(1)
  drafts.keep(draft({ at: 2 }), never)
  await drafts.remove('posts/a.md')
  await vi.advanceTimersByTimeAsync(5000)
  expect(await drafts.all()).toEqual([])
})

it('a save leaves the newer draft of another tab, and removes what its own tab wrote', async () => {
  const storage = new MemoryStorage()
  const [a, b] = ['', ''].map(() => draftsOf(storage, 'ada/bakery', 'main')) as [
    ReturnType<typeof draftsOf>,
    ReturnType<typeof draftsOf>,
  ]
  a.keep(draft({ at: 1 }), never)
  await a.flush()
  b.keep(draft({ at: 2, values: { title: 'Newer' } }), never)
  await b.flush()
  // also when A typed once more and that was not written yet
  a.keep(draft({ at: 3 }), never)
  expect(await a.removeOwn('posts/a.md')).toBe(false)
  await vi.advanceTimersByTimeAsync(5000)
  expect(await a.all()).toEqual([draft({ at: 2, values: { title: 'Newer' } })])
  // what a form was opened with is its own, and so is the older one below what still waits
  expect(await a.get('posts/a.md')).toMatchObject({ at: 2 })
  a.keep(draft({ at: 4 }), never)
  expect(await a.removeOwn('posts/a.md')).toBe(true)
  await vi.advanceTimersByTimeAsync(5000)
  expect(await a.all()).toEqual([])
})

it('each branch and repository has its own drafts', async () => {
  const storage = new MemoryStorage()
  const main = draftsOf(storage, 'ada/bakery', 'main')
  main.keep(draft(), never)
  await main.flush()
  for (const [repository, branch] of [
    ['ada/bakery', 'main2'],
    ['ada/bakery', 'mai'],
    ['ada/bakery2', 'main'],
  ])
    expect(await draftsOf(storage, repository!, branch!).all()).toEqual([])
})

it('a draft that cannot be kept is said', async () => {
  const storage = new MemoryStorage()
  const failed = vi.fn()
  storage.fail = new Error('full')
  const drafts = draftsOf(storage, 'ada/bakery', 'main')
  drafts.keep(draft(), failed)
  await vi.advanceTimersByTimeAsync(1000)
  expect(failed).toHaveBeenCalledWith(storage.fail)
  storage.fail = undefined
  drafts.keep(draft(), failed)
  await drafts.flush()
  expect(await drafts.all()).toHaveLength(1)
})
