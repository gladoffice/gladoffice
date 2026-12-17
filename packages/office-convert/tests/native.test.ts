// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { available, convert, resetConverter, type NativeConverter, type Runner } from '../src'

afterEach(() => {
  resetConverter()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const deployed = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ modules: { writer: 'convert/writer/', calc: 'convert/calc/' } }),
        ),
    ),
  )
const wasmRunner = () =>
  vi.fn<Runner['run']>(async (_base, job) => ({ bytes: new Uint8Array([9]), format: job.to }))

describe('the desktop app converts through its installed LibreOffice', () => {
  it('uses the installed LibreOffice when the app has one, with the target filter', async () => {
    deployed()
    const run = wasmRunner()
    const native: NativeConverter = { convert: vi.fn(async () => new Uint8Array([1, 2])) }
    const result = await convert(
      new Uint8Array([7]),
      'doc',
      'docx',
      {},
      {
        base: 'https://gladoffice.com/',
        isolated: true,
        runner: { run },
        native,
      },
    )
    expect(result).toEqual({ bytes: new Uint8Array([1, 2]), format: 'docx' })
    expect(native.convert).toHaveBeenCalledWith(new Uint8Array([7]), {
      from: 'doc',
      to: 'docx',
      filter: 'MS Word 2007 XML',
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('falls back to the WebAssembly converter when the native conversion fails', async () => {
    deployed()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const run = wasmRunner()
    const native: NativeConverter = {
      convert: vi.fn(async () => {
        throw new Error('LibreOffice could not convert this document.')
      }),
    }
    const env = { base: 'https://gladoffice.com/', isolated: true, runner: { run }, native }
    const result = await convert(new Uint8Array([7]), 'xls', 'xlsx', {}, env)
    expect(result).toEqual({ bytes: new Uint8Array([9]), format: 'xlsx' })
    expect(run).toHaveBeenCalledOnce()
    await convert(new Uint8Array([7]), 'xls', 'xlsx', {}, env)
    // one warning per label for the page, no UI
    expect(warn).toHaveBeenCalledOnce()
  })

  it('keeps the WebAssembly converter where the app has no LibreOffice, and on the web', async () => {
    deployed()
    const run = wasmRunner()
    const result = await convert(
      new Uint8Array([7]),
      'doc',
      'docx',
      {},
      {
        base: 'https://gladoffice.com/',
        isolated: true,
        runner: { run },
        native: null,
      },
    )
    expect(result.bytes).toEqual(new Uint8Array([9]))
    // no desktop app in this test run: the probe answers no native converter
    const web = await convert(
      new Uint8Array([7]),
      'doc',
      'docx',
      {},
      {
        base: 'https://gladoffice.com/',
        isolated: true,
        runner: { run },
      },
    )
    expect(web.bytes).toEqual(new Uint8Array([9]))
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('offers conversions the installed LibreOffice can do even without the WebAssembly modules', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    )
    const native: NativeConverter = { convert: vi.fn() }
    expect(await available('ppt', 'pptx', { native })).toBe(true)
    expect(await available('doc', 'xlsx', { native })).toBe(false)
    expect(
      await available('ppt', 'pptx', {
        native: null,
        isolated: true,
        base: 'https://gladoffice.com/',
      }),
    ).toBe(false)
  })

  it('a cancelled conversion is not answered, even when LibreOffice finished', async () => {
    const controller = new AbortController()
    const native: NativeConverter = {
      convert: vi.fn(async () => {
        controller.abort()
        return new Uint8Array([1])
      }),
    }
    const error = await convert(
      new Uint8Array([7]),
      'doc',
      'docx',
      { signal: controller.signal },
      { native },
    ).catch((e) => e)
    expect(error.name).toBe('AbortError')
  })

  it('Cancel answers at once while LibreOffice is still converting', async () => {
    const controller = new AbortController()
    const run = wasmRunner()
    // a native conversion that never finishes in this test
    const native: NativeConverter = { convert: vi.fn(() => new Promise<Uint8Array>(() => {})) }
    const pending = convert(
      new Uint8Array([7]),
      'doc',
      'docx',
      { signal: controller.signal },
      { native, base: 'https://gladoffice.com/', isolated: true, runner: { run } },
    )
    await vi.waitFor(() => expect(native.convert).toHaveBeenCalled())
    controller.abort()
    const error = await pending.catch((e) => e)
    expect(error.name).toBe('AbortError')
    expect(run).not.toHaveBeenCalled()
  })

  it('a native failure after Cancel starts no WebAssembly conversion', async () => {
    const controller = new AbortController()
    const run = wasmRunner()
    let fail!: (error: Error) => void
    const native: NativeConverter = {
      convert: vi.fn(() => new Promise<Uint8Array>((_, reject) => (fail = reject))),
    }
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pending = convert(
      new Uint8Array([7]),
      'doc',
      'docx',
      { signal: controller.signal },
      { native, base: 'https://gladoffice.com/', isolated: true, runner: { run } },
    ).catch((e) => e)
    await vi.waitFor(() => expect(native.convert).toHaveBeenCalled())
    controller.abort()
    fail(new Error('LibreOffice could not convert this document.'))
    expect((await pending).name).toBe('AbortError')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(run).not.toHaveBeenCalled()
  })
})
