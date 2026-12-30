// SPDX-License-Identifier: Apache-2.0
// The SVG family's top row (docs/spec/shell.md, Editor families): Image, Audio, Music,
// Code & Text and the viewers draw their menu buttons, menus and toolbar buttons with the
// SVG Vector editor's look, from the shared `@gladoffice/ui/menu-bar.css`. Each test opens
// SVG Vector, reads the computed values of a menu button, an open menu, one of its rows
// and a toolbar button, then reads the same in one editor and compares them. Colours are
// compared within one theme; the kind colours (a current tool, a check) are not read.
// `--grep "share one style: svg"` runs SVG's own check against the spec's numbers.
import { expect, test, type Page } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, featureSvg, featureSvgOff } from './helpers'
import type { EditorRoot, Kind } from './helpers'

test.skip(!featureSvg, featureSvgOff)

type Look = Record<string, Record<string, string>>

const BUTTON = ['height', 'padding-inline-start', 'padding-inline-end', 'border-top-width']
const BOX = ['border-top-left-radius', 'font-size', 'font-family', 'font-weight']
const PAINT = ['color', 'background-color']
// a fade would show the browser's own button grey until the family's sheet has settled
const STILL = ['transition-property']
const PANEL = ['padding-top', 'padding-inline-start', 'border-top-width', 'border-top-color']
const PANEL_MORE = ['min-width', 'max-width', 'box-shadow', 'margin-top']
const ROW = ['padding-top', 'padding-inline-start', 'min-height', 'border-top-left-radius']
const TOOL = ['width', 'height', 'padding-top', 'border-top-width']

const READ = {
  button: [...BUTTON, ...BOX, ...PAINT, ...STILL],
  menu: [...PANEL, ...PANEL_MORE, ...BOX, ...PAINT],
  row: [...ROW, 'font-size', ...PAINT],
  tool: [...TOOL, 'border-top-left-radius', ...PAINT, ...STILL],
}

/** a drawing with one layer for the CAD viewer, the viewer checked here: its row has
 *  toolbar buttons and a Layers menu */
const plan = Buffer.from(
  [
    [0, 'SECTION'],
    [2, 'TABLES'],
    [0, 'TABLE'],
    [2, 'LAYER'],
    [0, 'LAYER'],
    [2, 'Walls'],
    [62, 1],
    [70, 0],
    [0, 'ENDTAB'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'ENTITIES'],
    [0, 'LINE'],
    [8, 'Walls'],
    [10, 0],
    [20, 0],
    [11, 100],
    [21, 50],
    [0, 'ENDSEC'],
    [0, 'EOF'],
  ]
    .map(([code, value]) => `${code}\n${value}`)
    .join('\n') + '\n',
)

const editors: { name: string; kind: Kind; open(page: Page): Promise<void> }[] = [
  { name: 'svg', kind: 'svg', open: (page) => page.goto('/#/new/svg').then(() => {}) },
  { name: 'image', kind: 'image', open: (page) => page.goto('/#/new/image').then(() => {}) },
  { name: 'audio', kind: 'audio', open: (page) => page.goto('/#/new/audio').then(() => {}) },
  {
    name: 'subtitles',
    kind: 'subtitles',
    open: (page) => page.goto('/#/new/subtitles').then(() => {}),
  },
  { name: 'music', kind: 'music', open: (page) => page.goto('/#/new/music').then(() => {}) },
  { name: 'code', kind: 'code', open: (page) => page.goto('/#/new/text').then(() => {}) },
  {
    name: 'cad viewer',
    kind: 'cad',
    async open(page) {
      await page.goto('/')
      await dropFile(page, 'plan.dxf', plan, 'image/vnd.dxf')
    },
  },
]

const looks = [
  { theme: 'light', width: 1440, lang: 'en' },
  { theme: 'dark', width: 1440, lang: 'en' },
  { theme: 'light', width: 390, lang: 'en' },
  { theme: 'dark', width: 1440, lang: 'ar' },
] as const

/** the computed values of `props`, read in the page */
const styleOf = (el: Element, props: string[]) => {
  const style = getComputedStyle(el)
  return Object.fromEntries(props.map((prop) => [prop, style.getPropertyValue(prop)]))
}

