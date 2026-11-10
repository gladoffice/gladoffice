// SPDX-License-Identifier: Apache-2.0
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  available,
  canConvert,
  convert,
  ConverterUnavailableError,
  moduleFor,
  resetConverter,
  sharedMemory,
  type Runner,
} from '../src'

afterEach(() => {
  resetConverter()
  vi.unstubAllGlobals()
})

const manifest = (modules: Record<string, string>) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ modules }), { status: 200 })),
  )

describe('office format conversion', () => {
  it('routes each pair to the LibreOffice module of its family', () => {
    expect(moduleFor('doc', 'docx')).toBe('writer')
    expect(moduleFor('rtf', 'docx')).toBe('writer')
    expect(moduleFor('pptx', 'ppt')).toBe('impress')
    expect(moduleFor('ods', 'xlsx')).toBe('calc')
    expect(canConvert('doc', 'xlsx')).toBe(false)
    expect(canConvert('docx', 'docx')).toBe(false)
  })

  it('is unavailable until the modules are deployed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    )
    const error = await convert(
      new Uint8Array(),
      'doc',
      'docx',
      {},
      {
        base: 'https://gladoffice.com/',
        isolated: true,
      },
    ).catch((e) => e)
    expect(error).toBeInstanceOf(ConverterUnavailableError)
    expect(error.reason).toBe('not-deployed')
  })

  it('needs a cross-origin isolated page for the threaded build', async () => {
    manifest({ writer: 'convert/writer/' })
    const error = await convert(
      new Uint8Array(),
      'doc',
      'docx',
      {},
      {
        base: 'https://gladoffice.com/',
        isolated: false,
      },
    ).catch((e) => e)
    expect(error.reason).toBe('not-isolated')
  })

  it('runs where shared memory exists without cross-origin isolation, as in the Linux desktop app', async () => {
    // WebKitGTK serves the desktop app under a custom scheme that is never cross-origin
    // isolated; the app turns SharedArrayBuffer on instead (docs/spec/desktop.md)
    expect(sharedMemory({ crossOriginIsolated: true })).toBe(true)
    expect(sharedMemory({ crossOriginIsolated: false, SharedArrayBuffer })).toBe(true)
    expect(sharedMemory({ crossOriginIsolated: false })).toBe(false)
    expect(sharedMemory({})).toBe(false)
  })

  it('runs the module with the target format filter', async () => {
    manifest({ impress: 'convert/impress/' })
    const run = vi.fn<Runner['run']>(async (_base, job) => ({ bytes: job.bytes, format: job.to }))
    const result = await convert(
      new Uint8Array([1]),
      'ppt',
      'pptx',
      {},
      {
        base: 'https://gladoffice.com/',
        isolated: true,
        runner: { run },
      },
    )
    expect(result.format).toBe('pptx')
    expect(run).toHaveBeenCalledWith(
      'https://gladoffice.com/convert/impress/',
      expect.objectContaining({
        from: 'ppt',
        to: 'pptx',
        filter: 'Impress MS PowerPoint 2007 XML',
      }),
      {},
    )
  })

  it('a module list that failed to load is read again', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(new Response(JSON.stringify({ modules: { writer: 'convert/writer/' } })))
    vi.stubGlobal('fetch', fetch)
    const env = { base: 'https://gladoffice.com/', isolated: true, runner: { run: vi.fn() } }
    expect(await available('docx', 'doc', env)).toBe(false)
    expect(await available('docx', 'doc', env)).toBe(true)
    // a list that loaded is kept for the page
    expect(await available('docx', 'odt', env)).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('says whether a pair can run here: deployed, isolated and with a runner', async () => {
    manifest({ writer: 'convert/writer/' })
    const runner: Runner = { run: vi.fn() }
    const env = { base: 'https://gladoffice.com/', isolated: true, runner }
    expect(await available('docx', 'doc', env)).toBe(true)
    expect(await available('docx', 'doc', { ...env, isolated: false })).toBe(false)
    expect(await available('docx', 'doc', { ...env, runner: undefined })).toBe(false)
    expect(await available('pptx', 'ppt', env)).toBe(false)
    expect(await available('docx', 'xls', env)).toBe(false)
  })
})

it('a transient HTTP failure does not prevent retrying office conversion', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ modules: { writer: 'convert/writer/' } })))
  vi.stubGlobal('fetch', fetch)
  const run = vi.fn<Runner['run']>(async (_base, job) => ({ bytes: job.bytes, format: job.to }))
  const env = { base: 'https://gladoffice.com/', isolated: true, runner: { run } }
  const input = new Uint8Array([1, 2, 3])
  await expect(convert(input, 'doc', 'docx', {}, env)).rejects.toBeInstanceOf(
    ConverterUnavailableError,
  )
  expect((await convert(input, 'doc', 'docx', {}, env)).format).toBe('docx')
  expect(await available('docx', 'odt', env)).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(run).toHaveBeenCalledExactlyOnceWith(
    'https://gladoffice.com/convert/writer/',
    expect.objectContaining({ bytes: input }),
    {},
  )
})

it('converted bytes belong to the calling realm', async () => {
  manifest({ writer: 'convert/writer/' })
  const foreignBytes = runInNewContext(
    'new Uint8Array([99, 1, 2, 3, 99]).subarray(1, 4)',
  ) as Uint8Array
  const result = await convert(
    new Uint8Array([1]),
    'doc',
    'docx',
    {},
    {
      base: 'https://gladoffice.com/',
      isolated: true,
      runner: { run: async () => ({ bytes: foreignBytes, format: 'docx' }) },
    },
  )
  expect(result.bytes).toBeInstanceOf(Uint8Array)
  expect([...result.bytes]).toEqual([1, 2, 3])
  expect(result.bytes.buffer).toBe(foreignBytes.buffer)
})
