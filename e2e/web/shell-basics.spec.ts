// SPDX-License-Identifier: Apache-2.0
// Shell behaviours the parity audit found without a test (docs/spec/parity/shell-design.md).
import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { closeActive, dropFile, editor, fallbackFileApis, savedSession } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function pickFiles(page: Page, paths: string[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
  await (await chooser).setFiles(paths)
}

const home = (page: Page) => page.getByRole('button', { name: 'GladOffice home' }).click()

// The owner removed the drop box; home-layout.spec.ts covers the heading picker
// and whole-page file drops with actual text files.
test('recent files: a count, search by name and a no-match state', async ({ page }, testInfo) => {
  const alpha = testInfo.outputPath('alpha notes.txt')
  const beta = testInfo.outputPath('beta.md')
  await writeFile(alpha, 'alpha')
  await writeFile(beta, '# beta')
  await pickFiles(page, [alpha, beta])
  await expect(page.locator('.tab')).toHaveCount(2)
  await home(page)
  await expect(page.locator('#recent-count')).toHaveText('2')
  const search = page.locator('#recent-search')
  await search.fill('ALPHA')
  await expect(page.locator('.recent-file-name')).toHaveText(['alpha notes.txt'])
  await search.fill('zzz')
  await expect(page.locator('.recent-file-name')).toHaveCount(0)
  await expect(page.getByText('Try another name.')).toBeVisible()
})

test('opening a file that is already open switches to its tab', async ({ page }, testInfo) => {
  const path = testInfo.outputPath('once.txt')
  await writeFile(path, 'only one tab')
  await pickFiles(page, [path])
  await editor(page, 'code')
  await home(page)
  await page.locator('#recent-list').getByRole('button').filter({ hasText: 'once.txt' }).click()
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('once.txt')
})

test('picking a file that is already open switches to its tab', async ({ page }, testInfo) => {
  // Without file handles the browser cannot tell two picks are one file; the
  // same name, time and size as the file a tab opened is that file.
  const path = testInfo.outputPath('twice.txt')
  await writeFile(path, 'picked twice')
  await pickFiles(page, [path])
  await editor(page, 'code')
  await home(page)
  await pickFiles(page, [path])
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('twice.txt')
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('unsaved work marks the window title, guards leaving, and a save says where it went', async ({
  page,
}) => {
  await page.locator('.create-card.code').click()
  const code = await editor(page, 'code')
  await code.locator('.cm-content').click()
  await page.keyboard.type('draft')
  await expect(page).toHaveTitle(/^• .+ · GladOffice Code$/)
  const guarded = () =>
    page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    })
  expect(await guarded()).toBe(true)
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  await download
  await expect(page.locator('#notices')).toContainText('Download started for')
  await expect(page).toHaveTitle(/^[^•].* · GladOffice Code$/)
  expect(await guarded()).toBe(false)
})

test('an editor can ask the shell for a new document', async ({ page }) => {
  await page.locator('.create-card.docs').click()
  const docs = await editor(page, 'docs')
  await docs
    .locator('body')
    .evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('gladoffice-new-request', { detail: { kind: 'sheets' } }),
      ),
    )
  await editor(page, 'sheets')
  await expect(page.locator('.tab')).toHaveCount(2)
})

test.describe('without a service worker', () => {
  // page.route cannot see requests a service worker answers from its cache.
  test.use({ serviceWorkers: 'block' })

  test('an editor that does not start offers Try again', async ({ page }) => {
    await page.clock.install()
    await page.route('**/editor.html*', (route) => route.abort())
    await page.locator('.create-card.docs').click()
    await page.clock.fastForward(16_000)
    const retry = page.getByRole('button', { name: 'Try again', exact: true })
    await expect(retry).toBeVisible()
    await page.unroute('**/editor.html*')
    await retry.click()
    await page.clock.resume()
    await editor(page, 'docs')
    await closeActive(page)
  })
})

test('the header shows when the browser is offline', async ({ page, context }) => {
  const status = page.getByLabel('Connection status')
  await expect(status).not.toHaveText('Offline')
  await context.setOffline(true)
  await expect(status).toHaveText('Offline')
  await context.setOffline(false)
  await expect(status).not.toHaveText('Offline')
})

