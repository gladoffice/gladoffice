// SPDX-License-Identifier: Apache-2.0
// The compressed sizes in gladoffice-build.json (docs/spec/architecture.md, Compressed sizes).
import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import {
  compressedSizes,
  hashStandIns,
  mapLimited,
  sizedFile,
  sizeJobs,
} from '../config/compressed-sizes'

const brotli = (bytes: Buffer) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length

describe('compressed sizes', () => {
  it('sizes only the text, script and WebAssembly files', () => {
    for (const file of ['a.js', 'b.css', 'c.wasm', 'index.html', 'd.json', 'e.svg'])
      expect(sizedFile(`/dist/assets/${file}`)).toBe(true)
    for (const file of ['a.webp', 'b.woff2', 'c.png', 'd.jpg', 'e.mp4', 'f.js.map', 'g.br', 'h'])
      expect(sizedFile(`/dist/assets/${file}`)).toBe(false)
  })

  it('uses half the cores unless GLADOFFICE_SIZE_JOBS says otherwise', () => {
    expect(sizeJobs({}, 20)).toBe(10)
    expect(sizeJobs({}, 1)).toBe(1)
    expect(sizeJobs({ GLADOFFICE_SIZE_JOBS: '3' }, 20)).toBe(3)
    expect(sizeJobs({ GLADOFFICE_SIZE_JOBS: '0' }, 20)).toBe(10)
    expect(sizeJobs({ GLADOFFICE_SIZE_JOBS: 'many' }, 20)).toBe(10)
  })

  it('runs no more jobs than its limit', async () => {
    let running = 0
    let most = 0
    const results = await mapLimited([5, 1, 4, 2, 3, 0, 6], 3, async (value) => {
      running++
      most = Math.max(most, running)
      await new Promise((done) => setTimeout(done, value))
      running--
      return value * 10
    })
    expect(most).toBe(3)
    expect(results).toEqual([50, 10, 40, 20, 30, 0, 60])
  })

  it('stops at the first failed job', async () => {
    await expect(
      mapLimited([1, 2, 3], 2, async (value) => {
        if (value === 2) throw new Error('two')
        return value
      }),
    ).rejects.toThrow('two')
  })

  it('measures the same sizes in worker threads', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'gladoffice-sizes-'))
    try {
      const contents = ['a.js', 'b.css', 'c.json', 'd.svg'].map((name, n) =>
        Buffer.from(`/* ${name} */ ${'const value = 1;\n'.repeat(200 * (n + 1))}`),
      )
      const files = contents.map((bytes, n) => {
        const file = join(folder, `${n}.js`)
        writeFileSync(file, bytes)
        return file
      })
      const sizes = await compressedSizes(files, 2)
      expect(sizes).toEqual(
        files.map((file, n) => {
          const bytes = contents[n]
          return {
            file,
            raw: bytes.length,
            gzip: gzipSync(bytes, { level: 9 }).length,
            brotli: brotli(bytes),
          }
        }),
      )
      await expect(compressedSizes([join(folder, 'missing.js')], 1)).rejects.toThrow(/missing/)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('measures two bundles that differ only in chunk hashes at the same size', async () => {
    const folders: string[] = []
    // one build: its output paths, the stand-ins and every file's sizes
    const build = async (hashes: string[]) => {
      const folder = mkdtempSync(join(tmpdir(), 'gladoffice-sizes-'))
      folders.push(folder)
      mkdirSync(join(folder, 'assets'))
      const [menu, selectJs, selectCss, worker, index1, index2, main] = hashes
      const files: Record<string, string> = {
        [`FileMenu-${menu}.js`]: 'export const a = (deps) => deps.length\n',
        [`Select-${selectJs}.js`]: 'export const select = 1\n',
        [`Select-${selectCss}.css`]: '.select { color: red }\n',
        [`pdf.worker.min-${worker}.mjs`]: 'onmessage = () => {}\n',
        [`index-${index1}.js`]: `import{a}from"./FileMenu-${menu}.js";export default a\n`,
        [`index-${index2}.js`]: 'export default 2\n',
        [`main-${main}.js`]:
          `import{a}from"./FileMenu-${menu}.js";const deps=["assets/Select-${selectJs}.js","assets/Select-${selectCss}.css","assets/index-${index1}.js","assets/index-${index2}.js"];new URL("pdf.worker.min-${worker}.mjs",import.meta.url);const icons=["currency-btc-fill.svg","currency-eur-fill.svg"];` +
          'const value = a(deps);\n'.repeat(50),
      }
      for (const [name, text] of Object.entries(files))
        writeFileSync(join(folder, 'assets', name), text)
      const paths = Object.keys(files).map((name) => join('assets', name))
      const standIns = hashStandIns(folder, paths)
      const sized = paths.filter(sizedFile).map((path) => join(folder, path))
      const sizes = await compressedSizes(sized, 2, standIns)
      return { standIns, sizes: sizes.map(({ raw, gzip, brotli }) => ({ raw, gzip, brotli })) }
    }
    try {
      const one = [
        'B8OomkYz',
        'Dvvsgt9o',
        'DdDOG6BJ',
        'CLrFZWeq',
        'Ab3_x9Qe',
        'Zq0-77Lm',
        'Mn4kPq2R',
      ]
      const two = [
        'q-_Z0aa1',
        'xYzzy123',
        'A1b2C3d4',
        '_-_-_-_-',
        'P0o9I8u7',
        'Kk2jJ3hH',
        'Rr5tT6yY',
      ]
      const first = await build(one)
      // same input twice: identical sizes
      expect((await build(one)).sizes).toEqual(first.sizes)
      // only the hashes change: identical sizes and stand-ins
      const second = await build(two)
      expect(second.sizes).toEqual(first.sizes)
      expect(two.map((hash) => second.standIns.get(hash))).toEqual(
        one.map((hash) => first.standIns.get(hash)),
      )
      // every hash has its own stand-in, the two `index-` files included
      const standIns = one.map((hash) => first.standIns.get(hash)!)
      expect(new Set(standIns).size).toBe(one.length)
      for (const standIn of standIns) expect(standIn).toMatch(/^[A-Za-z0-9_-]{8}$/)
      // only the emitted hashes change: `currency-eur-fill.svg` keeps its name
      const main = readFileSync(join(folders[0], 'assets', `main-${one[6]}.js`), 'latin1')
      const measured = one.reduce((text, hash, n) => text.replaceAll(hash, standIns[n]), main)
      expect(first.sizes.at(-1)!.brotli).toBe(brotli(Buffer.from(measured, 'latin1')))
      expect(measured).toContain('currency-eur-fill.svg')
    } finally {
      for (const folder of folders) rmSync(folder, { recursive: true, force: true })
    }
  })

  // A real build's output folder (GLADOFFICE_SIZES_DIST, for example apps/web/dist): the
  // preload list names every chunk, so a placeholder repeated per name measured half of it.
  const dist = process.env.GLADOFFICE_SIZES_DIST
  it.skipIf(!dist)(
    'measures editor-preload.json within 2% of its served size',
    async () => {
      const paths = readdirSync(join(dist!, 'assets'), { recursive: true, encoding: 'utf8' }).map(
        (path) => join('assets', path),
      )
      const file = join(dist!, 'editor-preload.json')
      const [size] = await compressedSizes([file], 1, hashStandIns(dist!, paths))
      const served = brotli(readFileSync(file))
      expect(Math.abs(size.brotli - served) / served).toBeLessThan(0.02)
    },
    120_000,
  )
})
