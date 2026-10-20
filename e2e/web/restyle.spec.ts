// SPDX-License-Identifier: Apache-2.0
// Applying a visual style with stylepick's real engine (docs/spec/editors.md, Applying a
// style): through the AI's restyle_design (the production surface until the picker data
// lands; the provider is mocked, nothing leaves the machine), one undo step, redo, A → B
// → A, Reset to style on a hand-edited element, refit, and exports of the restyled deck.
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type {
  ArtboardDocument,
  CanvasElement,
  TextElement,
} from '../../packages/artboard/src/types'
import { parseGladOfficeFile } from '../../packages/artboard/src/export/gladoffice-file'
// the engine with the full data, as the build's static files carry it
import { resolveStyle, restyle } from '../../packages/stylepick/src/engine/resolve'
import {
  configureProvider,
  mockMessages,
  textReply,
  toolReply,
  type MessageReply,
} from './agent-helpers'
import { fallbackFileApis, useTemplate } from './helpers'

// Provider requests must reach the route mock instead of the service worker.
test.use({ serviceWorkers: 'block' })

const DECK = 'Abuja Three Day Bird Sketch Itinerary'
const DESIGN = 'Aikawa Indigo Wrap'
const A = 'woodcut'
const B = 'swiss'

const dock = (page: Page) => page.locator('#agent-dock')
const canvas = '.artboard-viewport [data-artboard-page]'

/** the editor of the active tab (a template opens in Design or Slides) */
async function artboard(page: Page): Promise<FrameLocator> {
  const iframe = page.locator('.editor-panel:not([hidden]) iframe[data-editor-kind]')
  await expect(iframe).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const frame = page.frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind]')
  await expect(frame.locator(canvas).first()).toBeVisible()
  return frame
}

/** a template by name, from the gallery's search, as a new document */
async function openTemplate(page: Page, name: string): Promise<FrameLocator> {
  await page
    .getByRole('button', { name: /^See all / })
    .first()
    .click()
  const gallery = page.locator('#template-gallery')
  await expect(gallery.getByTestId('template-card').first()).toBeVisible({ timeout: 30_000 })
  await gallery.getByPlaceholder('Search by name, tag or style').fill(name)
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  await useTemplate(gallery.getByTestId('template-card'))
  return artboard(page)
}

let saves = 0
/** the document as Ctrl+S writes it */
async function saved(page: Page, frame: FrameLocator, testInfo: TestInfo) {
  const next = page.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const download = await next
  const path = testInfo.outputPath(`${++saves}-${download.suggestedFilename()}`)
  await download.saveAs(path)
  expect(download.suggestedFilename()).toMatch(/\.glad$/)
  return parseGladOfficeFile(await readFile(path, 'utf8'))
}

/** what a style decides: everything but the save's timestamps */
const content = (doc: ArtboardDocument) => {
  const {
    updatedAt: _u,
    createdAt: _c,
    ...rest
  } = doc as ArtboardDocument & {
    updatedAt?: unknown
    createdAt?: unknown
  }
  return rest
}

const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])
const texts = (doc: ArtboardDocument) =>
  doc.pages.flatMap((p) => flat(p.elements)).filter((el): el is TextElement => el.type === 'text')
const byId = (doc: ArtboardDocument, id: string) =>
  doc.pages.flatMap((p) => flat(p.elements)).find((el) => el.id === id)

/** each AI run restyles once: the reply queue gets the call when the run starts */
let runs = 0
async function restyleByAi(page: Page, replies: MessageReply[], style: string) {
  // each run answers with its own words, so the wait cannot see an earlier run's answer
  const done = `Applied ${style} (run ${++runs}).`
  replies.push(toolReply('restyle_design', { style }), textReply(done))
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill(`Apply the ${style} style.`)
  await composer.press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(done, {
    timeout: 60_000,
  })
}

async function openDock(page: Page) {
  await page.locator('#agent-dock-button').click()
  await expect(dock(page)).toBeVisible()
}

/** every text the restyle refit fits its box on the canvas (no overflow) */
async function noOverflow(frame: FrameLocator, ids: string[]) {
  const over = await frame.locator('body').evaluate((_, wanted) => {
    const out: string[] = []
    let checked = 0
    for (const id of wanted) {
      const box = document.querySelector<HTMLElement>(
        `.artboard-viewport [data-el-id="${CSS.escape(id)}"]`,
      )
      if (!box) continue
      checked++
      // the text's block (its line boxes), against the box the refit sized
      const frame = box.getBoundingClientRect()
      for (const block of box.children) {
        const text = block.getBoundingClientRect()
        if (text.bottom > frame.bottom + 2)
          out.push(`${id}: text ends at ${text.bottom}, the box at ${frame.bottom}`)
      }
    }
    return { out, checked }
  }, ids)
  expect(over.out).toEqual([])
  // the page in view has refit texts
  expect(over.checked).toBeGreaterThan(0)
}

test.beforeEach(async ({ page }) => {
  saves = 0
  runs = 0
  await fallbackFileApis(page)
  await page.goto('/')
})

