// SPDX-License-Identifier: Apache-2.0
// The layers of a made sound from the keyboard (docs/spec/accessibility.md, Keyboard).
import { flushSync, mount, unmount } from 'svelte'
import { expect, it, vi } from 'vitest'
import type { Channels } from '@gladoffice/audio-core'
import { documentOf } from '@gladoffice/audio-core/gladsound'
import type { AudioController } from '../src/controller.svelte'
import SoundLayers from '../src/SoundLayers.svelte'
import { reactive } from './reactive.svelte'

it('removing a layer leaves the focus in the panel, and the layers are groups in no list', async () => {
  const sound = { format: 'gladsound', schema: 1, layers: [{ recipe: 'tone' }, { recipe: 'tick' }] }
  // the sound is known by its samples themselves, which a proxy is not
  let source: Channels = documentOf(sound).channels(48000)
  const turn = reactive({ n: 0 })
  const controller = {
    t: (key: string) => key,
    version: 0,
    rate: 48000,
    doc: { readOnly: false, tracks: [] },
    replaceSource: (_old: Channels, next: Channels) => {
      source = next
      turn.n++
    },
  } as unknown as AudioController
  const props = {
    controller,
    get source() {
      void turn.n
      return source
    },
  }
  const view = mount(SoundLayers, { target: document.body, props })
  flushSync()
  const removes = () => [
    ...document.querySelectorAll<HTMLButtonElement>('[data-command="layer.remove"]'),
  ]
  expect(document.querySelector('ul')!.getAttribute('role')).toBe('none')
  const last = removes()[1]!
  last.focus()
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  last.click()
  flushSync()
  expect(removes()).toHaveLength(1)
  await vi.waitFor(() =>
    expect(document.querySelector('.au-layers')!.contains(document.activeElement)).toBe(true),
  )
  await unmount(view)
})