test('Clear history asks first, then empties the recent files', async ({ page }, testInfo) => {
  const notes = testInfo.outputPath('notes.txt')
  await writeFile(notes, 'notes')
  await pickFiles(page, [notes])
  await expect(page.locator('.tab')).toHaveCount(1)
  await closeActive(page)
  await expect(page.locator('#recent-count')).toHaveText('1')
  const clear = page.getByRole('button', { name: 'Clear history', exact: true })
  // declining keeps the list
  await clear.click()
  const dialog = page.getByRole('dialog', { name: 'Clear recent files?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.locator('#recent-count')).toHaveText('1')
  await clear.click()
  await dialog.getByRole('button', { name: 'Clear history', exact: true }).click()
  await expect(page.locator('.recent-files li')).toHaveCount(0)
  await expect(clear).toHaveCount(0)
})

const tabTitles = (page: Page) => page.locator('.tab .tab-title').allTextContents()

test('dragging a tab reorders the strip and keeps every editor mounted', async ({
  page,
}, testInfo) => {
  test.slow()
  const paths = ['one.txt', 'two.txt'].map((name) => testInfo.outputPath(name))
  for (const path of paths) await writeFile(path, path)
  await pickFiles(page, paths)
  // the files open after setFiles returns: on a slow runner the Docs tab came first, and the
  // files, opening after it, came to the front over it
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page.locator('.tab[aria-busy="true"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await expect(page.locator('.tab')).toHaveCount(3)
  // mark the Docs frame: a reload would lose the mark
  const frame = page.locator('iframe[data-editor-kind="docs"]')
  await frame.evaluate((element: HTMLIFrameElement) => {
    ;(element.contentWindow as Window & { mark?: number }).mark = 42
  })
  expect(await tabTitles(page)).toEqual(['one.txt', 'two.txt', 'Untitled document'])
  const first = await page.locator('.tab').first().boundingBox()
  const last = await page.locator('.tab').last().boundingBox()
  await page.mouse.move(first!.x + 20, first!.y + first!.height / 2)
  await page.mouse.down()
  await page.mouse.move(first!.x + 40, first!.y + first!.height / 2, { steps: 4 })
  await page.mouse.move(last!.x + last!.width - 10, last!.y + last!.height / 2, { steps: 12 })
  await page.mouse.up()
  expect(await tabTitles(page)).toEqual(['two.txt', 'Untitled document', 'one.txt'])
  // the drag was not a click: the Docs tab is still in front
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
    'Untitled document',
  )
  expect(
    await frame.evaluate(
      (element: HTMLIFrameElement) => (element.contentWindow as Window & { mark?: number }).mark,
    ),
  ).toBe(42)
})

test('Ctrl+Shift+Arrow moves the focused tab and the order survives a reload', async ({
  page,
}, testInfo) => {
  const paths = ['first.txt', 'second.txt', 'third.txt'].map((name) => testInfo.outputPath(name))
  for (const path of paths) await writeFile(path, path)
  await pickFiles(page, paths)
  await expect(page.locator('.tab')).toHaveCount(3)
  // Finish opening all files before moving keyboard focus away from their editors.
  await expect(page.locator('.tab[aria-busy="true"]')).toHaveCount(0)
  await page.locator('.tab').first().focus()
  await page.keyboard.press('Control+Shift+ArrowRight')
  expect(await tabTitles(page)).toEqual(['second.txt', 'first.txt', 'third.txt'])
  await expect(page.locator('.tab', { hasText: 'first.txt' })).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: 'first.txt: tab 2 of 3' })).toHaveCount(1)
  await page.keyboard.press('Control+Shift+End')
  expect(await tabTitles(page)).toEqual(['second.txt', 'third.txt', 'first.txt'])
  // the session is written a moment after the move
  await expect
    .poll(async () => (await savedSession(page)).tabs.map((tab) => tab.title))
    .toEqual(['second.txt', 'third.txt', 'first.txt'])
  await page.reload()
  await expect(page.locator('.tab')).toHaveCount(3)
  expect(await tabTitles(page)).toEqual(['second.txt', 'third.txt', 'first.txt'])
})

test('the Install dialog shows the version', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'GladOffice home' })).toHaveAttribute(
    'title',
    /^GladOffice \d+\.\d+\.\d+/,
  )
  await page.locator('#download-button').click()
  const install = page.getByRole('dialog', { name: 'Download & storage' })
  await expect(install).toBeVisible()
  // the version follows the name in the title; the accessible name stays the name
  await expect(install.locator('#install-title')).toHaveText('Download & storage')
  await expect(install.locator('#install-version')).toHaveText(/^Version \d+\.\d+\.\d+/)
})

