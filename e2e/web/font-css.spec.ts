// SPDX-License-Identifier: Apache-2.0
// A style prompt's fonts (docs/spec/stylepick.md 8.1, Fonts; docs/spec/architecture.md, Fonts
// site, Stylesheets and downloads): a page that links a family's font.css on the font site,
// and a page that serves the unzipped per-face downloads beside itself, both draw in the font. Two
// local servers stand in for the font site and the page's own site; no app is needed.
import { expect, test, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { writeFontSites } from '../../apps/web/config/font-site'
import { lanePort, repoRoot } from './helpers'

const FONT_PORT = lanePort(60)
const PAGE_PORT = lanePort(80)
const fontSite = `http://127.0.0.1:${FONT_PORT}/`
const pageSite = `http://127.0.0.1:${PAGE_PORT}/`
/**
 * a Latin display face that no system has, a CJK family with its many slices, and a family
 * with two faces (upright and italic), so two zips unzip into one folder
 */
const FAMILIES = { 'Press Start 2P': 'ABC', 'Noto Sans SC': '中文字体', Inter: 'Abc' }

const hosted = resolve(repoRoot, 'packages/fonts/hosted')
const manifest = JSON.parse(readFileSync(join(hosted, 'manifest.json'), 'utf8')) as {
  families: Record<string, { slug: string }>
}
const slug = (family: string) => manifest.families[family]!.slug

let root = ''
const servers: ChildProcess[] = []

async function serve(dir: string, port: number) {
  const server = spawn(
    process.execPath,
    [join(repoRoot, 'tools/serve-static.mjs'), dir, `${port}`],
    {
      stdio: 'ignore',
    },
  )
  servers.push(server)
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/`)
      return
    } catch {
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  throw new Error(`no server on ${port}`)
}

const page = (links: string[]) =>
  `<!doctype html><meta charset="utf-8">${links.map((l) => `<link rel="stylesheet" href="${l}">`).join('')}` +
  Object.entries(FAMILIES)
    .map(([f, text]) => `<p style="font-family:'${f}', sans-serif">${text}</p>`)
    .join('')

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'gladoffice-font-css-'))
  // the font site for the two families only
  const mini = join(root, 'hosted')
  mkdirSync(mini)
  const families = Object.fromEntries(Object.keys(FAMILIES).map((f) => [f, manifest.families[f]]))
  writeFileSync(join(mini, 'manifest.json'), JSON.stringify({ version: 1, families }))
  for (const f of Object.keys(FAMILIES))
    cpSync(join(hosted, slug(f)), join(mini, slug(f)), { recursive: true })
  writeFontSites(mini, [join(root, 'font-site')], [fontSite])
  // the page's own site: linked, and downloaded (every face's zip unzipped into fonts/<slug>/)
  const site = join(root, 'page-site')
  mkdirSync(site)
  writeFileSync(join(site, '_headers'), '')
  writeFileSync(
    join(site, 'linked.html'),
    page(Object.keys(FAMILIES).map((f) => `${fontSite}${slug(f)}/font.css`)),
  )
  const sheets: string[] = []
  for (const f of Object.keys(FAMILIES)) {
    const s = slug(f)
    const zips = readdirSync(join(root, 'font-site', s)).filter((name) => name.endsWith('.zip'))
    expect(zips.length, f).toBeGreaterThan(0)
    mkdirSync(join(site, 'fonts', s), { recursive: true })
    for (const zip of zips) {
      const files = unzipSync(readFileSync(join(root, 'font-site', s, zip)))
      for (const [name, bytes] of Object.entries(files)) {
        if (name.endsWith('.css')) sheets.push(`fonts/${s}/${name}`)
        writeFileSync(join(site, 'fonts', s, name), bytes)
      }
    }
  }
  // each face its own stylesheet: no zip's overwrites another's
  expect(sheets.filter((sheet) => sheet.startsWith(`fonts/${slug('Inter')}/`)).sort()).toEqual([
    `fonts/${slug('Inter')}/font-100-900-italic.css`,
    `fonts/${slug('Inter')}/font-100-900.css`,
  ])
  writeFileSync(join(site, 'downloaded.html'), page(sheets))
  await serve(join(root, 'font-site'), FONT_PORT)
  await serve(site, PAGE_PORT)
})

test.afterAll(() => {
  for (const s of servers) s.kill()
  if (root) rmSync(root, { recursive: true, force: true })
})

/** every family loads faces for its text, and the browser then has it */
async function expectFonts(p: Page, path: string) {
  await p.goto(`${pageSite}${path}`)
  const result = await p.evaluate(async (families) => {
    const out: Record<string, { faces: number; check: boolean }> = {}
    for (const [family, text] of Object.entries(families)) {
      const spec = `16px "${family}"`
      const faces = await document.fonts.load(spec, text)
      out[family] = {
        faces: faces.filter((f) => f.status === 'loaded').length,
        check: document.fonts.check(spec, text),
      }
    }
    return out
  }, FAMILIES)
  for (const family of Object.keys(FAMILIES)) {
    expect(result[family]!.faces, `${path}: ${family}`).toBeGreaterThan(0)
    expect(result[family]!.check, `${path}: ${family}`).toBe(true)
  }
}

test.describe('font stylesheets for prompts', () => {
  test("a page linking the font site's font.css draws in the font", async ({ page: p }) => {
    await expectFonts(p, 'linked.html')
  })

  test("a page serving a family's unzipped face downloads draws in the font", async ({
    page: p,
  }) => {
    await expectFonts(p, 'downloaded.html')
  })
})
