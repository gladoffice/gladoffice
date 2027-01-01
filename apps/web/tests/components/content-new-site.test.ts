// SPDX-License-Identifier: Apache-2.0
// A website made under "Add a website" (docs/spec/site-content.md, 1, A).
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { find, harness } from './content-harness.svelte'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform')>()),
  IndexedDbStorage: (await import('../../../../packages/platform/tests/memory-storage'))
    .MemoryStorage,
}))

let site: ReturnType<typeof harness> | undefined
afterEach(async () => {
  await site?.stop()
  site = undefined
})
const choose = (value: string) =>
  flushSync(() => document.querySelector<HTMLInputElement>(`input[value="${value}"]`)!.click())
const links = () =>
  [...document.querySelectorAll('[data-content-new-site] a')].map((a) => a.getAttribute('href'))

it('a website is connected with the steps, or made from a template or blank with its project', async () => {
  site = harness()
  site.go('#/content')
  // somebody who has a website finds the steps at once
  await find('[data-publish-token]')
  expect(document.querySelector('[data-content-new-site]')).toBeNull()
  choose('new')
  await find('[data-content-new-site]')
  expect(document.querySelector('[data-publish-token]')).toBeNull()
  expect(links()).toEqual([
    '#/templates?category=website&project=astro',
    '#/new/site?project=astro',
  ])
  choose('hugo')
  expect(links()).toEqual(['#/templates?category=website&project=hugo', '#/new/site?project=hugo'])
  choose('have')
  await find('[data-publish-token]')
})
