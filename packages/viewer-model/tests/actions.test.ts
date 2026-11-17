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

test('the view buttons are named toolbar buttons and the toggles say their state', () => {
  const target = document.body.appendChild(document.createElement('div'))
  const calls: string[] = []
  const view = {
    resetView: () => calls.push('reset'),
    setWireframe: (on: boolean) => calls.push(`wireframe ${on}`),
    setGrid: (on: boolean) => calls.push(`grid ${on}`),
    setAxes: (on: boolean) => calls.push(`axes ${on}`),
  } as unknown as SceneView
  const app = mount(ModelActions, {
    target,
    props: { ui: { strings: en, lang: 'en' } as never, view, with3d: true },
  })
  flushSync()
  // the command with no icon is a menu button; the rest are icon-only toolbar buttons
  const edit = target.querySelector<HTMLButtonElement>('[data-mv-edit]')!
  expect(edit.classList.contains('gladoffice-menubar-button')).toBe(true)
  const tools = [...target.querySelectorAll<HTMLButtonElement>('.gladoffice-tool-button')]
  expect(tools.map((button) => button.getAttribute('aria-label'))).toEqual([
    'Reset view',
    'Wireframe',
    'Grid',
    'Axes',
  ])
  for (const button of tools) {
    expect(button.title).toBe(button.getAttribute('aria-label'))
    expect(button.textContent!.trim()).toBe('')
  }
  expect(tools.slice(1).map((button) => button.getAttribute('aria-pressed'))).toEqual([
    'false',
    'true',
    'false',
  ])
  tools[1]!.click()
  flushSync()
  expect(tools[1]!.getAttribute('aria-pressed')).toBe('true')
  expect(calls).toEqual(['wireframe true'])
  void unmount(app)
  target.remove()
})
