// SPDX-License-Identifier: Apache-2.0
// The overflow walk through the shell (docs/testing/overflow.md, Surfaces): Home and its pages,
// the libraries, Settings, the AI panel and the bar over an open editor.
import type { Page } from '@playwright/test'
import { narrowBar, openAiSettings, openBarMenu } from './bar-menu-helpers'
import { appMounted, editor } from './helpers'
import { dealt, leave, minutes, openPage, out, say, test, wanted, widths } from './overflow-fixture'
import { longWord, Walk } from './overflow-walk'

const route = (hash: string) => async (page: Page) => {
  await page.goto(`/${hash}`)
  await appMounted(page)
}
/** each page or panel of the shell, and what holds its controls */
const pages: { id: string; open: (page: Page) => Promise<unknown>; scope?: string }[] = [
  { id: 'home', open: route('') },
  { id: 'viewers-page', open: route('#/viewers') },
  { id: 'convert-page', open: route('#/convert') },
  { id: 'tools-page', open: route('#/tools') },
  { id: 'templates', open: route('#/templates') },
  { id: 'music-library', open: route('#/music-lib') },
  { id: 'image-library', open: route('#/image-lib') },
  { id: 'svg-library', open: route('#/svg-lib') },
  { id: 'sound-library', open: route('#/sound-lib') },
  { id: 'install', open: route('#/install') },
  {
    id: 'settings',
    open: async (page) => {
      await route('')(page)
      const bar = (await narrowBar(page)) ? await openBarMenu(page) : page
      await bar.locator('#settings-button, [data-command="settings-button"]').first().click()
      await page.getByRole('dialog').waitFor()
    },
  },
  {
    id: 'ai-panel',
    open: async (page) => {
      await page.goto('/#/new/doc')
      await editor(page, 'docs')
      await openAiSettings(page)
      await page.locator('#ai-panel').waitFor()
    },
    scope: '#agent-dock',
  },
]

const mine = dealt()
for (const { id, open, scope = 'body' } of pages.filter(wanted))
  for (const width of widths.filter(mine))
    test(`${id} at ${width}`, async ({ browser, prepared }) => {
      const page = await openPage(browser, prepared, width)
      const fresh = async () => {
        await leave(page)
        await open(page)
        await page.waitForTimeout(1500)
        return { frame: page.mainFrame(), scope, coverCheck: false }
      }
      const walk = new Walk(page, prepared, out, id, width, fresh, await fresh())
      walk.staysAt = page.url()
      if (id === 'templates')
        await walk.also('search without a result', () =>
          page.locator('[data-gallery-search]').first().fill(longWord),
        )
      say(await walk.run(minutes / 2))
      await page.context().close()
    })
