// SPDX-License-Identifier: Apache-2.0
// Kind colours (docs/spec/shell.md, Kind colours): each kind's tab tile and editor accent.
import { expect, test, type Page } from '@playwright/test'
import { editor, keepColorScheme, type Kind } from './helpers'

const card = (page: Page, id: string) => page.locator(`.create-card[data-kind="${id}"]`)
const home = (page: Page) => page.getByRole('button', { name: 'GladOffice home' }).click()

const kinds: { id: string; editor: Kind; tile: string; light: string; dark: string }[] = [
  {
    id: 'design',
    editor: 'design',
    tile: 'design',
    light: 'rgb(161, 98, 7)',
    dark: 'rgb(244, 180, 0)',
  },
  {
    id: 'web',
    editor: 'design',
    tile: 'web',
    light: 'rgb(69, 122, 3)',
    dark: 'rgb(114, 188, 37)',
  },
  {
    id: 'slides',
    editor: 'slides',
    tile: 'slides',
    light: 'rgb(206, 56, 33)',
    dark: 'rgb(246, 102, 81)',
  },
  {
    id: 'code',
    editor: 'code',
    tile: 'code',
    light: 'rgb(36, 41, 47)',
    dark: 'rgb(208, 215, 222)',
  },
  // the svg kind has its tile, tab icon and File button colour (svg-editor.md, Shell)
  {
    id: 'svg',
    editor: 'svg',
    tile: 'svg',
    light: 'rgb(109, 76, 65)',
    dark: 'rgb(188, 170, 164)',
  },
  // a video tab takes the video tile and colour (video.md, 2)
  {
    id: 'movie',
    editor: 'design',
    tile: 'movie',
    light: 'rgb(67, 71, 217)',
    dark: 'rgb(159, 165, 255)',
  },
]

for (const scheme of ['light', 'dark'] as const)
  test(`each kind's tab tile and File button take its colour (${scheme})`, async ({ page }) => {
    test.slow()
    // after a first load: Firefox drops a scheme emulated on about:blank (keepColorScheme);
    // that load is Home, and a second one races it in Firefox
    await keepColorScheme(page, scheme)
    for (const kind of kinds) {
      await home(page)
      await card(page, kind.id).click()
      const frame = await editor(page, kind.editor)
      const tab = page.locator('.tab[aria-selected="true"] .file-tile')
      await expect(tab).toHaveClass(new RegExp(`\\b${kind.tile}\\b`))
      // the glyph is white on every tile (owner decision 2026-10-20)
      await expect(tab, kind.id).toHaveCSS('color', 'rgb(255, 255, 255)')
      const trigger = frame.locator('.gladoffice-file-menu-trigger')
      await expect(trigger, kind.id).toHaveCSS('background-color', kind[scheme])
      await expect(trigger, kind.id).toHaveCSS(
        'color',
        scheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(30, 30, 30)',
      )
    }
  })
