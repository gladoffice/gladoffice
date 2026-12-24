// SPDX-License-Identifier: Apache-2.0
// Menus stay in the window (docs/spec/shell.md): each editor's longest right-click menu,
// opened near the bottom-right corner of a short and of a narrow window, and its submenu
// where it has one, lie wholly inside the window (and inside the editor's area, which
// clips an in-page editor), and scroll when they are taller than it.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureSvg,
  featureVideo,
  type EditorRoot,
  type Kind,
  homeCardName,
} from './helpers'

/** Fails unless the menu's box is inside its window and the editor area, and scrolls if tall. */
async function expectInside(menu: Locator): Promise<void> {
  await expect(menu).toBeVisible()
  // the opening animation is over, and a ResizeObserver has placed the menu (the next frame)
  await menu.evaluate(async (node) => {
    await Promise.allSettled(node.getAnimations().map((animation) => animation.finished))
    for (let frame = 0; frame < 2; frame++) await new Promise((done) => requestAnimationFrame(done))
  })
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

/** Hovers the first item of `menu` that opens a submenu (marked `[aria-haspopup="menu"]`, or
 * Univer's: a button that ends in its arrow icon) and returns the submenu. */
async function hoverSubmenu(root: EditorRoot, menu: Locator, submenu: string): Promise<Locator> {
  await menu.evaluate((node) => {
    const opener =
      node.querySelector('[aria-haspopup="menu"]:not(:disabled)') ??
      [...node.querySelectorAll('button:not(:disabled)')].find(
        (button) => button.lastElementChild?.tagName.toLowerCase() === 'svg',
      )
    opener?.setAttribute('data-test-opens-submenu', '')
  })
  await menu.locator('[data-test-opens-submenu]').first().hover()
  return root.locator(submenu).first()
}

interface Case {
  name: string
  kind?: Kind
  skip?: string | false
  open: (page: Page) => Promise<void>
  /** opens the menu and returns it, and a step that opens its submenu where it has one */
  menu: (
    page: Page,
    root: EditorRoot,
  ) => Promise<{ menu: Locator; submenu?: () => Promise<Locator> }>
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const newDoc = (link: string) => async (page: Page) =>
  page.getByRole('link', { name: homeCardName(link) }).click()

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
    // a table cell's menu is the longest, with the Insert submenu
    open: async (page) => {
      const bytes = await buildDocx({
        bodyXml:
          '<w:p><w:r><w:t>Menus stay in the window</w:t></w:r></w:p>' +
          '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
          '<w:tr><w:tc><w:p><w:r><w:t>A1</w:t></w:r></w:p></w:tc>' +
          '<w:tc><w:p><w:r><w:t>A2</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>',
      })
      await dropFile(page, 'Menus.docx', Buffer.from(bytes), DOCX)
    },
    menu: async (_page, root) => {
      const cell = root.locator('.editor-scroll .tiptap table').getByText('A2', { exact: true })
      await cell.click({ button: 'right' })
      const menu = root.locator('.ctx-menu').first()
      return {
        menu,
        submenu: async () => {
          const insert = menu.getByRole('menuitem', { name: 'Insert', exact: true })
          await insert.focus()
          await insert.press('ArrowRight')
          return root.locator('.ctx-submenu').first()
        },
      }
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
      // the lowest, rightmost cell above the sheet tabs and the scroll bar
      const tabs = (await root.getByText('Sheet1', { exact: true }).first().boundingBox())!
      const x = Math.min(box.x + box.width, viewport.width) - 60
      const y = tabs.y - 32
      await page.mouse.click(x, y, { button: 'right' })
      const copy = root.getByText('Copy', { exact: true })
      await expect(copy.first()).toBeAttached()
      // Univer keeps a measuring copy far off screen: the shown panel is the scrolling box
      // around the Copy item that is on screen
      await expect
        .poll(() =>
          copy.evaluateAll((items) => {
            const shown = items.find((item) => item.getBoundingClientRect().left > -1000)
            const panel = shown?.closest('[class*="univer-overflow-y-auto"]')
            panel?.setAttribute('data-test-menu', '')
            return !!panel
          }),
        )
        .toBe(true)
      const menu = root.locator('[data-test-menu]')
      return {
        menu,
        submenu: () => hoverSubmenu(root, menu, '[data-u-context-menu-submenu] > div'),
      }
    },
  },
  artboard('Slides', 'slides', 'New Slides'),
  artboard('Design', 'design', 'New Design'),
  artboard('Website & App', 'design', 'New Website'),
  { ...artboard('Video', 'design', 'New Video'), skip: !featureVideo && 'Video is off' },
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

test('a dropdown in a short window scrolls to its end', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 })
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-canvas]')).toBeVisible()
  // the button, not its key: a background save may hold the new image, and a key is lost then
  await root.locator('[data-pe-group="text"]').click()
  await expect(root.locator('[data-pe-group="text"]')).toHaveAttribute('aria-pressed', 'true')
  const well = root.locator('[data-pe-text-color]')
  await well.click()
  const palette = root.locator('.gcp-palette')
  await palette.locator('.gcp-more').click()
  await expect(palette.locator('.gcp-hex')).toBeAttached()
  // the popover around the palette is placed and scrolls; the palette moves up inside it
  const drop = root.locator('.gcp-drop')
  const reach = () =>
    drop.evaluate((box) => ({
      top: box.scrollTop,
      left: box.scrollHeight - box.clientHeight - box.scrollTop,
    }))
  expect((await reach()).left, 'the window leaves something to scroll').toBeGreaterThan(20)
  await palette.hover({ position: { x: 20, y: 20 } })
  await expect(async () => {
    await page.mouse.wheel(0, 200)
    expect((await reach()).left).toBeLessThanOrEqual(1)
  }).toPass()
  // a resize places it again and keeps the rows where they were
  const { top } = await reach()
  await page.setViewportSize({ width: 1240, height: 480 })
  await expectInside(drop)
  expect((await reach()).top).toBe(top)
})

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
        if (submenu) await expectInside(await submenu())
      })
    }
  })
}
