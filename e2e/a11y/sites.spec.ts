// SPDX-License-Identifier: Apache-2.0
// The accessibility scan of the style site, the Help site, the developer docs and the small
// pages (docs/spec/accessibility.md, The sites): one page of every type, with axe-core, with
// Tab, and at 320 px. sites.config.ts serves the builds, a project for each site.
import { expect, type Page } from '@playwright/test'
import { test } from '../styles-site/guard'
import { report, scanFrame, summary, type Finding } from './axe'
import { focusStop, type Stop } from './focus'

type Site = 'styles' | 'help' | 'docs' | 'small'
type Open = [name: string, open: (page: Page) => Promise<void>]

const languageList: Open = [
  'language list',
  async (page) => {
    await page.locator('.language-menu summary').press('Enter')
    await expect(page.locator('.language-list')).toBeVisible()
  },
]
/** the phone bar's one menu, with its Language submenu */
const barMenu: Open = [
  'bar menu',
  async (page) => {
    await page.locator('.bar-menu summary').press('Enter')
    await expect(page.locator('.bar-menu [role="menu"]').first()).toBeVisible()
  },
]
const fillSearch =
  (box: string, results: string, words: string) =>
  async (page: Page): Promise<void> => {
    await page.locator(box).first().focus()
    await page.locator(box).first().fill(words)
    await expect(page.locator(results).first()).toBeVisible()
  }
const press =
  (button: string, shows: string) =>
  async (page: Page): Promise<void> => {
    await page.locator(button).first().press('Enter')
    await expect(page.locator(shows).first()).toBeVisible()
  }

interface PageType {
  type: string
  /** the address without its language; `{lang}` is put before it (`/de/styles`) */
  path: string
  /** what opens on it, at 1280 px and at 390 px */
  wide?: Open[]
  narrow?: Open[]
  /** in English only */
  english?: true
}

const TYPES: Record<Site, PageType[]> = {
  styles: [
    {
      type: 'home',
      path: '/styles/',
      wide: [
        languageList,
        ['search results', fillSearch('#browse-q', '.style-cards li', 'art')],
        ['search without results', fillSearch('#browse-q', '.browse-none', 'zzzzqq')],
      ],
      narrow: [barMenu, ['filters', press('.browse-toggle', '#browse-panel')]],
    },
    { type: 'list page', path: '/styles/page/2' },
    { type: 'category', path: '/styles/c/art-movements' },
    { type: 'category list page', path: '/styles/c/art-movements/page/2' },
    { type: 'sub-category', path: '/styles/c/art-movements/early-modernism' },
    { type: 'calendar', path: '/styles/calendar' },
    { type: 'favourites', path: '/styles/favourites' },
    {
      type: 'style',
      path: '/styles/bauhaus',
      wide: [
        ['bar search results', fillSearch('.shell-search input', '.search-results li', 'art')],
        ['bar search without results', fillSearch('.shell-search input', '.search-none', 'zzzqq')],
      ],
    },
    // a style of each other composition (styles-site.md, Compositions)
    { type: 'style, collage', path: '/styles/cyberpunk', english: true },
    { type: 'style, notebook', path: '/styles/collage', english: true },
    { type: 'style, gallery', path: '/styles/watercolor', english: true },
    { type: 'style, poster', path: '/styles/woodcut', english: true },
    { type: 'style, screen', path: '/styles/monoline', english: true },
    { type: 'style, panels', path: '/styles/ligne-claire', english: true },
    { type: 'style, editorial', path: '/styles/minimalism', english: true },
    { type: 'style, contact', path: '/styles/photo-aerial', english: true },
    { type: 'style, folio', path: '/styles/prof-cafe', english: true },
    { type: 'not found', path: '/styles/404', english: true },
  ],
  help: [
    { type: 'home', path: '/help', wide: [languageList], narrow: [barMenu] },
    { type: 'apps', path: '/help/apps' },
    { type: 'app', path: '/help/apps/pdf' },
    { type: 'formats', path: '/help/formats' },
    { type: 'format', path: '/help/formats/docx' },
    { type: 'conversions', path: '/help/conversions' },
    { type: 'conversion', path: '/help/conversions/heic-to-jpg' },
    { type: 'guide', path: '/help/getting-started' },
    { type: 'shortcuts guide', path: '/help/shortcuts' },
    { type: 'app shortcuts', path: '/help/shortcuts/doc' },
    { type: 'not found', path: '/404', english: true },
  ],
  docs: [
    { type: 'home', path: '/docs', wide: [languageList], narrow: [barMenu] },
    { type: 'command line', path: '/docs/cli' },
    { type: 'MCP', path: '/docs/mcp' },
    { type: 'operations', path: '/docs/ai-operations/docs' },
    { type: 'operations index', path: '/docs/ai-operations' },
    { type: 'file format', path: '/docs/file-formats/gladdoc' },
    { type: 'AI guide', path: '/docs/ai-guide/design' },
    { type: 'samples', path: '/docs/samples' },
    { type: 'changelog', path: '/docs/changelog' },
    { type: 'not found', path: '/404', english: true },
  ],
  small: [
    { type: 'about', path: '/about', wide: [languageList], narrow: [barMenu] },
    { type: 'privacy', path: '/privacy' },
    { type: 'licences', path: '/licenses' },
    { type: 'connector', path: '/connector' },
    { type: 'not found', path: '/404.html', english: true },
  ],
}

