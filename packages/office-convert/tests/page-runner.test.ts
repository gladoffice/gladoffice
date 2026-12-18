// SPDX-License-Identifier: Apache-2.0
// The shell's stand-in for the converter runner (docs/spec/architecture.md, The converter).
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import type { Runner } from '../src/index'
import { ownPageRunner, type ConverterPage } from '../src/page-runner'

const run = vi.fn<Runner['run']>(async (_base, job) => ({ bytes: job.bytes, format: job.to }))
const frameRunner = vi.fn((): Runner => ({ run }))
vi.mock('../src/frame', () => ({ frameRunner: () => frameRunner() }))

const page = {} as ConverterPage & { top?: unknown }
page.top = page
vi.stubGlobal('window', page)

afterEach(() => {
  delete page.__gladofficeConverterRunner
  vi.clearAllMocks()
})
afterAll(() => {
  vi.unstubAllGlobals()
})

const job = { bytes: new Uint8Array([1]), from: 'doc' as const, to: 'docx' as const, filter: 'x' }

it('the page runner loads the frame runner on the first conversion', async () => {
  ownPageRunner()
  const owned = page.__gladofficeConverterRunner!
  expect(frameRunner).not.toHaveBeenCalled()
  const signal = new AbortController().signal
  await Promise.all([owned.run('a/', job, { signal }), owned.run('b/', job, {})])
  expect(frameRunner).toHaveBeenCalledTimes(1)
  expect(run).toHaveBeenCalledWith('a/', job, { signal })
  expect(run).toHaveBeenCalledWith('b/', job, {})
  // a second owner keeps the first page's runner
  ownPageRunner()
  expect(page.__gladofficeConverterRunner).toBe(owned)
})

it('a runner that failed to start is started again on the next conversion', async () => {
  ownPageRunner()
  const owned = page.__gladofficeConverterRunner!
  frameRunner.mockImplementationOnce(() => {
    throw new Error('no runner')
  })
  await expect(owned.run('a/', job, {})).rejects.toThrow('no runner')
  await expect(owned.run('a/', job, {})).resolves.toEqual({ bytes: job.bytes, format: 'docx' })
  expect(frameRunner).toHaveBeenCalledTimes(2)
})
