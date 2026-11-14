// SPDX-License-Identifier: Apache-2.0
// Menus stay in the window (docs/spec/shell.md): each editor's longest right-click menu,
// opened near the bottom-right corner of a short and of a narrow window, and its submenu
// where it has one, lie wholly inside the window (and inside the editor's area, which
// clips an in-page editor), and scroll when they are taller than it.
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  editor,
  fallbackFileApis,
  featureSvg,
  featureVideo,
  type EditorRoot,
  type Kind,
} from './helpers'

/** Fails unless the menu's box is inside its window and the editor area, and scrolls if tall. */
async function expectInside(menu: Locator): Promise<void> {
  await expect(menu).toBeVisible()
  // let a ResizeObserver placement and an opening animation settle
  await menu.page().waitForTimeout(250)
  const report = await menu.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const area = node.closest('.editor-page')?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
      right: window.innerWidth,
      bottom: window.innerHeight,
    }
    const style = getComputedStyle(node)
    return {
      box: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
      area: {
        left: Math.max(0, area.left),
        top: Math.max(0, area.top),
        right: Math.min(window.innerWidth, area.right),
        bottom: Math.min(window.innerHeight, area.bottom),
      },
      tall: node.scrollHeight > node.clientHeight + 1,
      overflowY: style.overflowY,
    }
  })
  const { box, area } = report
  expect(box.left, JSON.stringify(report)).toBeGreaterThanOrEqual(area.left - 0.5)
  expect(box.top, JSON.stringify(report)).toBeGreaterThanOrEqual(area.top - 0.5)
  expect(box.right, JSON.stringify(report)).toBeLessThanOrEqual(area.right + 0.5)
  expect(box.bottom, JSON.stringify(report)).toBeLessThanOrEqual(area.bottom + 0.5)
  if (report.tall) expect(['auto', 'scroll']).toContain(report.overflowY)
}

/** A right-click on `target` as if the pointer were near the window's bottom-right corner. */
async function contextMenuNearCorner(target: Locator): Promise<void> {
  await target.evaluate((node) => {
    const area = node.closest('.editor-page')?.getBoundingClientRect()
    const right = Math.min(window.innerWidth, area?.right ?? window.innerWidth)
    const bottom = Math.min(window.innerHeight, area?.bottom ?? window.innerHeight)
    const init = { bubbles: true, cancelable: true, button: 2, buttons: 0 }
    const at = { ...init, clientX: right - 12, clientY: bottom - 12 }
    node.dispatchEvent(new MouseEvent('contextmenu', at))
  })
}

/** Opens the first submenu of `menu` (hover, then click if hover is not enough). */
async function openSubmenu(root: EditorRoot, menu: Locator, submenu: string): Promise<Locator> {
  const trigger = menu.locator('[aria-haspopup="menu"]:not(:disabled)').first()
  await trigger.hover()
  const child = root.locator(submenu).first()
  if (!(await child.isVisible())) await trigger.click()
  return child
}

interface Case {
  name: string
  kind?: Kind
  skip?: string | false
  open: (page: Page) => Promise<void>
  /** opens the menu and returns it, with its submenu where the editor has one */
  menu: (page: Page, root: EditorRoot) => Promise<{ menu: Locator; submenu?: Locator }>
}

const newDoc = (link: string) => async (page: Page) =>
  page.getByRole('link', { name: link, exact: true }).click()

/** the artboard editors: the element menu on the first element (OverlayHost) */
const artboard = (name: string, kind: Kind, link: string): Case => ({
  name,
  kind,
  open: newDoc(link),
  menu: async (_page, root) => {
    const element = root.locator('.artboard-viewport [data-el-id]').first()
    await contextMenuNearCorner(
      (await element.count()) ? element : root.locator('.artboard-viewport'),
    )
    return { menu: root.getByRole('menu').last() }
  },
})

