// SPDX-License-Identifier: Apache-2.0
// The motion showcase (docs/spec/motion.md, 9.15): its address opens each showcase
// document, made from the registry in the browser, and each presents to the end without
// errors.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, isReportOnlyNotice } from './helpers'

const showcases = ['Slides', 'Website', 'App', 'Video', 'Vertical video', 'Design']

const NOT_FOUND = 'Failed to load resource: the server responded with a status of 404 (Not Found)'

/**
 * Errors the page or an editor frame reports. The design editor opens with its Templates
 * panel, whose previews show template pictures; a sparse build has none
 * (e2e/web/ci-specs.ts) and the showcase does not test them, so a 404 for a template picture
 * is left out. (The service worker fetches them, past any route; console messages carry no
 * URL, so the responses are counted.)
 */
function collectErrors(page: Page): () => string[] {
  const errors: string[] = []
  let missingPictures = 0
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !isReportOnlyNotice(m.text())) errors.push(m.text())
  })
  page.on('response', (r) => {
    if (r.status() === 404 && new URL(r.url()).pathname.startsWith('/templates/img/'))
      missingPictures++
  })
  return () => {
    let skip = missingPictures
    return errors.filter((e) => !(e === NOT_FOUND && skip-- > 0))
  }
}

test.describe.configure({ timeout: 180_000 })

for (const name of showcases) {
  const key = name.toLowerCase().replace(' ', '-')
  test(`the ${key} showcase presents to the end without errors`, async ({ page }) => {
    const errors = collectErrors(page)
    await fallbackFileApis(page)
    await page.goto(`/#/showcase/motion/${key}`)
    const kind = key === 'slides' ? 'slides' : 'design'
    const frame = await editor(page, kind)
    await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute(
      'title',
      new RegExp(`Motion showcase · ${name}`),
    )
    const counter = frame.locator('[data-command="panel.status.Pages"]')
    await expect(counter).toHaveText(/Page 1 \/ \d+/)
    const pageCount = Number((await counter.innerText()).split('/')[1])
    await frame.getByRole('button', { name: 'Present', exact: true }).first().click()

    if (key === 'website') {
      // the website: scroll it to the end, pointing at every hover card on the way
      const site = frame.frameLocator('[data-web-present-frame]')
      await expect(site.locator('.artboard-frame')).toBeVisible()
      for (let i = 0; i < 80; i++) {
        const done = await site
          .locator('body')
          .evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2)
        if (done) break
        await page.keyboard.press('PageDown')
        await page.waitForTimeout(120)
      }
      const hovers = site.locator('[data-el-id^="hover-"][data-el-id$="-fx"]')
      for (let i = 0; i < (await hovers.count()); i++) await hovers.nth(i).hover()
      // everything that waited for the scroll has played
      await expect(site.locator('.artboard-anim-hidden')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(frame.locator('[data-web-present]')).toHaveCount(0)
    } else if (key === 'app') {
      // the app: press Next through every screen, each arriving with its transition
      const app = frame.frameLocator('[data-web-present-frame]')
      await expect(app.locator('.artboard-frame')).toBeVisible()
      for (let i = 0; i < pageCount - 1; i++) {
        await app.locator('[data-el-id="next"]').click()
        await page.waitForTimeout(500)
      }
      await expect(app.locator('[data-el-id="next"]')).toContainText('Start again')
      await page.keyboard.press('Escape')
      await expect(frame.locator('[data-web-present]')).toHaveCount(0)
    } else {
      // slides, videos and designs: page by page to the end screen
      const ended = frame.locator('[data-show-ended]')
      for (let i = 0; i < pageCount + 2 && !(await ended.isVisible()); i++) {
        // let each page start its effects before moving on
        await page.waitForTimeout(250)
        await page.keyboard.press('ArrowRight')
      }
      await expect(ended).toBeVisible()
      await page.keyboard.press('ArrowRight')
    }
    expect(errors()).toEqual([])
  })
}

test('the address opens every showcase document, the first in front', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/#/showcase/motion')
  await expect(page.locator('.tab')).toHaveCount(showcases.length)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute(
    'title',
    /Motion showcase · Slides/,
  )
})