test('the template strip arrives without moving the recent files', async ({ page }) => {
  // from the first paint: where the recent files' heading stands, frame by frame
  await page.addInitScript(() => {
    const tops: number[] = ((window as unknown as { recentTops: number[] }).recentTops = [])
    const sections: string[] = ((window as unknown as { sections: string[] }).sections = [])
    const watch = () => {
      const heading = document.getElementById('recent-heading')
      if (heading) {
        const top = Math.round(heading.getBoundingClientRect().top)
        // which section moved it: their heights whenever the heading moves
        if (top !== tops.at(-1))
          sections.push(
            `${top}: ${[...document.querySelectorAll('[data-home-section]')]
              .map(
                (s) =>
                  `${s.className.split(' ')[0]} ${Math.round(s.getBoundingClientRect().height)}`,
              )
              .join(', ')}`,
          )
        tops.push(top)
      }
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/')
  await expect(page.locator('.templates-section [data-strip-row]')).toBeVisible()
  await page.waitForTimeout(500)
  const tops = await page.evaluate(() => (window as unknown as { recentTops: number[] }).recentTops)
  const sections = await page.evaluate(() => (window as unknown as { sections: string[] }).sections)
  expect(tops.length).toBeGreaterThan(0)
  // the strip's text has the platform's line heights: a few pixels, never the strip
  expect(Math.max(...tops) - Math.min(...tops), sections.join('\n')).toBeLessThanOrEqual(12)
})

for (const lang of ['en', 'ja', 'pl'])
  test(`the template strip arrives on a phone at the height kept for it, ${lang}`, async ({
    page,
  }) => {
    // the section's height, frame by frame: See all takes one line in English, two in the others
    await page.addInitScript((lang) => {
      localStorage.setItem('gladoffice.ui.language', lang)
      const heights: number[] = ((window as unknown as { heights: number[] }).heights = [])
      const watch = () => {
        const section = document.querySelector('[data-home-section="templates"]')
        const height = section && Math.round(section.getBoundingClientRect().height)
        if (height && height !== heights.at(-1)) heights.push(height)
        requestAnimationFrame(watch)
      }
      requestAnimationFrame(watch)
    }, lang)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await expect(page.locator('.templates-section [data-strip-row]')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const heights = await page.evaluate(
      () =>
        new Promise<number[]>((done) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => done((window as unknown as { heights: number[] }).heights)),
          ),
        ),
    )
    // a platform's fonts may round a line by a pixel, never by the 20 px of a second line
    expect(Math.max(...heights) - Math.min(...heights), heights.join()).toBeLessThanOrEqual(4)
  })

test('the active tab scrolls into view in a full strip without moving the page', async ({
  page,
}, testInfo) => {
  // docs/spec/shell.md, Tabs › The active tab stays in view
  await page.setViewportSize({ width: 800, height: 700 })
  const paths: string[] = []
  for (let i = 1; i <= 14; i++) {
    const path = testInfo.outputPath(`many tabs ${String(i).padStart(2, '0')}.txt`)
    await writeFile(path, `tab ${i}`)
    paths.push(path)
  }
  await pickFiles(page, paths)
  await expect(page.locator('.tab')).toHaveCount(14)
  const strip = page.locator('.tab-strip')
  expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  const inView = () =>
    page.locator('.tab[aria-selected="true"]').evaluate((tab) => {
      const box = tab.getBoundingClientRect()
      const area = tab.parentElement!.getBoundingClientRect()
      return box.left >= area.left - 1 && box.right <= area.right + 1
    })
  const pageStill = () =>
    page.evaluate(
      () => window.scrollX === 0 && window.scrollY === 0 && document.body.scrollLeft === 0,
    )
  await expect.poll(inView).toBe(true)
  // a vertical mouse wheel over the tabs scrolls them: the strip shows no scrollbar
  await expect(strip).toHaveCSS('scrollbar-width', 'none')
  await strip.evaluate((el) => (el.scrollLeft = 0))
  await strip.hover({ position: { x: 100, y: 20 } })
  // the wheel's listener comes after the first paint
  await expect(async () => {
    await page.mouse.wheel(0, 100)
    expect(await strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  }).toPass()
  expect(await pageStill()).toBe(true)
  // switching to a tab scrolled out of sight brings it back
  await strip.evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await home(page)
  await page
    .locator('#recent-list')
    .getByRole('button')
    .filter({ hasText: 'many tabs 01.txt' })
    .click()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('many tabs 01')
  await expect.poll(inView).toBe(true)
  expect(await pageStill()).toBe(true)
  // so does opening one more
  await strip.evaluate((el) => (el.scrollLeft = 0))
  await dropFile(page, 'many tabs 15.txt', Buffer.from('tab 15'), 'text/plain')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('many tabs 15')
  await expect.poll(inView).toBe(true)
  expect(await pageStill()).toBe(true)
})

test('the "+" menu shows which item has the keyboard focus in forced colours and makes a new document', async ({
  page,
}) => {
  // docs/spec/shell.md, Header › New tab
  await page.emulateMedia({ forcedColors: 'active' })
  const plus = page.locator('#bar-open-button')
  await plus.focus()
  await page.keyboard.press('Enter')
  const menu = page.locator('#new-tab-menu')
  await expect(menu).toBeVisible()
  const items = menu.locator('[role="menuitem"]')
  const ring = () =>
    page.evaluate(() => {
      const style = getComputedStyle(document.activeElement!)
      return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2
    })
  await expect(items.first()).toBeFocused()
  expect(await ring()).toBe(true)
  await page.keyboard.press('ArrowRight')
  await expect(items.nth(1)).toBeFocused()
  expect(await ring()).toBe(true)
  await page.keyboard.press('End')
  await expect(items.last()).toBeFocused()
  expect(await ring()).toBe(true)
  // a press outside closes it
  await page.mouse.click(5, 400)
  await expect(menu).toBeHidden()
  // a kind from the menu opens a new document of that kind in a tab
  await page.emulateMedia({ forcedColors: 'none' })
  await plus.click()
  await menu.locator('[data-kind="sheets"]').click()
  await expect(menu).toBeHidden()
  await expect(page.locator('.tab[aria-selected="true"].sheets')).toBeVisible()
  await editor(page, 'sheets')
  // the focus moving into the editor (Ctrl+F6) closes it
  await plus.click()
  await expect(menu).toBeVisible()
  await expect(items.first()).toBeFocused()
  await page.keyboard.press('Control+F6')
  await expect(menu).toBeHidden()
  // Open file, the last item, opens the file picker
  await plus.click()
  const chooser = page.waitForEvent('filechooser')
  await items.last().click()
  await (
    await chooser
  ).setFiles({
    name: 'picked.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('picked'),
  })
  await expect(menu).toBeHidden()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('picked')
})

test("a tab's name field in the dark theme keeps the active tab's colour and the bar its shade", async ({
  page,
}) => {
  // docs/spec/shell.md, Header › Tabs › Look; no transition, so each colour is the final one
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.theme', 'dark'))
  await page.reload()
  await dropFile(page, 'Rename me.txt', Buffer.from('text'), 'text/plain')
  await editor(page, 'code')
  const background = (selector: string) =>
    page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor)
  const tab = await background('.tab[aria-selected="true"]')
  const bar = await background('header.shell-bar')
  await page.locator('.tab[aria-selected="true"] .tab-title').dblclick()
  await expect(page.locator('.tab-rename')).toBeFocused()
  expect(await background('.tab-rename')).toBe(tab)
  await expect.poll(() => background('header.shell-bar')).toBe(bar)
})

for (const theme of ['light', 'dark'] as const) {
  test(`the failure panel's links use the accent colour in ${theme}`, async ({ page }) => {
    // docs/spec/quality.md, Bug reports › The addresses look like the app's links
    await page.evaluate((t) => localStorage.setItem('gladoffice.ui.theme', t), theme)
    await page.reload()
    await dropFile(
      page,
      'broken.docx',
      Buffer.from('not a word file at all'),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    const links = page.locator('.error-report a')
    await expect(links).toHaveCount(2)
    const colours = await links.evaluateAll((all) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--accent)'
      all[0]!.parentElement!.append(probe)
      const accent = getComputedStyle(probe).color
      probe.remove()
      return { accent, links: all.map((a) => getComputedStyle(a).color) }
    })
    expect(colours.accent).not.toBe('rgb(0, 0, 238)')
    expect(colours.links).toEqual([colours.accent, colours.accent])
  })
}
