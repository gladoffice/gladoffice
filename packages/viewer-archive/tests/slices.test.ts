// SPDX-License-Identifier: Apache-2.0
// Unpacking and packing leave the page free (docs/spec/viewers.md, Archive): counted in other
// tasks that ran meanwhile, not in time.
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { afterEach, expect, test, vi } from 'vitest'
import { readArchive } from '../src/archive'
import { zipOf } from '../src/extract'

const streams = vi.hoisted(() => ({ made: 0 }))
vi.mock('fflate', async (original) => {
  const real = await original<typeof import('fflate')>()
  return {
    ...real,
    Inflate: class extends real.Inflate {
      constructor(...from: ConstructorParameters<typeof real.Inflate>) {
        super(...from)
        streams.made++
      }
    },
    ZipDeflate: class extends real.ZipDeflate {
      constructor(...from: ConstructorParameters<typeof real.ZipDeflate>) {
        super(...from)
        streams.made++
      }
    },
  }
})

afterEach(() => {
  vi.restoreAllMocks()
})

test('small entries are unpacked and packed without a stream each', async () => {
  const text = new TextEncoder().encode('a small file, a small file')
  const zip = zipSync({ 'a.txt': text, 'b/c.txt': text, 'empty.txt': new Uint8Array(0) })
  const { entries } = await readArchive('small.zip', zip)
  streams.made = 0
  const { bytes, skipped } = await zipOf(entries)
  expect(skipped).toEqual([])
  expect(streams.made).toBe(0)
  const back = await readArchive('again.zip', bytes)
  expect(back.entries.map((entry) => [entry.path, entry.size])).toEqual(
    entries.map((entry) => [entry.path, entry.size]),
  )
  expect(back.entries[0]!.packed).toBeLessThan(text.length)
  expect([...(await back.entries[0]!.read())]).toEqual([...text])
})

/** the result of `work`, and how many other tasks ran before it came */
async function whileOthersRun<T>(work: () => Promise<T>): Promise<{ result: T; tasks: number }> {
  // every look at the clock is a slice later, so each step ends its slice on any machine
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
  let tasks = 0
  let running = true
  const other = () => {
    if (!running) return
    tasks++
    setImmediate(other)
  }
  setImmediate(other)
  const result = await work()
  running = false
  return { result, tasks }
}

for (const method of ['LZMA', 'LZMA2'])
  test(`a large ${method} 7z entry unpacks a step at a time, once for two readers`, async () => {
    const path = join(import.meta.dirname, 'fixtures', `large-${method}.7z`)
    const entry = (await readArchive('large.7z', new Uint8Array(readFileSync(path)))).entries[0]!
    const { result, tasks } = await whileOthersRun(() => Promise.all([entry.read(), entry.read()]))
    for (const bytes of result) {
      expect(bytes.length).toBe(2 * 1024 * 1024)
      expect(bytes.every((byte) => byte === 97)).toBe(true)
    }
    expect(tasks).toBeGreaterThan(20)
    // 64 steps for one decoding
    expect(tasks).toBeLessThan(110)
  })

test('a large zip entry unpacks a step at a time', async () => {
  for (const level of [0, 6] as const) {
    const data = new Uint8Array(randomBytes(1024 * 1024))
    const zip = zipSync({ 'data.bin': data }, { level })
    const entry = (await readArchive('large.zip', zip)).entries[0]!
    const { result, tasks } = await whileOthersRun(() => entry.read())
    expect(Buffer.compare(result, data)).toBe(0)
    expect(tasks).toBeGreaterThan(20)
  }
})

test('Save As ZIP packs a step at a time and keeps the dates', async () => {
  const data = new Uint8Array(randomBytes(3 * 1024 * 1024))
  const mtime = new Date(2026, 11, 23, 10, 20, 30)
  const entry = (path: string, bytes: Uint8Array) => ({
    path,
    dir: false,
    size: bytes.length,
    modified: mtime,
    read: async () => bytes,
  })
  const { result, tasks } = await whileOthersRun(() =>
    zipOf([entry('a.bin', data), entry('empty.txt', new Uint8Array(0))]),
  )
  expect(tasks).toBeGreaterThan(20)
  const back = unzipSync(result.bytes)
  expect(Buffer.compare(back['a.bin']!, data)).toBe(0)
  expect(back['empty.txt']).toHaveLength(0)
  const again = await readArchive('again.zip', result.bytes)
  expect(again.entries.map((e) => e.modified)).toEqual([mtime, mtime])
})
