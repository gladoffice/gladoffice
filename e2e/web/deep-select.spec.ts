// SPDX-License-Identifier: Apache-2.0
// Selecting inside groups (docs/spec/editors.md, Selecting inside groups) on a real website
// template whose call-to-action text sits eleven groups deep.
import { expect, test, type Frame, type FrameLocator, type Page } from '@playwright/test'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import { editor } from './helpers'
import { caretKey } from './helpers/keyboard'

const TEMPLATE = 'website-mermaid-day-bristol-g33799'
/** the call to action, eleven groups deep (ids are new in every document) */
const LABEL = 'See the tide table'
let TEXT = ''
/** the groups around the text, from the section down */
let PATH: string[] = []
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

async function open(page: Page): Promise<{ frame: FrameLocator; inner: Frame }> {
  await page.goto(`/new?template=${TEMPLATE}`)
  const frame = await editor(page, 'design')
  const handle = await page.locator('iframe[data-editor-kind="design"]').last().elementHandle()
  const inner = (await handle!.contentFrame())!
  await expect(frame.locator('[data-el-id]', { hasText: LABEL }).first()).toBeVisible()
  const ids = await inner.evaluate((label) => {
    const hits = [...document.querySelectorAll<HTMLElement>('.artboard-page-shell [data-el-id]')]
    const text = hits.filter((el) => el.textContent?.trim() === label).at(-1)!
    const out: string[] = []
    for (
      let el: HTMLElement | null = text;
      el;
      el = el.parentElement?.closest('[data-el-id]') ?? null
    )
      out.unshift(el.dataset.elId!)
    return out
  }, LABEL)
  TEXT = ids.at(-1)!
  PATH = ids.slice(0, -1)
  expect(PATH).toHaveLength(11)
  return { frame, inner }
}

const selected = (frame: FrameLocator, id: string) =>
  expect(frame.locator(`.artboard-selection-frame[data-selection-id="${id}"]`)).toHaveCount(1)

const nothingSelected = (frame: FrameLocator) =>
  expect(frame.locator('.artboard-selection-frame')).toHaveCount(0)

test('double-clicks reach a text deep in a website section and edit it in place', async ({
  page,
}) => {
  const { frame } = await open(page)
  const text = frame.locator(`[data-el-id="${TEXT}"]`).first()
  // a click selects the section; a double-click enters it, one level
  await text.dblclick()
  await selected(frame, PATH[1]!)
  await expect(frame.locator(`.artboard-scope-outline[data-scope-id="${PATH[0]}"]`)).toHaveCount(1)
  // a group selected before the double-click: the text under the pointer is edited at once
  await text.dblclick()
  const box = frame.locator(`[data-el-id="${TEXT}"] [contenteditable="true"]`)
  await expect(box).toBeVisible()
  await page.keyboard.press(caretKey('Control+End'))
  await page.keyboard.type(' now')
  await expect(box).toContainText('See the tide table now')

  // esc climbs back level by level
  await page.keyboard.press('Escape')
  await selected(frame, TEXT)
  await expect(box).toHaveCount(0)
  await expect(
    frame.locator(`.artboard-scope-outline[data-scope-id="${PATH.at(-1)}"]`),
  ).toHaveCount(1)
  for (const id of [...PATH].reverse()) {
    await page.keyboard.press('Escape')
    await selected(frame, id)
  }
  await page.keyboard.press('Escape')
  await nothingSelected(frame)
  await expect(frame.locator('.artboard-scope-outline')).toHaveCount(0)
  await expect(frame.locator(`[data-el-id="${TEXT}"]`).first()).toContainText(
    'See the tide table now',
  )

  // Enter goes down to the first child, Shift+Enter back up
  await text.click()
  await selected(frame, PATH[0]!)
  await page.keyboard.press('Enter')
  await selected(frame, PATH[1]!)
  await page.keyboard.press('Shift+Enter')
  await selected(frame, PATH[0]!)
})

test('ctrl-click selects a deep text directly and ctrl-double-click edits it', async ({ page }) => {
  const { frame } = await open(page)
  const text = frame.locator(`[data-el-id="${TEXT}"]`).first()
  await text.click({ modifiers: [MOD] })
  await selected(frame, TEXT)
  await expect(
    frame.locator(`.artboard-scope-outline[data-scope-id="${PATH.at(-1)}"]`),
  ).toHaveCount(1)
  await text.dblclick({ modifiers: [MOD] })
  await expect(frame.locator(`[data-el-id="${TEXT}"] [contenteditable="true"]`)).toBeVisible()
})

test('a double-click answers within 100 ms', { tag: '@perf' }, async ({ page }) => {
  const { frame, inner } = await open(page)
  const text = frame.locator(`[data-el-id="${TEXT}"]`).first()
  // from the dblclick event to the new selection in the page, and the task after it (the
  // work that change set off); not the next frame: headless WebKit paints an idle page
  // rarely, which would add its wait to the editor's time
  await inner.evaluate((second) => {
    const w = window as unknown as { tookMs?: number }
    let start = 0
    window.addEventListener('dblclick', () => (start = performance.now()), { capture: true })
    new MutationObserver((_, obs) => {
      if (!start || !document.querySelector(`[data-selection-id="${second}"]`)) return
      obs.disconnect()
      const channel = new MessageChannel()
      channel.port1.onmessage = () => (w.tookMs = performance.now() - start)
      channel.port2.postMessage(null)
    }).observe(document.body, { subtree: true, childList: true, attributes: true })
  }, PATH[1]!)
  await text.dblclick()
  await selected(frame, PATH[1]!)
  const took = await inner.waitForFunction(() => (window as unknown as { tookMs?: number }).tookMs)
  const ms = (await took.jsonValue()) as number
  expectBudget(expect, 'double-click answered, ms', ms, 100)
})
