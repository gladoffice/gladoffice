// SPDX-License-Identifier: MIT
// The website template QA scan on synthetic pages (docs/spec/quality.md, Website template QA scan)
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { scanPage } from '../tools/website-qa.mjs'

type Finding = { kind: string; id: string; width: number; scheme?: string; state?: string }

const dir = mkdtempSync(join(tmpdir(), 'website-qa-'))
let browser: Browser

/** a page like the export's: elements carry `data-el-id` and `data-el-type` */
function page(name: string, css: string, body: string): string {
  const file = join(dir, `${name}.html`)
  writeFileSync(
    file,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:18px/1.4 sans-serif;background:#fff;color:#111}section{padding:40px}${css}</style></head><body>${body}</body></html>`,
  )
  return pathToFileURL(file).href
}

const scan = async (url: string, opts = {}): Promise<Finding[]> =>
  await scanPage(browser, url, { label: 'p', ...opts })

beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('website QA scan', () => {
  it('finds a hover block that covers a button text', async () => {
    const url = page(
      'hover',
      '.b{position:relative;display:inline-block;padding:14px 20px;background:#1d3557;color:#fff}.b::after{content:"";position:absolute;inset:0;background:#e63946;opacity:0}.b:hover::after{opacity:1}',
      '<section><a href="#x" class="b" data-el-id="book" data-el-type="text"><div>Book a table</div></a></section>',
    )
    const f = await scan(url)
    const hits = f.filter((x) => x.id === 'book' && /^hover-(covers|hides)-text$/.test(x.kind))
    expect(hits.map((x) => x.state)).toContain('hover')
    expect(hits.some((x) => x.state === 'focus')).toBe(false)
  }, 120_000)

  it('finds text drawn in its own background colour, in the dark scheme only', async () => {
    const url = page(
      'same',
      '.card{background:#f1e9d2;color:#2b2b2b;padding:20px}@media (prefers-color-scheme:dark){.card{background:#222;color:#232323}}',
      '<section><div class="card"><div data-el-id="lede" data-el-type="text"><span>Doors open at seven</span></div></div></section>',
    )
    const f = await scan(url, { hover: false })
    const same = f.filter((x) => x.id === 'lede' && x.kind === 'same-colour')
    expect(same.map((x) => x.scheme)).toEqual(['dark'])
  }, 120_000)

  it('finds a picture lost at 320 px, and lists deliberate phone hiding apart', async () => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const url = page(
      'lost',
      'img{display:block;width:200px;height:120px}@media (max-width:360px){.gone{display:none}}@media (max-width:639px){.phone-off{display:none}}',
      `<section><img class="gone" src="${png}" alt="" data-el-id="hero-pic" data-el-type="image"><img class="phone-off" src="${png}" alt="" data-el-id="deco-pic" data-el-type="image"></section>`,
    )
    const f = await scan(url, {
      hover: false,
      deliberate: new Map([['deco-pic', 'hidden at phone']]),
    })
    expect(f.find((x) => x.id === 'hero-pic')?.kind).toBe('lost-at-320')
    expect(f.find((x) => x.id === 'deco-pic')?.kind).toBe('lost-deliberate')
  }, 120_000)
})
