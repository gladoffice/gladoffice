// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pins, pinBytes, readPins, type OfflineList } from './offline-pins'

const sha = (n: number) => n.toString(16).padStart(64, '0')
const list: OfflineList = {
  version: 1,
  pictures: ['https://img0.gladoffice.com', 'https://img2.gladoffice.com'],
  files: {
    'https://tmpl0.gladoffice.com/svg/library/star.svg': [6, sha(1)],
    'https://tmpl0.gladoffice.com/svg/library/star-copy.svg': [6, sha(1)],
    'https://img0.gladoffice.com/cat.webp': [90_000, sha(2)],
    'https://img2.gladoffice.com/thumb/cat.webp': [5, sha(3)],
    'https://font0.gladoffice.com/bangers/font.css': [12, sha(4)],
  },
}
const base = mkdtempSync(join(tmpdir(), 'gladoffice-pins-'))
const worker = join(base, 'offline-worker.cjs')
afterAll(() => rmSync(base, { recursive: true, force: true }))
// the worker as electron/build.mjs bundles it
beforeAll(async () => {
  await build({
    entryPoints: [join(import.meta.dirname, 'offline-worker.ts')],
    outfile: worker,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'warning',
  })
})

describe('the pinned list off the main process (docs/spec/desktop.md, Offline mode)', () => {
  it('a worker thread reads the list and the main process gets only byte arrays', async () => {
    const file = join(base, 'list.json')
    writeFileSync(file, JSON.stringify(list))
    const dir = join(base, 'offline')
    mkdirSync(dir)
    for (const name of [sha(1), sha(9), `${sha(2)}.part`, 'notes.txt', 'settings.json'])
      writeFileSync(join(dir, name), '')
    const pins = await readPins(file, dir, worker)
    expect(pins.count).toBe(5)
    expect(pins.origins).toEqual(
      new Set([
        'https://font0.gladoffice.com',
        'https://img0.gladoffice.com',
        'https://img2.gladoffice.com',
        'https://tmpl0.gladoffice.com',
      ]),
    )
    const i = pins.find('https://img0.gladoffice.com/cat.webp')
    expect([pins.size(i), pins.sha(i), pins.essential(i)]).toEqual([90_000, sha(2), false])
    // one kept file serves both keys that have its SHA-256
    const { first, kept, stale } = pins.bytes
    for (const key of ['star.svg', 'star-copy.svg'])
      expect(kept[first[pins.find(`https://tmpl0.gladoffice.com/svg/library/${key}`)]!]).toBe(1)
    expect(kept[first[i]!]).toBe(0)
    expect(stale.toSorted()).toEqual([sha(9), `${sha(2)}.part`].toSorted())
    for (const value of Object.values(pins.bytes))
      if (!Array.isArray(value)) expect(ArrayBuffer.isView(value)).toBe(true)
  })

  it('a list the worker cannot read is refused', async () => {
    await expect(readPins(join(base, 'missing.json'), base, worker)).rejects.toThrow()
    const broken = join(base, 'broken.json')
    writeFileSync(broken, '{"version":1,')
    await expect(readPins(broken, base, worker)).rejects.toThrow()
  })

  it('every pinned URL is found by binary search and no other', () => {
    const files: OfflineList['files'] = {}
    for (let n = 0; n < 500; n++)
      files[`https://img0.gladoffice.com/p/${(n * 7919) % 1000}.webp`] = [n, sha(n)]
    const pins = new Pins(pinBytes({ version: 1, pictures: [], files }))
    for (const [key, [size, hash]] of Object.entries(files)) {
      const i = pins.find(key)
      expect([pins.key(i), pins.size(i), pins.sha(i)]).toEqual([key, size, hash])
    }
    expect(pins.find('https://img0.gladoffice.com/p/1000.webp')).toBe(-1)
    expect(pins.find('https://img0.gladoffice.com/p/')).toBe(-1)
    expect(pins.find('')).toBe(-1)
    expect(pins.find('https://zzz.gladoffice.com/')).toBe(-1)
    expect(new Pins(pinBytes({ version: 1, pictures: [], files: {} })).find('a')).toBe(-1)
  })
})
