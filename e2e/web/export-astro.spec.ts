// SPDX-License-Identifier: Apache-2.0
// The Astro project export (docs/spec/editors/website-app.md, Export › Astro project) as the
// browser makes it: File › Export design › Astro project (.zip) downloads the website folder
// re-packaged, a page per page file, the fly-through runtime and the pictures in public/; the
// Hugo project of a fly-through has its pictures too.
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { exportHtml, openTemplate } from './fly-through-helpers'

test.describe.configure({ timeout: 240_000 })

/** File › Export design › Astro or Hugo project (.zip): the zip's files by path */
async function exportProject(
  page: Page,
  frame: FrameLocator,
  testInfo: TestInfo,
  name: 'Astro' | 'Hugo',
) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(`Export as ${name} project (.zip)`).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(new RegExp(`-${name.toLowerCase()}\\.zip$`))
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  return unzipSync(new Uint8Array(readFileSync(path)))
}

/** every file under `dir`, by its path there */
function folderFiles(dir: string): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>()
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name)
      if (statSync(path).isDirectory()) walk(path)
      else out.set(relative(dir, path).split('\\').join('/'), readFileSync(path))
    }
  }
  walk(dir)
  return out
}

/** the pictures `markup` names */
const picturesIn = (markup: Uint8Array): string[] =>
  strFromU8(markup).match(/\bassets\/[\w-]+\.\w+/g) ?? []

/**
 * Each picture the pages of a project name is there, and as many as the website folder's own
 * pages name: none for a template whose pictures this build has not. The content of all its `assets/`.
 */
function checkPictures(
  files: Record<string, Uint8Array>,
  pages: string,
  served: string,
  folder: Map<string, Uint8Array>,
) {
  const named = Object.keys(files)
    .filter((path) => path.startsWith(pages))
    .flatMap((path) => picturesIn(files[path]!))
  const own = [...folder].flatMap(([path, bytes]) =>
    path.endsWith('.html') ? picturesIn(bytes) : [],
  )
  expect(named).toHaveLength(own.length)
  for (const path of named) expect(files[served + path], path).toBeDefined()
  const assets = Object.keys(files).filter((path) => path.startsWith(`${served}assets/`))
  return new Set(assets.map((path) => Buffer.from(files[path]!).toString('base64')))
}

/** the Astro zip of `template` against its own website folder */
async function checkAstro(page: Page, testInfo: TestInfo, template: string) {
  const { frame } = await openTemplate(page, template)
  const folder = folderFiles(await exportHtml(page, frame, testInfo, 'html'))
  const astro = await exportProject(page, frame, testInfo, 'Astro')
  const text = (path: string) => {
    expect(astro[path], path).toBeDefined()
    return strFromU8(astro[path]!)
  }

  const pkg = JSON.parse(text('package.json'))
  expect(Object.keys(pkg.dependencies)).toEqual(['astro'])
  expect(pkg.dependencies.astro).toMatch(/^\^\d+\.\d+\.\d+$/)
  expect(text('astro.config.mjs')).toContain("output: 'static'")
  expect(text('README.md')).toContain('npm run dev')
  expect(text('src/layouts/Base.astro')).toContain('<slot name="head" />')

  // a page per page file of the folder, with its texts beside it
  const pages = [...folder.keys()].filter((p) => p.endsWith('.html'))
  expect(pages).toContain('index.html')
  for (const file of pages) {
    const slug = file.replace(/\.html$/, '')
    const markup = text(`src/pages/${slug}.astro`)
    expect(markup).toContain(`import text from '../content/${slug}.json'`)
    const texts = JSON.parse(text(`src/content/${slug}.json`))
    expect(Object.keys(texts).length, slug).toBeGreaterThan(1)
    for (const tag of markup.match(/<(script|style)\b[^>]*>/g) ?? [])
      expect(tag, slug).toContain('is:inline')
  }
  expect(Object.keys(astro).filter((p) => p.endsWith('.html'))).toEqual([])
  // every other file of the folder sits unchanged in public/, those of assets/ named after their content
  const kept = checkPictures(astro, 'src/pages/', 'public/', folder)
  for (const [path, bytes] of folder) {
    if (path.startsWith('assets/')) {
      expect(kept.has(Buffer.from(bytes).toString('base64')), path).toBe(true)
      continue
    }
    if (path.endsWith('.html') || path.endsWith('.css') || path === 'README.md') {
      if (path === 'fonts/fonts.css') expect(astro[`public/${path}`], path).toEqual(bytes)
      continue
    }
    expect(astro[`public/${path}`], path).toEqual(bytes)
  }
  return { frame, folder, text }
}

test('a fly-through website exports as an Astro project', async ({ page }, testInfo) => {
  const { frame, folder, text } = await checkAstro(
    page,
    testInfo,
    'website-chair-in-the-round-g35379',
  )
  const runtimes = [...folder.keys()].filter((p) => /^js\/fly-through-[a-z0-9-]+\.js$/.test(p))
  expect(runtimes.length).toBeGreaterThan(0)
  const home = text('src/pages/index.astro')
  expect(home).toMatch(/<script [^>]*src="js\/fly-through-[a-z0-9-]+\.js"[^>]*is:inline/)
  expect(home).toMatch(/id="gladoffice-fly-through"/)
  expect([...folder.keys()].some((p) => /^assets\/fly-through-1-1\.\w+$/.test(p))).toBe(true)
  checkPictures(await exportProject(page, frame, testInfo, 'Hugo'), 'layouts/', 'static/', folder)
})

test('a plain website exports as an Astro project', async ({ page }, testInfo) => {
  const { folder, text } = await checkAstro(page, testInfo, 'website-four-weathers-tea-room-g30406')
  expect([...folder.keys()].some((p) => p.startsWith('js/fly-through-'))).toBe(false)
  expect(text('src/pages/index.astro')).toMatch(/<script [^>]*src="js\/site\.js"/)
  expect(text('src/styles/site.css').length).toBeGreaterThan(0)
})
