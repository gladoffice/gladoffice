// SPDX-License-Identifier: Apache-2.0
// What was measured in a fallback face is measured again once the font arrives, in Safari
// too, which fires no `loadingdone` (docs/spec/fonts.md, Late fonts). Each test holds one font
// file until the fallback has been measured. The Sheets grid's is in sheets-fonts.spec.ts.
import {
  expect,
  test,
  type Download,
  type FrameLocator,
  type Locator,
  type Page,
} from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { readPrintedText } from '../../tools/docs-fidelity/printed-text.mjs'
import { dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

// a request the service worker makes would pass the route by
test.use({ serviceWorkers: 'block' })

test.beforeEach(({ page }) => fallbackFileApis(page))

/**
 * Holds the font files whose address `pattern` matches until the returned call; with
 * `facesOnly`, those a script fetches pass.
 */
async function hold(page: Page, pattern: RegExp, facesOnly = false): Promise<() => void> {
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(pattern, async (route) => {
    if (!facesOnly || route.request().resourceType() === 'font') await held
    await route.continue()
  })
  return release
}

const routeWide = (page: Page) =>
  page.route('**/wide-fallback.ttf', (route) =>
    route.fulfill({ path: resolve(repoRoot, 'packages/ui/src/fonts/Carlito-Regular.ttf') }),
  )

/**
 * Runs in the page: the UI font variable as `font`, then a fallback three times as wide, on
 * any system: what is measured in the one never fits the other.
 */
const wideFallback = async ([variable, font]: readonly [string, string]) => {
  if (document.readyState === 'loading')
    await new Promise((parsed) => document.addEventListener('DOMContentLoaded', parsed))
  const style = document.createElement('style')
  style.textContent =
    "@font-face { font-family: 'Wide'; src: url('/wide-fallback.ttf'); size-adjust: 300%; }"
  document.head.append(style)
  document.documentElement.style.setProperty(variable, `'${font}', 'Wide'`)
  // WebKit finds no face while a style sheet of the page is on its way, and asks for none later
  while (!(await document.fonts.load("16px 'Wide'", 'aж')).length)
    await new Promise((painted) => requestAnimationFrame(painted))
}

/** Whether the page or frame `root` is in has loaded a face of `family` that covers `char`. */
const hasFace = (root: Locator, family: string, char: string) =>
  root.evaluate(
    (_, [name, code]) =>
      [...document.fonts].some(
        (face) =>
          face.family.replace(/["']/g, '') === name &&
          face.status === 'loaded' &&
          face.unicodeRange.split(',').some((range) => {
            const [from, to = from] = range.trim().slice(2).split('-')
            return parseInt(from!, 16) <= code && code <= parseInt(to!, 16)
          }),
      ),
    [family, char.codePointAt(0)!] as const,
  )

test("Home's format bubbles fit the UI font that arrives late", async ({ page }) => {
  const release = await hold(page, /JetBrainsMono-latin/)
  await routeWide(page)
  await page.addInitScript(wideFallback, ['--font-mono', 'JetBrains Mono'] as const)
  // the page's load event can wait for the held font
  await page.goto('/', { waitUntil: 'commit' })
  const lists = page.locator('.card-format-list')
  await expect.poll(() => hasFace(lists.first(), 'Wide', 'a')).toBe(true)
  /** each bubble's line: the width given to it, and where its first line of extensions ends */
  const lines = () =>
    lists.evaluateAll((all) =>
      all.map((list) => {
        const items = [...list.children].map((item) => item.getBoundingClientRect())
        const first = items.filter((item) => Math.abs(item.top - items[0]!.top) < 1)
        const end = Math.max(...first.map((item) => item.right)) - list.getBoundingClientRect().left
        return [parseFloat(getComputedStyle(list.parentElement!).inlineSize), end] as const
      }),
    )
  const misfit = async () => {
    const all = await lines()
    return all.length ? Math.max(...all.map(([width, end]) => Math.abs(width - end))) : Infinity
  }
  await expect.poll(misfit).toBeLessThan(0.5)
  const before = await lines()
  release()
  await expect.poll(() => hasFace(lists.first(), 'JetBrains Mono', 'a')).toBe(true)
  await expect.poll(misfit).toBeLessThan(0.5)
  expect(await lines()).not.toEqual(before)
})

// `most`: Inter leaves no more groups folded at this window's width, the wide fallback does
for (const { kind, foldedGroups, most } of [
  { kind: 'sheets', foldedGroups: 'main.app-shell .ribbon-group.folded', most: 4 },
  { kind: 'docs', foldedGroups: '.docs-ribbon .docs-ribbon-group-folded', most: 1 },
] as const)
  test(`the ${kind} ribbon opens its groups again once the UI font of a new language arrives`, async ({
    page,
  }) => {
    const release = await hold(page, /Inter-cyrillic/)
    await routeWide(page)
    await page.goto(`/#/new/${kind}`)
    const frame: FrameLocator = await editor(page, kind)
    const html = frame.locator('html')
    const folded = frame.locator(foldedGroups)
    // not an init script: Firefox runs none in the editor's frame
    const inside = await (await html.elementHandle())!.ownerFrame()
    await inside!.evaluate(wideFallback, ['--font-ui', 'Inter'] as const)
    await page.locator('#language-button').click()
    await page.locator('.language-menu [role="menuitemradio"][lang="ru-RU"]').click()
    await expect(html).toHaveAttribute('lang', 'ru-RU')
    await expect.poll(() => folded.count()).toBeGreaterThan(most)
    release()
    await expect.poll(() => hasFace(html, 'Inter', 'ж')).toBe(true)
    await expect.poll(() => folded.count()).toBeLessThanOrEqual(most)
  })

test('a font picked in Docs breaks the pages by its own lines once its file arrives', async ({
  page,
}) => {
  const release = await hold(page, /pacifico\/.*\.woff2/)
  const words =
    'Paragraph of a text that wraps over a few lines so that the width of its letters decides where every line ends, and with it how many pages the whole document takes to be shown in full here, whatever else there is to say about it at length.'.split(
      ' ',
    )
  const text = (i: number) => [i, ...words.slice(i % 11), ...words.slice(0, i % 17)].join(' ')
  const bytes = await buildDocx({
    bodyXml: Array.from(
      { length: 40 },
      (_, i) => `<w:p><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:t>${text(i)}</w:t></w:r></w:p>`,
    ).join(''),
  })
  await page.goto('/')
  await dropFile(page, 'picked.docx', Buffer.from(bytes), DOCX)
  const frame = await editor(page, 'docs')
  const root = frame.locator('.editor-scroll .tiptap')
  const gaps = root.locator('.page-gap')
  const tops = () => gaps.evaluateAll((all) => all.map((gap) => (gap as HTMLElement).offsetTop))
  await expect(gaps).not.toHaveCount(0)
  await root.locator('p').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  const font = frame.locator('input.rb-font-family')
  await font.fill('Pacifico')
  const asked = page.waitForRequest(/pacifico\/.*\.woff2/)
  await font.press('Enter')
  await asked
  // the pages are broken in the fallback face, and stay so from one look to the next
  let last = ''
  const settled = async () => {
    const [before, now] = [last, String(await tops())]
    last = now
    return now === before
  }
  await expect.poll(settled, { intervals: [1000] }).toBe(true)
  release()
  await expect.poll(() => hasFace(root, 'Pacifico', 'a')).toBe(true)
  // the fallback face takes a page more in WebKit on Linux
  await expect(gaps).toHaveCount(4)
})

test('text at a centre tab stands at its stop once its font arrives in Docs', async ({ page }) => {
  const release = await hold(page, /pacifico\/.*\.woff2/)
  const rPr = '<w:rPr><w:rFonts w:ascii="Pacifico" w:hAnsi="Pacifico"/><w:sz w:val="48"/></w:rPr>'
  const run = (inner: string) => `<w:r>${rPr}${inner}</w:r>`
  const bytes = await buildDocx({
    bodyXml: `<w:p><w:pPr><w:tabs><w:tab w:val="center" w:pos="4500"/></w:tabs></w:pPr>${run('<w:t>Left</w:t>')}${run('<w:tab/>')}${run('<w:t>A middle word</w:t>')}</w:p>`,
  })
  await page.goto('/')
  await dropFile(page, 'late.docx', Buffer.from(bytes), DOCX)
  const frame = await editor(page, 'docs')
  const paragraph = frame.locator('.editor-scroll .tiptap p', { hasText: 'A middle word' })
  /** the word's width, and how far its middle is from the stop, 300 px into the paragraph */
  const word = () =>
    paragraph.evaluate((p) => {
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const at = walk.currentNode.textContent!.indexOf('A middle word')
        if (at < 0) continue
        const range = document.createRange()
        range.setStart(walk.currentNode, at)
        range.setEnd(walk.currentNode, at + 'A middle word'.length)
        const box = range.getBoundingClientRect()
        const left = p.getBoundingClientRect().left
        return { width: box.width, off: Math.abs(box.left + box.width / 2 - left - 300) }
      }
      throw new Error('no word at the tab')
    })
  await expect.poll(async () => (await word()).off).toBeLessThan(1)
  const { width } = await word()
  release()
  await expect.poll(() => hasFace(paragraph, 'Pacifico', 'A')).toBe(true)
  await expect.poll(async () => Math.abs((await word()).width - width)).toBeGreaterThan(5)
  await expect.poll(async () => (await word()).off).toBeLessThan(1)
})

/** The text pieces of a PDF's pages, with their widths in points. */
async function pdfText(download: Download): Promise<{ str: string; width: number }[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(await readFile(await download.path()))
  const task = getDocument({ data, verbosity: 0 })
  try {
    const pdf = await task.promise
    const all = []
    for (let n = 1; n <= pdf.numPages; n++)
      all.push(...(await (await pdf.getPage(n)).getTextContent()).items)
    return all.flatMap((item) => ('str' in item ? [item] : []))
  } finally {
    await task.destroy()
  }
}

const pdfTextWidth = async (download: Download) =>
  (await pdfText(download)).reduce((sum, { width }) => sum + width, 0)

const verticalCount =
  'Docs canvas and print count the same vertical pages after a late font moves the breaks'
for (const way of ['Print', 'Print of vertical text', 'Export PDF', verticalCount]) {
  const countPages = way === verticalCount
  const prints = way !== 'Export PDF'
  const name = countPages
    ? verticalCount
    : `Docs ${way} right after opening shows every word once, though a font is on its way`
  test(name, async ({ page }) => {
    const release = await hold(page, /pacifico\/.*\.woff2/, true)
    const rPr = '<w:rPr><w:rFonts w:ascii="Pacifico" w:hAnsi="Pacifico"/><w:sz w:val="28"/></w:rPr>'
    // lines of another length and height than the fallback's, so that every page end moves
    const words = Array.from({ length: 2400 }, (_, i) => `WMOW${i}x`)
    const size = countPages ? 40 : 300
    const paras = Array.from({ length: words.length / size }, (_, i) =>
      words.slice(i * size, (i + 1) * size).join(' '),
    )
    const spacing = countPages ? '<w:pPr><w:spacing w:before="480" w:after="160"/></w:pPr>' : ''
    const bytes = await buildDocx({
      bodyXml: paras
        .map((text) => `<w:p>${spacing}<w:r>${rPr}<w:t>${text}</w:t></w:r></w:p>`)
        .join(''),
      ...((countPages || way === 'Print of vertical text') && {
        sectPrXml:
          '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" ' +
          'w:bottom="1440" w:left="1440"/><w:textDirection w:val="tbRl"/></w:sectPr>',
      }),
    })
    await page.goto('/')
    const asked = page.waitForRequest(
      (request) => /pacifico\/.*\.woff2/.test(request.url()) && request.resourceType() === 'font',
    )
    await dropFile(page, 'late.docx', Buffer.from(bytes), DOCX)
    const frame = await editor(page, 'docs')
    const root = frame.locator('.editor-scroll .tiptap')
    await expect(root).toContainText('WMOW2399x')
    await asked
    let canvasPages = 0
    if (countPages) {
      const gaps = root.locator('.page-gap:not(.page-gap-carry)')
      await expect(gaps.first()).toBeAttached()
      const breaks = () =>
        gaps.evaluateAll((all) => all.map((gap) => gap.getBoundingClientRect().top))
      const fallback = await breaks()
      release()
      await expect.poll(() => hasFace(root, 'Pacifico', 'a')).toBe(true)
      await expect.poll(breaks).not.toEqual(fallback)
      let last: number[] = []
      await expect
        .poll(async () => {
          const before = last
          last = await breaks()
          return last.length > 0 && String(last) === String(before)
        })
        .toBe(true)
      await expect(root.locator(':scope > p')).toHaveText(paras)
      canvasPages = last.length + 1
    }
    const download = prints ? null : page.waitForEvent('download')
    if (prints) await root.press('ControlOrMeta+p')
    else {
      const item = frame.getByRole('menuitem', { name: 'Export PDF', exact: true })
      // a click while the document is still being laid out can open no menu
      await expect(async () => {
        if (!(await item.isVisible())) await frame.locator('.gladoffice-file-menu-trigger').click()
        await expect(item).toBeVisible({ timeout: 2000 })
      }).toPass()
      await item.click()
    }
    await frame.locator('.pagination-preview').waitFor({ state: 'attached' })
    if (!countPages) release()
    if (download) {
      const text = (await pdfText(await download)).map(({ str }) => str).join(' ')
      expect(text.match(/WMOW\d+x/g)).toEqual(words)
      return
    }
    await expect.poll(() => hasFace(root, 'Pacifico', 'a')).toBe(true)
    await frame.locator('.pv-page').first().waitFor({ state: 'attached' })
    const { pages, missing, cut, doubled } = await frame.locator('body').evaluate(readPrintedText)
    if (countPages) expect(pages).toBe(canvasPages)
    expect({ missing, cut, doubled }).toEqual({ missing: [], cut: [], doubled: [] })
  })
}

test("a Docs PDF made while a font is on its way draws its text at that font's widths", async ({
  page,
}) => {
  // the export fetches the file it embeds itself: only the page's own face is late
  const release = await hold(page, /pacifico\/.*\.woff2/, true)
  const rPr = '<w:rPr><w:rFonts w:ascii="Pacifico" w:hAnsi="Pacifico"/><w:sz w:val="48"/></w:rPr>'
  const bytes = await buildDocx({
    bodyXml: `<w:p><w:r>${rPr}<w:t>Wide words in a late font</w:t></w:r></w:p>`,
  })
  await page.goto('/')
  const asked = page.waitForRequest(
    (request) => /pacifico\/.*\.woff2/.test(request.url()) && request.resourceType() === 'font',
  )
  await dropFile(page, 'late.docx', Buffer.from(bytes), DOCX)
  const frame = await editor(page, 'docs')
  const root = frame.locator('.editor-scroll .tiptap')
  await expect(root).toContainText('late font')
  await asked
  const exportPdf = async () => {
    const download = page.waitForEvent('download')
    await frame.locator('.gladoffice-file-menu-trigger').press('Enter')
    await frame.getByRole('menuitem', { name: 'Export PDF', exact: true }).press('Enter')
    return download
  }
  const first = exportPdf()
  // the export is under way while the font is still held
  await frame.locator('.pagination-preview').waitFor({ state: 'attached' })
  release()
  const late = await pdfTextWidth(await first)
  await expect.poll(() => hasFace(root, 'Pacifico', 'a')).toBe(true)
  await expect(frame.locator('.pagination-preview')).toHaveCount(0)
  expect(late).toBeCloseTo(await pdfTextWidth(await exportPdf()), 1)
})
