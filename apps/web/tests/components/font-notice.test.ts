// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The font substitution notice above an editor (docs/spec/fonts.md, Font substitution notice).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { FontSubstitution } from '@gladoffice/platform'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { Tab } from '../../src/lib/workspace.svelte'

vi.mock('../../src/i18n/runtime.svelte', () => ({ t: (key: string) => key }))
vi.mock('../../src/font-notice', () => ({
  fontNoticeDismissed: async () => false,
  dismissFontNotice: async () => {},
}))
const { default: FontNotice } = await import('../../src/components/FontNotice.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

const report = (...families: string[]): FontSubstitution[] =>
  families.map((family) => ({ family, face: null, sameWidths: false }))

it('the font notice stays, with its focused button, when the same fonts are reported again', async () => {
  const props = createComponentProps({
    tab: { file: { id: 'file-1' } } as Tab,
    fonts: report('Foo Sans'),
  })
  component = mount(FontNotice, { target: document.body, props })
  const details = () => document.querySelector<HTMLButtonElement>('.quiet-button')!
  await vi.waitFor(() => expect(details()).not.toBeNull())
  const before = details()
  before.focus()
  props.fonts = report('Foo Sans')
  flushSync()
  expect(details()).toBe(before)
  expect(document.activeElement).toBe(before)
})