/** WCAG 2.2 A and AA with axe's best practices, contrast included: these pages have no document */
const runOptions = {
  runOnly: {
    type: 'tag',
    values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
  },
  rules: { 'target-size': { enabled: true } },
  iframes: false,
  resultTypes: ['violations'],
}
/** a template's picture or live preview is a document, not the page */
const documents = ['iframe']

/** a right-to-left, a Chinese-character and a long-worded language beside English */
const LANGS = (process.env.GLADOFFICE_A11Y_LANGS ?? 'en,ar,ja,de').split(',')
const WIDTHS = [1280, 390] as const

const address = (path: string, lang: string) => (lang === 'en' ? path : `/${lang}${path}`)

async function visit(page: Page, path: string, width: number, scheme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
  await page.setViewportSize({ width, height: 900 })
  const answer = await page.goto(path)
  // the not-found page is as accessible as the page it stands for
  if (!path.includes('404')) expect(answer?.status(), path).toBe(200)
  // Astro takes `ssr` off an island once it runs; a prompt box waits until it is scrolled to
  await expect(page.locator('astro-island[ssr]:not([client="visible"])')).toHaveCount(0)
  if (path.endsWith('/calendar')) await expect(page.locator('.calendar-layout')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

async function scan(page: Page, where: string): Promise<Finding[]> {
  const found = (await scanFrame(page.mainFrame(), where, {
    options: runOptions,
    exclude: documents,
  }))!
  for (const finding of found) report('', finding)
  return found
}

// a project runs the tests whose name starts with its site
for (const [site, types] of Object.entries(TYPES))
  test.describe(() => {
    for (const { type, path, wide = [], narrow = [], ...only } of types) {
      // the docs are published in English until a language is delivered in full
      const langs = only.english || site === 'docs' ? ['en'] : LANGS
      for (const lang of langs)
        test(`${site}, ${type}, ${lang}: no axe violations`, async ({ page }) => {
          const found: Finding[] = []
          for (const width of WIDTHS)
            for (const scheme of ['light', 'dark'] as const) {
              // a translation changes the words, not the colours: each width once, each scheme once
              if (lang !== 'en' && (width === 1280) !== (scheme === 'light')) continue
              const where = `${site} ${type} ${lang} ${width} ${scheme}`
              await visit(page, address(path, lang), width, scheme)
              found.push(...(await scan(page, where)))
              for (const [name, open] of width === 1280 ? wide : narrow) {
                await visit(page, address(path, lang), width, scheme)
                await open(page)
                found.push(...(await scan(page, `${where}, ${name}`)))
              }
            }
          expect(summary(found)).toEqual([])
        })

      test(`${site}, ${type}: Tab reaches the end, and every stop shows`, async ({ page }) => {
        const wrong: string[] = []
        for (const width of WIDTHS) {
          await visit(page, path, width, 'light')
          const stops: Stop[] = []
          let ended = false
          for (let i = 0; i < 1500; i++) {
            await page.keyboard.press('Tab')
            const stop = await focusStop(page)
            ended = stop.at === 'body'
            if (ended) break
            // the stops inside a preview are the document's
            if (!stop.at.startsWith('iframe')) stops.push(stop)
          }
          report('-tab', { where: `${site} ${type} ${width}`, stops })
          for (const stop of stops) {
            const faults = [
              !stop.name && 'no name',
              !stop.shows && 'focus does not show',
              !stop.seen && 'cannot be seen',
              !stop.inline && Math.min(stop.width, stop.height) < 24 && 'under 24 px',
            ].filter(Boolean)
            if (faults.length)
              wrong.push(
                `${width} ${stop.at} "${stop.name}" ${stop.width} × ${stop.height}: ${faults.join(', ')}`,
              )
          }
          if (!ended) wrong.push(`${width}: Tab never reaches the end`)
          if (!stops[0]?.at.includes('skip')) wrong.push(`${width}: no skip link first`)
        }
        expect(wrong).toEqual([])
      })

      test(`${site}, ${type}: nothing is cut or scrolls sideways at 320 px`, async ({ page }) => {
        const wrong: string[] = []
        for (const lang of langs) {
          await visit(page, address(path, lang), 320, 'light')
          const wide = await page.evaluate(() => {
            const { scrollWidth, clientWidth } = document.documentElement
            return scrollWidth > clientWidth ? scrollWidth : 0
          })
          if (wide) wrong.push(`${lang}: ${wide} px wide`)
        }
        expect(wrong).toEqual([])
      })
    }
  })
