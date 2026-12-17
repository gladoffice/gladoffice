// SPDX-License-Identifier: Apache-2.0
// Trace image's dialog (docs/spec/svg-editor.md, Trace image): Find the best settings and
// Trace, with the worker replaced by a fake that answers each request.
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { DEFAULTS, type TraceResult, type TraceSettings } from '@gladoffice/trace-wasm'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Call = { type: string; settings?: TraceSettings }
const fake = vi.hoisted(() => ({
  calls: [] as Call[],
  tuned: null as Partial<TraceSettings> | null,
  failTrace: false,
}))

const RESULT: TraceResult = {
  width: 10,
  height: 10,
  palette: [
    [255, 0, 0],
    [255, 255, 255],
  ],
  shapes: [
    {
      color: 0,
      subpaths: [
        [
          { type: 'M', x: 0, y: 0 },
          { type: 'L', x: 10, y: 0 },
          { type: 'L', x: 10, y: 10 },
          { type: 'Z' },
        ],
      ],
    },
  ],
  background: -1,
}

vi.mock('@gladoffice/trace-wasm/client', () => ({
  TraceClient: class {
    async request(request: Call) {
      fake.calls.push(request)
      switch (request.type) {
        case 'open':
          return {
            type: 'opened',
            width: 10,
            height: 10,
            source: { width: 10, height: 10 },
            kind: 'flat',
            auto: { ...DEFAULTS, colors: 4 },
          }
        case 'trace':
          if (fake.failTrace) throw new Error('trace failed')
          return { type: 'traced', result: RESULT }
        case 'tune':
          if (!fake.tuned) throw new Error('tuning failed')
          return { type: 'tuned', settings: { ...request.settings, ...fake.tuned } }
      }
      throw new Error(`unexpected ${request.type}`)
    }
    open(blob: Blob, quality: string) {
      return this.request({ type: 'open', blob, quality } as Call)
    }
    dispose() {}
  },
}))

const { default: TraceDialog } = await import('./TraceDialog.svelte')

beforeEach(() => {
  fake.calls = []
  fake.tuned = { colors: 7, detail: 80 }
  fake.failTrace = false
  URL.createObjectURL = vi.fn(() => 'blob:trace')
  URL.revokeObjectURL = vi.fn()
})
afterEach(cleanup)

const traces = () => fake.calls.filter((call) => call.type === 'trace')

async function open() {
  const onClose = vi.fn()
  const view = render(TraceDialog, {
    props: { picture: new Blob(['x'], { type: 'image/png' }), lang: 'en', onClose },
  })
  const $ = <T extends HTMLElement>(selector: string) => view.container.querySelector<T>(selector)!
  // the first trace, with Automatic's settings for this picture
  await waitFor(() => expect($<HTMLButtonElement>('[data-trace-apply]').disabled).toBe(false))
  expect(traces()[0]!.settings!.colors).toBe(4)
  return { $, onClose }
}

it('Find the best settings takes the tuned settings, makes the preset Custom and traces again', async () => {
  const { $ } = await open()
  expect($<HTMLSelectElement>('[data-trace-preset]').value).toBe('auto')
  await fireEvent.click($('[data-trace-find-best]'))
  const tune = await waitFor(() => {
    const call = fake.calls.find((c) => c.type === 'tune')
    if (!call) throw new Error('no tune request yet')
    return call
  })
  // it starts from the settings on screen
  expect(tune.settings!.colors).toBe(4)
  await waitFor(() => expect($<HTMLSelectElement>('[data-trace-preset]').value).toBe('custom'))
  expect($<HTMLSelectElement>('[data-trace-setting="colors"]').value).toBe('7')
  await waitFor(() => expect(traces().at(-1)!.settings).toMatchObject({ colors: 7, detail: 80 }))
})

it('a failed tuning keeps the settings as they were', async () => {
  const { $ } = await open()
  fake.tuned = null
  const before = traces().length
  await fireEvent.click($('[data-trace-find-best]'))
  await waitFor(() => expect(fake.calls.some((call) => call.type === 'tune')).toBe(true))
  await waitFor(() => expect($<HTMLButtonElement>('[data-trace-find-best]').disabled).toBe(false))
  expect($<HTMLSelectElement>('[data-trace-preset]').value).toBe('auto')
  expect($<HTMLSelectElement>('[data-trace-setting="colors"]').value).toBe('4')
  expect(traces()).toHaveLength(before)
})

it('Trace hands the traced result and the insert options to the editor', async () => {
  const { $, onClose } = await open()
  $<HTMLInputElement>('[data-trace-keep]').click()
  await fireEvent.click($('[data-trace-apply]'))
  expect(onClose).toHaveBeenCalledExactlyOnceWith(RESULT, {
    keepOriginal: true,
    decimals: DEFAULTS.decimals,
    name: 'Traced image',
  })
})

it('Trace never inserts a result of older settings: it waits for the re-trace, and a failed one blocks it', async () => {
  const { $ } = await open()
  const apply = $<HTMLButtonElement>('[data-trace-apply]')
  const before = traces().length
  // during the pause before the re-trace the result on screen is the old settings'
  await fireEvent.change($('[data-trace-setting="detail"]'), { target: { value: '90' } })
  expect(apply.disabled).toBe(true)
  await waitFor(() => expect(traces()).toHaveLength(before + 1))
  await waitFor(() => expect(apply.disabled).toBe(false))
  fake.failTrace = true
  await fireEvent.change($('[data-trace-setting="detail"]'), { target: { value: '20' } })
  await waitFor(() => expect(traces()).toHaveLength(before + 2))
  await waitFor(() => expect($('[data-trace-busy]')).toBeNull())
  expect(apply.disabled).toBe(true)
})

it('a strict palette keeps its first 254 colours', async () => {
  const { $ } = await open()
  const text = Array.from({ length: 300 }, (_, i) => `#00${i.toString(16).padStart(4, '0')}`)
  await fireEvent.change($('[data-trace-palette]'), { target: { value: text.join(' ') } })
  await waitFor(() => expect(traces().at(-1)!.settings!.palette?.colors).toHaveLength(254))
})

it('Cancel closes with nothing to insert', async () => {
  const { $, onClose } = await open()
  await fireEvent.click($('[data-trace-cancel]'))
  expect(onClose).toHaveBeenCalledExactlyOnceWith(null)
})
