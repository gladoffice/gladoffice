// SPDX-License-Identifier: Apache-2.0
// openSpeechDialog (docs/spec/tts.md, 11): mounts on use, resolves when the dialog closes.
import { fireEvent } from '@testing-library/svelte'
import { tick } from 'svelte'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/tts/client', () => ({
  speech: {
    voices: [{ id: 'af_maple', lang: 'en', gender: 'female' }],
    availability: async () => ({ state: 'ready', bytes: 1 }),
    speak: vi.fn(),
    speakAll: vi.fn(),
    storedBytes: async () => 0,
    removeStored: async () => {},
  },
}))

import { openSpeechDialog } from '../src/index'

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
})

const until = async (find: () => Element | null) => {
  for (let i = 0; i < 500 && !find(); i++) await new Promise((r) => setTimeout(r, 10))
  return find()
}

it('openSpeechDialog mounts on use and resolves when the dialog closes', async () => {
  expect(document.querySelector('[data-speech-dialog]')).toBeNull()
  const result = openSpeechDialog({ mode: 'narration', lang: 'en', text: 'Hi' })
  const dialog = await until(() => document.querySelector('[data-speech-dialog="narration"]'))
  expect(dialog).toBeTruthy()
  expect(document.querySelector<HTMLTextAreaElement>('[data-speech-text]')!.value).toBe('Hi')
  await fireEvent.click(document.querySelector('[data-speech-cancel]')!)
  expect(await result).toBeNull()
  await tick()
  expect(document.querySelector('[data-speech-dialog]')).toBeNull()
})

it('an aborted signal closes the dialog with null', async () => {
  const abort = new AbortController()
  const result = openSpeechDialog({ mode: 'insert', lang: 'en', signal: abort.signal })
  await until(() => document.querySelector('[data-speech-dialog]'))
  abort.abort()
  expect(await result).toBeNull()
  await tick()
  expect(document.querySelector('[data-speech-dialog]')).toBeNull()
})
