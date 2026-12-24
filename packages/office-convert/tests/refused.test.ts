// SPDX-License-Identifier: Apache-2.0
// Why an old file does not open: no connection to download the converter, or a password
// (docs/spec/architecture.md, The converter).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isInputError } from '@gladoffice/platform/error-report'
import { available, convert, refusalIn, resetConverter, type Runner } from '../src'

const base = 'https://gladoffice.com/'
afterEach(() => {
  resetConverter()
  vi.unstubAllGlobals()
})

const listed = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ modules: { calc: 'convert/calc/' } }))),
  )
/** the start of an xls; `next` is the record after its BOF */
const xls = (next: number) => {
  const bytes = new Uint8Array(1024)
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  bytes.set([0x09, 0x08, 0x10, 0, 0, 6, 5, 0, ...new Array(12).fill(1), next, 0], 512)
  return bytes
}
const open = (bytes: Uint8Array, run: Runner['run'], onProgress?: () => void) =>
  convert(bytes, 'xls', 'xlsx', onProgress ? { onProgress } : {}, {
    base,
    isolated: true,
    native: null,
    runner: { run },
  }).catch((error: unknown) => error)
const fails: Runner['run'] = async (_base, _job, { onProgress }) => {
  onProgress?.('convert')
  throw new Error('LibreOffice could not open the input document')
}

describe('a refused conversion', () => {
  it('with no connection the converter is not downloaded yet, not missing from the build', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    const refusal = await open(xls(0xe1), vi.fn())
    expect(refusal).toMatchObject({ name: 'ConvertRefusedError', reason: 'converterOffline' })
    // told in the user's language, and never offered for a bug report
    expect(isInputError(await refusalIn('de', refusal))).toBe(true)
    expect(await available('xls', 'xlsx', { base, isolated: true, native: null })).toBe(false)
  })

  it('a module that cannot download with no connection says the same', async () => {
    listed()
    vi.stubGlobal('navigator', { onLine: false })
    const run: Runner['run'] = async (_base, _job, { onProgress }) => {
      onProgress?.('download', 0)
      throw new Error('The converter did not start.')
    }
    expect(await open(xls(0xe1), run, () => {})).toMatchObject({ reason: 'converterOffline' })
    const silent = () => Promise.reject(new Error('The converter did not start.'))
    expect(await open(xls(0xe1), silent, () => {})).toMatchObject({ reason: 'converterOffline' })
    // a converter that ran is on the device: its own failure stays
    expect(await open(xls(0xe1), fails, () => {})).toMatchObject({
      message: 'LibreOffice could not open the input document',
    })
  })

  it('a file with a password is named when the conversion fails, an ordinary one never', async () => {
    listed()
    expect(await open(xls(0x2f), fails)).toMatchObject({
      name: 'ConvertRefusedError',
      reason: 'needsPassword',
    })
    expect(await open(xls(0xe1), fails)).toMatchObject({
      message: 'LibreOffice could not open the input document',
    })
    // Excel's built-in password: the converter opens it, so nothing is said
    const run: Runner['run'] = async (_base, job) => ({ bytes: job.bytes, format: job.to })
    expect(await open(xls(0x2f), run)).toMatchObject({ format: 'xlsx' })
  })
})
