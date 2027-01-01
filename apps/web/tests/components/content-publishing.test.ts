// SPDX-License-Identifier: Apache-2.0
// The way of a saved article to the website, and what differs between two versions
// (docs/spec/site-content.md, 1, After publishing and Questions).
import { PublishError } from '@gladoffice/cloud-storage/site'
import type { Build } from '@gladoffice/site-content/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { differencesOf } from '../../src/content/differences'
import { Publishing } from '../../src/content/publishing.svelte'
import type { Site } from '../../src/content/site.svelte'
import Steps, { stepWords } from '../../src/content/Steps.svelte'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function follow(answers: (Build | PublishError)[]) {
  const build = vi.fn(async () => {
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!
    if (answer instanceof PublishError) throw answer
    return answer
  })
  const site = { blind: false, content: { build } } as unknown as Site
  return { site, build, publishing: new Publishing(site, 'c0ffee') }
}

it('a build is followed every ten seconds until the article is on the website', async () => {
  const { build, publishing } = follow([
    { state: 'none' },
    { state: 'building' },
    { state: 'live' },
  ])
  const seen = [publishing.step]
  for (const time of [3000, 10_000, 10_000]) {
    await vi.advanceTimersByTimeAsync(time)
    seen.push(publishing.step)
  }
  expect(seen).toEqual(['saved', 'saved', 'building', 'live'])
  await vi.advanceTimersByTimeAsync(60_000)
  expect(build).toHaveBeenCalledTimes(3)
})

it('a token that reads no builds is asked for no more rights, and no second time', async () => {
  const { build, publishing, site } = follow([new PublishError('permission')])
  await vi.advanceTimersByTimeAsync(3000)
  expect(publishing.step).toBe('later')
  expect(new Publishing(site, 'beef').step).toBe('later')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(build).toHaveBeenCalledTimes(1)
})

it('no build within a minute, or no connection for ten, is no failure', async () => {
  const none = follow([{ state: 'none' }]).publishing
  const away = follow([new PublishError('offline')])
  await vi.advanceTimersByTimeAsync(75_000)
  expect(none.step).toBe('later')
  expect(away.site.blind).toBe(false)
  const slow = follow([{ state: 'building' }]).publishing
  await vi.advanceTimersByTimeAsync(300_000)
  expect(slow.step).toBe('building')
  await vi.advanceTimersByTimeAsync(330_000)
  expect(slow.step).toBe('later')
})

it('the panel closes by itself once all is said, but not while it is used', async () => {
  const { publishing } = follow([{ state: 'live' }])
  const onclose = vi.fn()
  const panel = mount(Steps, {
    target: document.body,
    props: { publishing, address: 'https://bakery.example/', onclose },
  })
  flushSync()
  await vi.advanceTimersByTimeAsync(3000)
  flushSync()
  const box = document.querySelector('[data-content-steps="live"]')!
  expect(box.querySelector('a')!.href).toBe('https://bakery.example/')
  box.dispatchEvent(new Event('pointerenter'))
  flushSync()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(onclose).not.toHaveBeenCalled()
  box.dispatchEvent(new Event('pointerleave'))
  flushSync()
  await vi.advanceTimersByTimeAsync(6000)
  expect(onclose).toHaveBeenCalledOnce()
  void unmount(panel)
})

it('the step the article is at is marked and said, and not the whole panel again', async () => {
  const { publishing } = follow([{ state: 'building' }, { state: 'live' }])
  const panel = mount(Steps, {
    target: document.body,
    props: { publishing, address: undefined, onclose: () => {} },
  })
  flushSync()
  expect(document.querySelector('[role="status"]')).toBeNull()
  const now = document.querySelector('[aria-current="step"]')!
  const saved = stepWords(publishing)
  // the build is not there yet: what is said is what has happened
  expect(now.textContent!.trim()).not.toBe(saved)
  await vi.advanceTimersByTimeAsync(3000)
  flushSync()
  const building = stepWords(publishing)
  expect(building).toBe(now.textContent!.trim())
  await vi.advanceTimersByTimeAsync(10_000)
  flushSync()
  expect([saved, building]).not.toContain(stepWords(publishing))
  expect(document.querySelector('[aria-current="step"]')).toBeNull()
  void unmount(panel)
})

it('two texts differ in their words, or in whole blocks', () => {
  const block = (text: string, type = 'paragraph') => ({ type, content: [{ type: 'text', text }] })
  const doc = (...content: object[]) => ({ type: 'doc', content })
  const mine = doc(block('Same.'), block('Bake it at 230 degrees.'), block('End.'))
  const theirs = doc(block('Same.'), block('Bake it at 210 degrees.'), block('New.'), block('End.'))
  expect(differencesOf(mine, theirs)).toEqual([[], [[11, 14]], []])
  expect(differencesOf(theirs, mine)).toEqual([[], [[11, 14]], [[0, 4]], []])
  // the same words as a heading
  expect(differencesOf(doc(block('A')), doc(block('A', 'heading')))).toEqual([[[0, 1]]])
})
