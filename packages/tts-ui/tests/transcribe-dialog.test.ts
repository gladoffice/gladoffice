// SPDX-License-Identifier: Apache-2.0
// The model the Transcribe dialog starts with (docs/spec/stt.md, 11).
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SttAvailability, SttModel } from '@gladoffice/stt'

const engine = vi.hoisted(() => ({ turbo: { state: 'missing' } as unknown }))
vi.mock('@gladoffice/stt/client', () => ({
  transcriber: {
    availability: async (model: SttModel) =>
      model === 'turbo' ? (engine.turbo as SttAvailability) : { state: 'ready', bytes: 1 },
  },
}))
vi.mock('@gladoffice/cutout/larger', () => ({
  LARGER_MODELS: { speech: { name: 'speechToText' } },
  largerState: async () => ({ state: 'none', bytes: 0 }),
}))

import TranscribeDialog from '../src/TranscribeDialog.svelte'

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)

async function open() {
  const onDone = vi.fn()
  render(TranscribeDialog, {
    mode: 'transcribe',
    sources: [],
    initial: 'auto',
    lang: 'en',
    colours: '',
    returnFocus: undefined,
    onDone,
  })
  const select = document.querySelector<HTMLButtonElement>('[data-transcribe-model]')!
  await vi.waitFor(() => expect(select.disabled).toBe(false))
  return { select, onDone }
}

it('Best is chosen at every opening once it is downloaded', async () => {
  engine.turbo = { state: 'ready', bytes: 1 }
  for (let opening = 0; opening < 2; opening++) {
    const { select, onDone } = await open()
    expect(select.value).toBe('turbo')
    await fireEvent.click(document.querySelector('[data-transcribe-run]')!)
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ model: 'turbo' }))
    cleanup()
  }
})

it('Standard is chosen when Best is not there, or has not the memory now', async () => {
  engine.turbo = { state: 'missing' }
  expect((await open()).select.value).toBe('base')
  cleanup()
  engine.turbo = { state: 'ready', bytes: 1, unfit: true }
  expect((await open()).select.value).toBe('base')
})