/** the computed look of the row's pieces in the editor that is open */
async function readLook(page: Page, kind: Kind): Promise<Look> {
  const root: EditorRoot = await editor(page, kind)
  await page.mouse.move(1, 1)
  const look: Look = {}
  // the File row is up before its pieces are read
  await expect(root.locator('.gladoffice-file-row').first()).toBeVisible()
  // menu buttons beside File where the editor has menus (Music and the CAD viewer have
  // none; the CAD viewer's Layers menu opens from a toolbar button). A narrow row moves the
  // menus that do not fit into its More menu: only the shown ones are read.
  const buttons = root
    .locator(
      '.gladoffice-menubar-button[aria-haspopup="menu"], .gladoffice-tool-button[aria-haspopup="menu"]',
    )
    .filter({ visible: true })
  const menuButton = root.locator('.gladoffice-menubar-button').filter({ visible: true }).first()
  if (await menuButton.count()) look.button = await menuButton.evaluate(styleOf, READ.button)
  // the first menu with an enabled row (a new document's Edit has none)
  for (let index = 0; index < (await buttons.count()); index++) {
    await buttons.nth(index).click()
    const menu = root.locator('.gladoffice-menu').first()
    await expect(menu).toBeVisible()
    // Image loads its menus' rows on first use: the frame is up before them
    await expect(menu.locator(':scope > :is(button, a)').first()).toBeVisible()
    const row = menu.locator(':scope > :is(button, a):not(:disabled)').first()
    if (await row.count()) {
      await page.mouse.move(1, 1)
      look.menu = await menu.evaluate(styleOf, READ.menu)
      look.row = await row.evaluate(styleOf, READ.row)
      await page.keyboard.press('Escape')
      break
    }
    await page.keyboard.press('Escape')
  }
  const tool = root
    .locator('.gladoffice-tool-button:not(.is-active, [aria-pressed="true"], :disabled)')
    .first()
  if (await tool.count()) look.tool = await tool.evaluate(styleOf, READ.tool)
  return look
}

for (const at of looks)
  for (const item of editors)
    test(`the SVG family's menu buttons, menus and toolbar buttons share one style: ${item.name} ${at.theme} ${at.width} ${at.lang}`, async ({
      page,
    }) => {
      test.slow()
      await page.setViewportSize({ width: at.width, height: at.width > 600 ? 900 : 844 })
      await fallbackFileApis(page)
      await page.emulateMedia({ colorScheme: at.theme })
      await page.addInitScript((at) => {
        localStorage.setItem('gladoffice.ui.theme', at.theme)
        localStorage.setItem('gladoffice.ui.language', at.lang)
      }, at)
      await editors[0]!.open(page)
      const svg = await readLook(page, 'svg')
      if (item.kind === 'svg') {
        // the reference against the spec's numbers (shell.md, Editor families)
        expect(svg.button).toMatchObject({
          height: '28px',
          'padding-inline-start': '8px',
          'border-top-width': '0px',
          'border-top-left-radius': '6px',
          'font-size': '13px',
          'background-color': 'rgba(0, 0, 0, 0)',
          'transition-property': 'none',
        })
        expect(svg.menu).toMatchObject({
          'padding-top': '4px',
          'border-top-width': '1px',
          'border-top-left-radius': '8px',
          'min-width': '224px',
        })
        expect(svg.row).toMatchObject({
          'padding-top': '7px',
          'padding-inline-start': '10px',
          'border-top-left-radius': '5px',
        })
        expect(svg.tool).toMatchObject({
          'border-top-width': '0px',
          'border-top-left-radius': '6px',
          'transition-property': 'none',
        })
        return
      }
      await item.open(page)
      const other = await readLook(page, item.kind)
      // each piece the editor has looks as SVG's; every one has a menu or toolbar buttons
      expect(other.row || other.tool, 'a menu or a toolbar button').toBeDefined()
      if (other.button) expect(other.button, 'menu button').toEqual(svg.button)
      if (other.menu) expect(other.menu, 'menu').toEqual(svg.menu)
      if (other.row) expect(other.row, 'menu row').toEqual(svg.row)
      if (other.tool) {
        // the size comes from the row's own rule on a touch screen; the look does not
        const { width: _w, height: _h, ...look } = svg.tool!
        expect(other.tool, 'toolbar button').toMatchObject(look)
        expect(other.tool!.width).toBe(other.tool!.height)
      }
    })
