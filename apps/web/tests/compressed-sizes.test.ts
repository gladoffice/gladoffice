// SPDX-License-Identifier: Apache-2.0
// The compressed sizes in gladoffice-build.json (docs/spec/architecture.md, Compressed sizes).
import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { compressedSizes, mapLimited, sizedFile, sizeJobs } from '../config/compressed-sizes'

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
            brotli: brotliCompressSync(bytes, {
              params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
            }).length,
          }
        }),
      )
      await expect(compressedSizes([join(folder, 'missing.js')], 1)).rejects.toThrow(/missing/)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('measures two bundles that differ only in chunk hashes at the same size', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'gladoffice-sizes-'))
    try {
      const bundle = (hashes: string[]) =>
        `import{a}from"./FileMenu-${hashes[0]}.js";const deps=["assets/Select-${hashes[1]}.js","assets/Select-${hashes[2]}.css"];new URL("patch.worker-${hashes[3]}.js",import.meta.url);${'const value = a(deps);\n'.repeat(50)}`
      const first = join(folder, 'first.js')
      const second = join(folder, 'second.js')
      writeFileSync(first, bundle(['B8OomkYz', 'Dvvsgt9o', 'DdDOG6BJ', 'CtOvhNu5']))
      writeFileSync(second, bundle(['q-_Z0aa1', 'xYzzy123', 'A1b2C3d4', '_-_-_-_-']))
      const [a, b] = await compressedSizes([first, second], 2)
      expect(b.brotli).toBe(a.brotli)
      expect(b.gzip).toBe(a.gzip)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
