// SPDX-License-Identifier: Apache-2.0
// The status line and the parts that load right after the first open (docs/spec/music/editor.md,
// Bars and sections; docs/spec/shell.md, Long actions).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { en } from '../src/strings'
import { open, setupEditor } from './editor-open'

const network = vi.hoisted(() => ({ offline: true }))
vi.mock('@gladoffice/ui/svelte/lazy-part', async (original) => {
  const real = await original<typeof import('@gladoffice/ui/svelte/lazy-part')>()
  return {
    ...real,
    lazyPart: (importer: () => Promise<{ default: unknown }>) =>
      real.lazyPart(() => (network.offline ? Promise.reject(new Error('offline')) : importer())),
  }
})
vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))

setupEditor()

it('a bar menu that could not load says so and loads at the next use', async () => {
  const { host } = await open()
  const rightClick = () => {
    host
      .querySelector('.music-bar-number')!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
  }
  rightClick()
  await vi.waitFor(() =>
    expect(host.querySelector('.music-message')?.textContent).toContain(en.editRefused),
  )
  expect(host.querySelector('.music-menu')).toBeNull()
  network.offline = false
  rightClick()
  await vi.waitFor(() => expect(host.querySelector('.music-menu')).not.toBeNull(), 15_000)
})

it('an export percentage has its space outside its fixed-width box', async () => {
  const { host, update } = await open()
  update({ busy: { key: 'rendering', progress: 0.5 } })
  flushSync()
  // an inline-block drops a space it starts with
  expect(host.querySelector('.music-percent')!.textContent).toBe('50%')
  expect(host.querySelector('.music-message')!.textContent).toBe(`${en.rendering} 50%`)
})
