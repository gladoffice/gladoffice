// SPDX-License-Identifier: Apache-2.0
// Opening an editor or viewer shows no focus ring; keyboard focus does (docs/spec/shell.md,
// Focus). The shell hands the open editor the focus so its keys work at once; a new frame took
// that script focus as keyboard focus, and the PDF page stage showed the browser's ring.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import {
  homeCardRegistry,
  homePageCards,
  type HomeCardEntry,
} from '../../apps/web/src/shell-registry'
import {
  dropFile,
  editor,
  fallbackFileApis,
  feature3d,
  featureSvg,
  featureVideo,
  repoRoot,
  type Kind,
  newFromHome,
} from './helpers'
import { tabKey } from './helpers/keyboard'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/**
 * The focused element, followed into editor frames: whether it shows a focus ring. A ring is
 * `:focus-visible` with an outline or a box shadow; a text area's caret is its focus mark, so
 * an editable element's box shadow (the Docs page's) is not taken for one.
 */
function focusRing(page: Page): Promise<{ ring: boolean; at: string }> {
  return page.evaluate(() => {
    let doc: Document = document
    let element = doc.activeElement
    while (element instanceof HTMLIFrameElement && element.contentDocument) {
      doc = element.contentDocument
      element = doc.activeElement
    }
    if (!element || element === doc.body) return { ring: false, at: 'body' }
    const style = getComputedStyle(element)
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
    const shadow = style.boxShadow !== 'none' && !(element as HTMLElement).isContentEditable
    return {
      ring: element.matches(':focus-visible') && (outline || shadow),
      at: `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]}`,
    }
  })
}

/** no ring at any of several looks over the first second and a half after opening */
async function expectNoRingOnOpen(page: Page) {
  for (let look = 0; look < 5; look++) {
    expect(await focusRing(page), `look ${look}`).toMatchObject({ ring: false })
    await page.waitForTimeout(300)
  }
}

/**
 * Whether the focused element, followed into editor frames, is keyboard focus that shows:
 * `:focus-visible`, and it looks different once blurred (an outline, a shadow, a fill or a
 * border; transitions finished), or a text surface with its caret. It leaves the element
 * blurred.
 */
function keyboardFocusShows(page: Page): Promise<{ shows: boolean; at: string }> {
  return page.evaluate(() => {
    let doc: Document = document
    let element = doc.activeElement
    while (element instanceof HTMLIFrameElement && element.contentDocument) {
      doc = element.contentDocument
      element = doc.activeElement
    }
    if (!(element instanceof doc.defaultView!.HTMLElement) || element === doc.body)
      return { shows: false, at: 'body' }
    const at = `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]}`
    const look = (target: HTMLElement) => {
      for (const animation of target.getAnimations({ subtree: true })) animation.finish()
      const style = getComputedStyle(target)
      return [
        style.outlineStyle === 'none' ? 'none' : `${style.outlineWidth} ${style.outlineColor}`,
        style.boxShadow,
        style.backgroundColor,
        style.borderColor,
      ].join('|')
    }
    // a text surface keeps the keys, Tab included (Sheets' cell editor takes the focus back in
    // WebKit): its caret is its focus mark
    if (element.isContentEditable) return { shows: true, at }
    if (!element.matches(':focus-visible')) return { shows: false, at }
    const focused = look(element)
    element.blur()
    return { shows: look(element) !== focused, at }
  })
}

/**
 * Keyboard focus in the open editor shows: from the editor's own root (its frame's page, or
 * the page editor's element), Tab reaches its first control, which shows its focus.
 */
async function expectFocusShownAfterTab(page: Page, kind: Kind | undefined) {
  await page.evaluate((kind) => {
    const panel = document.querySelector('.editor-panel:not([hidden])')
    const host = kind && panel?.querySelector<HTMLElement>(`[data-editor-kind="${kind}"]`)
    if (host instanceof HTMLIFrameElement) {
      ;(host.contentDocument!.activeElement as HTMLElement | null)?.blur()
    } else if (host) {
      host.tabIndex = -1
      host.focus()
    } else (document.activeElement as HTMLElement | null)?.blur()
  }, kind)
  await page.keyboard.press(tabKey(page))
  expect(await keyboardFocusShows(page)).toMatchObject({ shows: true })
}

const on = { svg: featureSvg, video: featureVideo, '3d': feature3d }
const cards = (homeCardRegistry as readonly HomeCardEntry[]).filter(
  (card) => !card.feature || on[card.feature],
)
for (const card of cards) {
  test(`${card.id} opens without a focus ring and Tab shows one`, async ({ page }) => {
    await newFromHome(page, card)
    await editor(page, card.kind)
    await expectNoRingOnOpen(page)
    await expectFocusShownAfterTab(page, card.kind)
  })
}

for (const { id, route, ...card } of homePageCards) {
  test(`${id} opens without a focus ring and Tab shows one`, async ({ page }) => {
    // two websites: the card then opens the page itself and not the one website
    if ('needs' in card)
      await page.addInitScript(() =>
        localStorage.setItem(
          'gladoffice.content.sites',
          JSON.stringify(['ada/bakery', 'ada/shop'].map((repository) => ({ repository, at: 1 }))),
        ),
      )
    await page.goto('./')
    await page.locator(`.create-card.${id}`).click()
    await expect(page).toHaveURL(new RegExp(`${route}$`))
    await expectNoRingOnOpen(page)
    await expectFocusShownAfterTab(page, undefined)
  })
}

