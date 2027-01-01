// SPDX-License-Identifier: Apache-2.0
// The font for rare Chinese characters, which the package does not carry (docs/spec/fonts.md,
// PDF editor): downloaded with a stub fetch, from the checkout's own file.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { rareHanFont } from '../src/formats/pdf'
import { RARE_HAN } from '../src/rare-han-pin'
import { run, tempDir, writeMinimalPdf } from './helpers'

// the sources run in a checkout, which reads its own file: as in the package, there is none
const packaged = vi.hoisted(() => ({ fonts: '' }))
vi.mock('../src/resources', async (original) => ({
  ...(await original<typeof import('../src/resources')>()),
  pdfFallbackFontsDir: () => packaged.fonts,
}))

const FILE = resolve(__dirname, '../../../apps/pdf/assets/fonts/RareHan.ttf.gz')
const body = () => new Response(readFileSync(FILE))

beforeAll(() => {
  packaged.fonts = tempDir()
  copyFileSync(
    join(dirname(FILE), 'NotoSans-Regular.ttf'),
    join(packaged.fonts, 'NotoSans-Regular.ttf'),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('the font for rare Chinese characters', () => {
  it('is pinned to the file the app ships', () => {
    expect(createHash('sha256').update(readFileSync(FILE)).digest('hex')).toBe(RARE_HAN.sha256)
  })

  it('the font for rare Chinese characters is downloaded once from our own site and checked', async () => {
    const cache = tempDir()
    const log: string[] = []
    const ctx = { env: { GLADOFFICE_CACHE_DIR: cache }, log: (line: string) => log.push(line) }
    const fetch = vi.fn(async () => body())
    expect((await rareHanFont(ctx, fetch))?.length).toBe(readFileSync(FILE).length)
    expect((await rareHanFont(ctx, fetch))?.length).toBe(readFileSync(FILE).length)
    expect(fetch.mock.calls).toEqual([
      [`https://gladoffice.com/${RARE_HAN.path}`, { redirect: 'error' }],
    ])
    expect(log).toEqual([expect.stringContaining('from gladoffice.com')])

    // another file under that address is refused, and nothing of it is kept
    const other = tempDir()
    const wrong = vi.fn(async () => new Response('<html>'))
    expect(await rareHanFont({ ...ctx, env: { GLADOFFICE_CACHE_DIR: other } }, wrong)).toBeNull()
    expect(log.at(-1)).toContain('SHA-256')
    expect(existsSync(join(other, 'fonts')) ? readdirSync(join(other, 'fonts')) : []).toEqual([])
  })

  it('a PDF text downloads it only for a rare character, and is refused without it', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'p.pdf'))
    const ownFetch = globalThis.fetch
    let online = false
    const asked: string[] = []
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      if (!String(args[0]).startsWith('https:')) return ownFetch(...args)
      asked.push(String(args[0]))
      if (!online) throw new Error('offline')
      return body()
    })
    const mark = (text: string) => {
      writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'pdf_watermark_add', text }]))
      const args = ['pdf', 'apply', pdf, '--ops', join(dir, 'ops.json')]
      return run([...args, '--out', join(dir, 'out.pdf'), '--force', '--json'], {
        env: { ...process.env, GLADOFFICE_CACHE_DIR: join(dir, 'cache') },
      })
    }
    const common = await mark('Ελλάδα 内部资料')
    expect(common.code, common.stdout + common.stderr).toBe(0)
    expect(asked).toEqual([])

    const refused = await mark('\u{20000}')
    expect(refused.code).not.toBe(0)
    expect(refused.stdout).toContain('Connect to the internet')
    expect(refused.stderr).toContain('could not download')

    online = true
    const rare = await mark('\u{20000}')
    expect(rare.code, rare.stdout + rare.stderr).toBe(0)
    expect(asked).toHaveLength(2)
  })
})