const cases: Case[] = [
  {
    name: 'Shell tab',
    open: newDoc('New Text'),
    menu: async (page) => {
      await contextMenuNearCorner(page.locator('.tab[aria-selected="true"]'))
      return { menu: page.locator('#tab-menu') }
    },
  },
  {
    name: 'Docs',
    kind: 'docs',
    open: newDoc('New Doc'),
    menu: async (page, root) => {
      const text = root.locator('.tiptap').first()
      await text.click()
      await page.keyboard.type('Menus stay in the window')
      await contextMenuNearCorner(root.locator('.tiptap p').first())
      const menu = root.locator('.ctx-menu').first()
      await expect(menu).toBeVisible()
      return { menu, submenu: await openSubmenu(root, menu, '.ctx-submenu') }
    },
  },
  {
    name: 'Sheets',
    kind: 'sheets',
    open: newDoc('New Sheet'),
    menu: async (page, root) => {
      const canvas = root.locator('#univer-container canvas').first()
      await page.waitForTimeout(800)
      const box = (await canvas.boundingBox())!
      const viewport = page.viewportSize()!
      const x = Math.min(box.x + box.width, viewport.width) - 40
      const y = Math.min(box.y + box.height, viewport.height) - 60
      await page.mouse.click(x, y, { button: 'right' })
      const copy = root.getByText('Copy', { exact: true }).first()
      await expect(copy).toBeVisible()
      // Univer's panel: the scrolling box around its items
      const menu = copy.locator('xpath=ancestor::div[contains(@class,"univer-overflow-y-auto")][1]')
      const trigger = menu.locator('svg').locator('xpath=ancestor::button[1]').first()
      await trigger.hover()
      const submenu = root.locator('[data-u-context-menu-submenu] > div').first()
      return { menu, submenu }
    },
  },
  artboard('Slides', 'slides', 'New Slides'),
  artboard('Design', 'design', 'New Design'),
  artboard('Website & App', 'design', 'New Website'),
  { ...artboard('Video', 'video', 'New Video'), skip: !featureVideo && 'Video is off' },
  {
    name: 'PDF',
    kind: 'pdf',
    open: newDoc('New PDF'),
    menu: async (_page, root) => {
      await contextMenuNearCorner(root.locator('[data-testid="pages-panel"]'))
      return { menu: root.getByRole('menu').last() }
    },
  },
  {
    name: 'SVG Vector',
    kind: 'svg',
    skip: !featureSvg && 'SVG is off',
    open: newDoc('New SVG Vector'),
    menu: async (page, root) => {
      await root.getByRole('button', { name: 'Rectangle', exact: true }).click()
      const board = (await root.getByRole('img', { name: /artboard/ }).boundingBox())!
      await page.mouse.move(board.x + board.width * 0.3, board.y + board.height * 0.3)
      await page.mouse.down()
      await page.mouse.move(board.x + board.width * 0.5, board.y + board.height * 0.5, {
        steps: 6,
      })
      await page.mouse.up()
      await contextMenuNearCorner(root.locator('[data-node-id]').last())
      return { menu: root.locator('.layer-context-menu').first() }
    },
  },
  {
    name: 'Music',
    kind: 'music',
    open: newDoc('New Score'),
    menu: async (_page, root) => {
      await contextMenuNearCorner(root.locator('.music-bar-number').last())
      return { menu: root.locator('.music-menu') }
    },
  },
  {
    name: 'Image',
    kind: 'image',
    open: newDoc('New Image'),
    menu: async (_page, root) => {
      // the lowest tool group with more than one tool opens its flyout on a right-click
      const groups = root.locator('[data-pe-group]')
      const flyout = root.locator('[data-pe-flyout]')
      for (let i = (await groups.count()) - 1; i >= 0; i--) {
        await groups.nth(i).click({ button: 'right' })
        if (await flyout.isVisible()) break
      }
      return { menu: flyout }
    },
  },
]

const windows = [
  { label: 'a short window', size: { width: 1280, height: 420 } },
  { label: 'a narrow window', size: { width: 480, height: 720 } },
]

for (const { label, size } of windows) {
  test.describe(label, () => {
    test.use({ viewport: size })
    test.beforeEach(async ({ page }) => {
      await fallbackFileApis(page)
      await page.goto('/')
    })
    for (const item of cases) {
      test(`${item.name}'s longest right-click menu stays inside ${label}`, async ({ page }) => {
        test.skip(!!item.skip, item.skip || '')
        await item.open(page)
        const root: EditorRoot = item.kind ? await editor(page, item.kind) : page.locator('body')
        const { menu, submenu } = await item.menu(page, root)
        await expectInside(menu)
        if (submenu) await expectInside(submenu)
      })
    }
  })
}
