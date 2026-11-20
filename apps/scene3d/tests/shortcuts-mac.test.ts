// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): on a Mac the 3D editor's timeline tips show ⌘.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>()
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  }
})

const { SceneDoc } = await import('@gladoffice/scene3d-core/doc')
const { TimelineState } = await import('../src/timeline/model.svelte')
const { default: Transport } = await import('../src/timeline/Transport.svelte')

afterEach(() => document.body.replaceChildren())

it('the 3D editor shows Mac keys on a Mac', () => {
  const timeline = new TimelineState({
    doc: SceneDoc.create(),
    selection: () => [],
    frames: () => () => {},
  })
  const app = mount(Transport, { target: document.body, props: { timeline } })
  flushSync()
  const titles = [...document.querySelectorAll<HTMLElement>('[title]')].map((el) => el.title)
  expect(titles).toContain('Zoom in (⌘-wheel)')
  unmount(app)
})