for (const [kind, name] of [
  ['deck', DECK],
  ['design', DESIGN],
] as const) {
  test(`a style applies to a ${kind} in one undo step and redo re-applies it`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000)
    const replies: MessageReply[] = []
    await mockMessages(page, replies)
    await configureProvider(page)
    const frame = await openTemplate(page, name)
    const original = await saved(page, frame, testInfo)
    expect(original.style).toBeUndefined()
    await openDock(page)
    await restyleByAi(page, replies, A)
    const styled = await saved(page, frame, testInfo)

    // fonts, colours and the record are the engine's
    const expected = restyle(original, resolveStyle(A)).doc
    expect(styled.style).toEqual(expected.style)
    expect(styled.theme).toEqual(expected.theme)
    expect(styled.pages.map((p) => p.background)).toEqual(expected.pages.map((p) => p.background))
    const look = (el: TextElement) => [el.id, el.fontFamily, el.fontWeight, el.color, el.runs]
    expect(texts(styled).map(look)).toEqual(texts(expected).map(look))
    expect(texts(styled).map(look)).not.toEqual(texts(original).map(look))

    // the refit texts fit their boxes on the canvas
    const refit = restyle(original, resolveStyle(A)).refit
    await noOverflow(frame, refit)

    // one undo restores the document exactly; redo applies the style again
    await frame.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click()
    expect(content(await saved(page, frame, testInfo))).toEqual(content(original))
    await frame.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)' }).click()
    expect(content(await saved(page, frame, testInfo))).toEqual(content(styled))
  })
}

test('restyling A then B then A saves what A alone saves', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const replies: MessageReply[] = []
  await mockMessages(page, replies)
  await configureProvider(page)
  const frame = await openTemplate(page, DECK)
  await openDock(page)
  await restyleByAi(page, replies, A)
  const once = await saved(page, frame, testInfo)
  await restyleByAi(page, replies, B)
  const other = await saved(page, frame, testInfo)
  expect(other.style?.id).toBe(B)
  expect(texts(other).map((t) => t.fontFamily)).not.toEqual(texts(once).map((t) => t.fontFamily))
  await restyleByAi(page, replies, A)
  expect(content(await saved(page, frame, testInfo))).toEqual(content(once))
})

test('reset to style returns a hand-edited element to the style', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  const replies: MessageReply[] = []
  await mockMessages(page, replies)
  await configureProvider(page)
  const frame = await openTemplate(page, DESIGN)
  const original = await saved(page, frame, testInfo)
  const titleId = texts(original).find((t) => t.role === 'title')!.id
  // an unstyled document: without the Style panel no Reset to style (nothing could enable
  // it), with the panel (a build with the stand-in picker) a greyed one
  const title = frame.locator(`.artboard-viewport [data-el-id="${titleId}"]`)
  await title.click({ button: 'right' })
  await expect(frame.getByText('Copy style', { exact: true })).toBeVisible()
  const reset = frame.getByRole('menuitem', { name: 'Reset to style' })
  if (process.env.GLADOFFICE_TEST_STYLEPICK_STUB) await expect(reset).toBeDisabled()
  else await expect(reset).toHaveCount(0)
  await frame.locator('.artboard-root').press('Escape')

  await openDock(page)
  await restyleByAi(page, replies, A)
  const styled = await saved(page, frame, testInfo)
  // by hand: a bold title (the style sets its weight)
  await title.click()
  await frame.getByRole('button', { name: 'Bold', exact: true }).first().click()
  const edited = await saved(page, frame, testInfo)
  const before = byId(styled, titleId) as TextElement
  const after = byId(edited, titleId) as TextElement
  expect(after.fontWeight).not.toBe(before.fontWeight)
  expect(after.custom).toContain('fontWeight')
  // Reset to style: the style's weight again, and nothing else changes
  // the shell's notices (service workers are blocked here) may cover the menu's foot; one
  // may close by itself meanwhile
  for (const close of await page.locator('#notices').getByRole('button').all())
    await close.click({ timeout: 2000 }).catch(() => {})
  await title.click({ button: 'right' })
  await reset.click()
  const restored = await saved(page, frame, testInfo)
  expect(byId(restored, titleId)).toEqual(before)
  expect(content(restored)).toEqual(content(styled))
})

test('a restyled deck exports to PPTX and PDF', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const replies: MessageReply[] = []
  await mockMessages(page, replies)
  await configureProvider(page)
  const frame = await openTemplate(page, DECK)
  await openDock(page)
  await restyleByAi(page, replies, A)
  for (const format of ['PowerPoint', 'PDF']) {
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export design/ }).click()
    const dialog = frame.getByRole('dialog', { name: 'Export' })
    await dialog.getByTitle(`Export as ${format}`).click()
    const next = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Export', exact: true }).click()
    const download = await next
    expect(await download.failure()).toBeNull()
    const path = testInfo.outputPath(download.suggestedFilename())
    await download.saveAs(path)
    const bytes = await readFile(path)
    if (format === 'PDF') {
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
      continue
    }
    const { unzipSync, strFromU8 } = await import('fflate')
    const files = unzipSync(new Uint8Array(bytes))
    expect(Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(6)
    // the deck's theme is the style's: its heading font
    const theme = strFromU8(files['ppt/theme/theme1.xml']!)
    expect(theme).toContain(resolveStyle(A).values.fonts.heading.family)
    await expect(frame.getByText(/could not be exported/)).toHaveCount(0)
  }
})
