// SPDX-License-Identifier: Apache-2.0
// One name per document (docs/spec/shell.md, Header › Tabs › Names, Page title and tooltip,
// Tab menu; docs/spec/editors.md, Design › No name field).
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, fileMenuItem } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const activeTab = (page: Page) => page.locator('.tab[aria-selected="true"]')
const field = (page: Page) => page.locator('.tab-rename')

async function newDoc(page: Page) {
  await page.goto('/new/doc')
  await editor(page, 'docs')
  await expect(activeTab(page)).toContainText('Untitled document')
}

test('a double click renames the tab and the page title', async ({ page }) => {
  await newDoc(page)
  await expect(page).toHaveTitle(/^Untitled document · GladOffice Document$/)
  await expect(activeTab(page)).toHaveAttribute('title', /^Untitled document — .+ — Document$/)
  await activeTab(page).locator('.tab-title').dblclick()
  await expect(field(page)).toBeFocused()
  await field(page).fill('Quarterly plan')
  await field(page).press('Enter')
  await expect(field(page)).toHaveCount(0)
  await expect(activeTab(page)).toContainText('Quarterly plan')
  await expect(activeTab(page)).toBeFocused()
  await expect(page).toHaveTitle(/Quarterly plan · GladOffice Document$/)
  await expect(activeTab(page)).toHaveAttribute('title', /^Quarterly plan — .+ — Document$/)
})

test('Escape and an empty name keep the old name', async ({ page }) => {
  await newDoc(page)
  await activeTab(page).dblclick()
  await field(page).fill('Never kept')
  await field(page).press('Escape')
  await expect(activeTab(page)).toContainText('Untitled document')
  await activeTab(page).dblclick()
  await field(page).fill('   ')
  await field(page).press('Enter')
  await expect(activeTab(page)).toContainText('Untitled document')
})

test('the tab menu renames, duplicates and closes', async ({ page }) => {
  await newDoc(page)
  await activeTab(page).click({ button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Rename',
    'Duplicate',
    'Close',
    'Close other tabs',
    'Close tabs to the right',
    'Close all tabs',
  ])
  await expect(menu.getByRole('menuitem', { name: 'Close other tabs' })).toBeDisabled()
  await expect(menu.getByRole('menuitem', { name: 'Close tabs to the right' })).toBeDisabled()
  await menu.getByRole('menuitem', { name: 'Rename' }).click()
  await field(page).fill('Letter')
  await field(page).press('Enter')
  await expect(activeTab(page)).toContainText('Letter')

  // from the keyboard: Shift+F10 on the focused tab, Escape gives the focus back
  await activeTab(page).focus()
  await page.keyboard.press('Shift+F10')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(activeTab(page)).toBeFocused()

  await activeTab(page).click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(activeTab(page)).toContainText('Letter (copy)')
  await editor(page, 'docs')
  await expect(activeTab(page)).toHaveClass(/is-dirty/)

  // the copy is unsaved: Close asks, as the close button does
  await activeTab(page).click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('Close tabs to the right closes only those', async ({ page }) => {
  await page.goto('/')
  const home = page.getByRole('button', { name: 'GladOffice home' })
  for (const action of ['New Text', 'New Text', 'New Text']) {
    await home.click()
    await page.getByRole('link', { name: action, exact: true }).click()
    await editor(page, 'code')
  }
  const tabs = page.locator('.tab')
  await expect(tabs).toHaveCount(3)
  const ids = await tabs.evaluateAll((all) => all.map((tab) => tab.id))
  await tabs.nth(1).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close tabs to the right' }).click()
  await expect(tabs).toHaveCount(2)
  expect(await tabs.evaluateAll((all) => all.map((tab) => tab.id))).toEqual(ids.slice(0, 2))
})

test('Close all tabs closes every tab and shows Home', async ({ page }) => {
  await page.goto('/')
  const home = page.getByRole('button', { name: 'GladOffice home' })
  for (const action of ['New Text', 'New Text']) {
    await home.click()
    await page.getByRole('link', { name: action, exact: true }).click()
    await editor(page, 'code')
  }
  const tabs = page.locator('.tab')
  await expect(tabs).toHaveCount(2)
  await tabs.nth(0).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close all tabs' }).click()
  await expect(tabs).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New Text', exact: true })).toBeVisible()
})

test('File › Rename renames the tab', async ({ page }) => {
  await newDoc(page)
  await fileMenuItem(page, /^Rename…/)
  await expect(field(page)).toBeFocused()
  await field(page).fill('From the menu')
  await field(page).press('Enter')
  await expect(activeTab(page)).toContainText('From the menu')
  await expect(page).toHaveTitle(/From the menu · GladOffice Document$/)
})

test('the artboard top bar has no name field', async ({ page }) => {
  await page.goto('/new/website')
  const frame = await editor(page, 'design')
  await expect(frame.locator('.gladoffice-file-row input')).toHaveCount(0)
  await expect(page).toHaveTitle(/ · GladOffice Website$/)
  await fileMenuItem(page, /^Rename…/)
  await field(page).fill('Shop')
  await field(page).press('Enter')
  await expect(activeTab(page)).toContainText('Shop')
})
