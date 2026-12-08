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
    // one build from its hashes: the stand-ins and each file's sizes, by file
    const build = async (h: Record<string, string>) => {
      const folder = mkdtempSync(join(tmpdir(), 'gladoffice-sizes-'))
      folders.push(folder)
      mkdirSync(join(folder, 'assets'))
      const files: Record<string, [string, string]> = {
        menu: [`FileMenu-${h.menu}.js`, 'export const a = (deps) => deps.length\n'],
        selectJs: [`Select-${h.selectJs}.js`, 'export const select = 1\n'],
        selectCss: [`Select-${h.selectCss}.css`, '.select { color: red }\n'],
        worker: [`pdf.worker.min-${h.worker}.mjs`, 'onmessage = () => {}\n'],
        index1: [
          `index-${h.index1}.js`,
          `import{a}from"./FileMenu-${h.menu}.js";export default a\n`,
        ],
        index2: [`index-${h.index2}.js`, 'export default 2\n'],
        // two chains of wrappers equal but for the hashes they name: only later rounds part them
        outer1: [`outer-${h.outer1}.js`, `export*from"./middle-${h.middle1}.js"\n`],
        outer2: [`outer-${h.outer2}.js`, `export*from"./middle-${h.middle2}.js"\n`],
        middle1: [`middle-${h.middle1}.js`, `export*from"./wrap-${h.wrap1}.js"\n`],
        middle2: [`middle-${h.middle2}.js`, `export*from"./wrap-${h.wrap2}.js"\n`],
        wrap1: [`wrap-${h.wrap1}.js`, `export*from"./locale-${h.locale1}.js"\n`],
        wrap2: [`wrap-${h.wrap2}.js`, `export*from"./locale-${h.locale2}.js"\n`],
        locale1: [`locale-${h.locale1}.js`, 'export default "one"\n'],
        locale2: [`locale-${h.locale2}.js`, 'export default "two"\n'],
        main: [
          `main-${h.main}.js`,
          `import{a}from"./FileMenu-${h.menu}.js";import"./outer-${h.outer1}.js";const deps=["assets/Select-${h.selectJs}.js","assets/Select-${h.selectCss}.css","assets/index-${h.index1}.js","assets/index-${h.index2}.js"];new URL("pdf.worker.min-${h.worker}.mjs",import.meta.url);const icons=["currency-btc-fill.svg","currency-eur-fill.svg"];` +
            'const value = a(deps);\n'.repeat(50),
        ],
      }
      for (const [name, text] of Object.values(files))
        writeFileSync(join(folder, 'assets', name), text)
      // the preload list names every chunk once
      const names = Object.values(files).map(([name]) => `assets/${name}`)
      writeFileSync(join(folder, 'editor-preload.json'), JSON.stringify({ files: names }))
      // in the hashed names' order, as a build lists them
      const standIns = hashStandIns(folder, names.map((name) => join(...name.split('/'))).sort())
      const roles = [...Object.keys(files), 'preload']
      const paths = [
        ...Object.values(files).map(([name]) => join(folder, 'assets', name)),
        join(folder, 'editor-preload.json'),
      ]
      const sizes = await compressedSizes(paths, 2, standIns)
      return {
        folder,
        standIns,
        sizes: Object.fromEntries(
          sizes.map(({ raw, gzip, brotli }, n) => [roles[n], { raw, gzip, brotli }]),
        ),
      }
    }
    try {
      const one = {
        menu: 'B8OomkYz',
        selectJs: 'Dvvsgt9o',
        selectCss: 'DdDOG6BJ',
        worker: 'CLrFZWeq',
        index1: 'Ab3_x9Qe',
        index2: 'Zq0-77Lm',
        outer1: 'Caaaaaa3',
        outer2: 'Dzzzzzz4',
        middle1: 'Baaaaaa5',
        middle2: 'Czzzzzz6',
        wrap1: 'Aaaaaaa1',
        wrap2: 'Zzzzzzz2',
        locale1: 'Bk3jJ3hH',
        locale2: 'Cr5tT6yY',
        main: 'Mn4kPq2R',
      }
      // other hashes, and each pair of names sort the other way
      const two = {
        menu: 'q-_Z0aa1',
        selectJs: 'xYzzy123',
        selectCss: 'A1b2C3d4',
        worker: '_-_-_-_-',
        index1: 'P0o9I8u7',
        index2: 'Kk2jJ3hH',
        outer1: 'Dyyyyyy3',
        outer2: 'Cbbbbbb4',
        middle1: 'Cyyyyyy5',
        middle2: 'Bbbbbbb6',
        wrap1: 'Zyyyyyy1',
        wrap2: 'Abbbbbb2',
        locale1: 'Dq0-77Lm',
        locale2: 'A9xYzzy1',
        main: 'Rr5tT6yY',
      }
      const first = await build(one)
      // same input twice: identical sizes
      expect((await build(one)).sizes).toEqual(first.sizes)
      // only the hashes change: identical sizes and stand-ins
      const second = await build(two)
      expect(second.sizes).toEqual(first.sizes)
      const roles = Object.keys(one) as (keyof typeof one)[]
      expect(roles.map((role) => second.standIns.get(two[role]))).toEqual(
        roles.map((role) => first.standIns.get(one[role])),
      )
      // every hash has its own stand-in, the files that share a name included
      const standIns = roles.map((role) => first.standIns.get(one[role])!)
      expect(new Set(standIns).size).toBe(roles.length)
      for (const standIn of standIns) expect(standIn).toMatch(/^[A-Za-z0-9_-]{8}$/)
      // only the emitted hashes change: `currency-eur-fill.svg` keeps its name
      const main = readFileSync(join(first.folder, 'assets', `main-${one.main}.js`), 'latin1')
      const measured = roles.reduce(
        (text, role, n) => text.replaceAll(one[role], standIns[n]),
        main,
      )
      expect(first.sizes.main.brotli).toBe(brotli(Buffer.from(measured, 'latin1')))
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
