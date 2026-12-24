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
  isOpenOnly,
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
  await expect(convert(input, 'doc', 'docx', {}, env)).rejects.toMatchObject({
    reason: 'converterOffline',
  })
  expect((await convert(input, 'doc', 'docx', {}, env)).format).toBe('docx')
  expect(await available('docx', 'odt', env)).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(run).toHaveBeenCalledExactlyOnceWith(
    'https://gladoffice.com/convert/writer/',
    expect.objectContaining({ bytes: input }),
    {},
  )
})

it('a failed conversion reads the module list again, so a new release is found', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ modules: { writer: 'convert/old/' } })))
    .mockResolvedValue(new Response(JSON.stringify({ modules: { writer: 'convert/new/' } })))
  vi.stubGlobal('fetch', fetch)
  const run = vi.fn<Runner['run']>(async (base, job) => {
    if (base.endsWith('/old/')) throw new Error('The converter did not start.')
    return { bytes: job.bytes, format: job.to }
  })
  const env = { base: 'https://gladoffice.com/', isolated: true, runner: { run } }
  await expect(convert(new Uint8Array([1]), 'doc', 'docx', {}, env)).rejects.toThrow()
  await convert(new Uint8Array([1]), 'doc', 'docx', {}, env)
  expect(run.mock.calls.map(([base]) => base)).toEqual([
    'https://gladoffice.com/convert/old/',
    'https://gladoffice.com/convert/new/',
  ])
})

it('a running conversion repeats its last progress, so a save waiting on it stays alive', async () => {
  // the shell drops a capture after 120 s without progress (apps/web save.ts), and the
  // converter itself allows 180 s without a word
  vi.useFakeTimers()
  try {
    manifest({ writer: 'convert/writer/' })
    let finish!: (result: { bytes: Uint8Array; format: 'docx' }) => void
    const run = vi.fn<Runner['run']>(async (_base, _job, options) => {
      options.onProgress?.('convert')
      return new Promise((resolve) => (finish = resolve))
    })
    const onProgress = vi.fn()
    const env = { base: 'https://gladoffice.com/', isolated: true, runner: { run } }
    const done = convert(new Uint8Array([1]), 'doc', 'docx', { onProgress }, env)
    await vi.advanceTimersByTimeAsync(0)
    expect(onProgress).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(170_000)
    expect(onProgress.mock.calls.length).toBeGreaterThanOrEqual(15)
    expect(onProgress).toHaveBeenLastCalledWith('convert')
    finish({ bytes: new Uint8Array([2]), format: 'docx' })
    await done
    const calls = onProgress.mock.calls.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onProgress).toHaveBeenCalledTimes(calls)
  } finally {
    vi.useRealTimers()
  }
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

describe('Apple Pages, Numbers and Keynote (docs/spec/viewers.md, More formats)', () => {
  const base = 'https://gladoffice.com/'
  const echo = () =>
    vi.fn<Runner['run']>(async (_base, job) => ({ bytes: job.bytes, format: job.to }))

  it('opens each one with the module of its family and never writes it', () => {
    expect(moduleFor('pages', 'docx')).toBe('writer')
    expect(moduleFor('numbers', 'xlsx')).toBe('calc')
    expect(moduleFor('key', 'pptx')).toBe('impress')
    expect(canConvert('docx', 'pages')).toBe(false)
    expect(canConvert('xlsx', 'numbers')).toBe(false)
    expect(canConvert('pptx', 'key')).toBe(false)
    expect(canConvert('pages', 'xlsx')).toBe(false)
    expect(isOpenOnly('pages') && isOpenOnly('numbers') && isOpenOnly('key')).toBe(true)
    expect(isOpenOnly('doc')).toBe(false)
  })

  it('a Pages file converts to a Word document', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ modules: { writer: 'convert/writer/' }, reads: ['pages'] }),
          ),
      ),
    )
    const run = echo()
    const env = { base, isolated: true, runner: { run } }
    expect(await available('pages', 'docx', env)).toBe(true)
    const result = await convert(new Uint8Array([7]), 'pages', 'docx', {}, env)
    expect(result.format).toBe('docx')
    expect(run).toHaveBeenCalledWith(
      'https://gladoffice.com/convert/writer/',
      expect.objectContaining({ from: 'pages', to: 'docx', filter: 'MS Word 2007 XML' }),
      {},
    )
  })

  it('is unavailable where the deployed modules do not list the format as one they read', async () => {
    // the stock WebAssembly build leaves libetonyek's import filters out of Writer and Calc
    manifest({ writer: 'convert/writer/', calc: 'convert/calc/', impress: 'convert/impress/' })
    const run = echo()
    const env = { base, isolated: true, runner: { run } }
    for (const [from, to] of [
      ['pages', 'docx'],
      ['numbers', 'xlsx'],
      ['key', 'pptx'],
    ] as const) {
      expect(await available(from, to, env)).toBe(false)
      const error = await convert(new Uint8Array([1]), from, to, {}, env).catch((e) => e)
      expect(error).toBeInstanceOf(ConverterUnavailableError)
      expect(error.reason).toBe('not-deployed')
    }
    expect(run).not.toHaveBeenCalled()
    // the converter's own formats need no such list
    expect(await available('doc', 'docx', env)).toBe(true)
  })
})

describe('Visio and Publisher (docs/spec/viewers.md, More formats)', () => {
  const base = 'https://gladoffice.com/'
  const echo = () =>
    vi.fn<Runner['run']>(async (_base, job) => ({ bytes: job.bytes, format: job.to }))

  it('opens Visio and Publisher files with Impress as PowerPoint and never writes them', () => {
    for (const format of ['vsdx', 'vsd', 'pub'] as const) {
      expect(moduleFor(format, 'pptx')).toBe('impress')
      expect(isOpenOnly(format)).toBe(true)
      expect(canConvert('pptx', format)).toBe(false)
      expect(canConvert(format, 'docx')).toBe(false)
    }
  })

  it('a Visio drawing converts to a PowerPoint presentation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ modules: { impress: 'convert/impress/' }, reads: ['vsdx', 'pub'] }),
          ),
      ),
    )
    const run = echo()
    const env = { base, isolated: true, runner: { run } }
    const result = await convert(new Uint8Array([3]), 'vsdx', 'pptx', {}, env)
    expect(result.format).toBe('pptx')
    expect(run).toHaveBeenCalledWith(
      'https://gladoffice.com/convert/impress/',
      expect.objectContaining({
        from: 'vsdx',
        to: 'pptx',
        filter: 'Impress MS PowerPoint 2007 XML',
      }),
      {},
    )
  })

  it('a format the deployed converter does not list is not tried', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ modules: { impress: 'convert/impress/' }, reads: ['key'] }),
          ),
      ),
    )
    const run = echo()
    const env = { base, isolated: true, runner: { run } }
    for (const format of ['vsdx', 'vsd', 'pub'] as const) {
      expect(await available(format, 'pptx', env)).toBe(false)
      const error = await convert(new Uint8Array([1]), format, 'pptx', {}, env).catch((e) => e)
      expect(error).toBeInstanceOf(ConverterUnavailableError)
      expect(error.reason).toBe('not-deployed')
    }
    expect(run).not.toHaveBeenCalled()
    expect(await available('key', 'pptx', env)).toBe(true)
  })
})
