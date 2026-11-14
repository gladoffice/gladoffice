// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import type { SceneView } from '@gladoffice/scene3d-core/view'
import ModelActions from '../src/ModelActions.svelte'
import { en } from '../src/i18n'

test('Edit in 3D editor asks the shell to open the file in the 3D editor', () => {
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(ModelActions, {
    target,
    props: { ui: { strings: en, lang: 'en' } as never, view: {} as SceneView, with3d: true },
  })
  flushSync()
  const asked = vi.fn()
  window.addEventListener('gladoffice-open-with-request', asked)
  const button = target.querySelector<HTMLButtonElement>('[data-mv-edit]')!
  expect(button.textContent?.trim()).toBe('Edit in 3D editor')
  button.click()
  expect((asked.mock.calls[0]![0] as CustomEvent).detail).toEqual({ kind: 'scene3d' })
  window.removeEventListener('gladoffice-open-with-request', asked)
  void unmount(app)
})

test('Edit in 3D editor is hidden when 3D is off (scene3d.md, Feature switch)', () => {
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(ModelActions, {
    target,
    props: { ui: { strings: en, lang: 'en' } as never, view: {} as SceneView },
  })
  flushSync()
  expect(target.querySelector('[data-mv-edit]')).toBeNull()
  expect(target.querySelector('[data-mv-reset]')).not.toBeNull()
  void unmount(app)
})