const fixtures = resolve(repoRoot, 'e2e/fixtures/conversion-matrix')
const hexBytes = Buffer.alloc(512, 0x07)
const viewerFiles: {
  kind: Kind
  file: string | { name: string; mimeType: string; buffer: Buffer }
}[] = [
  { kind: 'pdf', file: `${fixtures}/matrix.pdf` },
  { kind: 'code', file: `${fixtures}/matrix.md` },
  { kind: 'ebook', file: `${fixtures}/matrix.epub` },
  { kind: 'archive', file: `${fixtures}/matrix.tar` },
  { kind: 'font', file: `${fixtures}/viewers/matrix.otf` },
  { kind: 'email', file: `${fixtures}/viewers/mail.eml` },
  { kind: 'calendar', file: `${fixtures}/matrix.ics` },
  { kind: 'notebook', file: `${fixtures}/matrix.ipynb` },
  { kind: 'video', file: `${fixtures}/viewers/clip.mp4` },
  { kind: 'model', file: `${fixtures}/viewers/cube.glb` },
  { kind: 'paged', file: resolve(repoRoot, 'packages/djvu/tests/fixtures/bundle.djvu') },
  { kind: 'cad', file: `${fixtures}/matrix.dxf` },
  { kind: 'hex', file: { name: 'mystery.xyz', mimeType: '', buffer: hexBytes } },
]

for (const { kind, file } of viewerFiles) {
  test(`${kind} opens a file without a focus ring and Tab shows one`, async ({ page }) => {
    await page.goto('./')
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
    await (await chooser).setFiles(file)
    await editor(page, kind)
    await expectNoRingOnOpen(page)
    await expectFocusShownAfterTab(page, kind)
  })
}

// A file dropped on Home: no pointer press, no key before the editor takes the focus, which a
// browser then shows as keyboard focus unless the shell hands it over without a ring. The editors
// and viewers mounted in the page.
const droppedFiles: {
  kind: Kind
  name: string
  path?: string
  bytes?: Buffer
  skip?: boolean
  report?: boolean
}[] = [
  { kind: 'audio', name: 'tone.wav' },
  { kind: 'subtitles', name: 'matrix.srt', path: `${fixtures}/matrix.srt` },
  { kind: 'music', name: 'matrix.mid', path: `${fixtures}/matrix.mid`, report: true },
  { kind: 'svg', name: 'drawing.svg', skip: !featureSvg },
  { kind: 'ebook', name: 'matrix.epub', path: `${fixtures}/matrix.epub` },
  { kind: 'ebook', name: 'comic.cbz' },
  { kind: 'hex', name: 'mystery.xyz', bytes: hexBytes },
  { kind: 'cad', name: 'matrix.dxf', path: `${fixtures}/matrix.dxf` },
  { kind: 'model', name: 'cube.glb', skip: !feature3d },
]

for (const { kind, name, path, bytes, skip, report } of droppedFiles) {
  test(`${name} dropped opens without a focus ring and Tab shows one`, async ({ page }) => {
    test.skip(!!skip, 'behind a feature switch')
    await page.goto('./')
    await expect(
      page.getByRole('button', { name: 'Open or drop a file', exact: false }),
    ).toBeVisible()
    const data = bytes ?? readFileSync(path ?? `${fixtures}/viewers/${name}`)
    await dropFile(page, name, data, '')
    await editor(page, kind)
    await expectNoRingOnOpen(page)
    // a MIDI import's Conversion report is the shell's modal dialog (shell.md, no browser
    // dialogs; music/interchange.md): Enter answers it, then Tab reaches the editor
    if (report) {
      await expect(page.locator('#confirm-dialog')).toBeVisible()
      await page.keyboard.press('Enter')
      await expect(page.locator('#confirm-dialog')).toBeHidden()
    }
    await expectFocusShownAfterTab(page, kind)
  })
}

test('PDF keys work right after opening without a focus ring', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.pdf').click()
  const root = await editor(page, 'pdf')
  await expect(root.locator('[data-testid="page-stage"]')).toBeFocused()
  await expectNoRingOnOpen(page)
  await page.keyboard.press('ControlOrMeta+f')
  await expect(root.locator('[data-testid="find-input"]')).toBeFocused()
})

test('PDF Tab back into the page stage shows its ring', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.pdf').click()
  const root = await editor(page, 'pdf')
  const stage = root.locator('[data-testid="page-stage"]')
  await expect(stage).toBeFocused()
  await expectNoRingOnOpen(page)
  await page.keyboard.press(tabKey(page, true))
  await expect(stage).not.toBeFocused()
  await page.keyboard.press(tabKey(page))
  await expect(stage).toBeFocused()
  expect(await keyboardFocusShows(page)).toEqual({ shows: true, at: 'div.stage' })
})
