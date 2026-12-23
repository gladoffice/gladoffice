// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import english from '@univerjs/sheets-formula/locale/en-US'
import french from '@univerjs/sheets-formula/locale/fr-FR'
import { editor, fallbackFileApis } from './helpers'
import { cell } from './sheets-helpers'

test.use({ serviceWorkers: 'block', actionTimeout: 30_000 })

test('Insert Function loads descriptions before browsing and applies the formula', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('.ribbon-tabs').getByRole('button', { name: 'Formulas', exact: true }).click()
  await frame.getByRole('button', { name: 'Insert Function', exact: true }).click()
  const dialog = frame.getByRole('dialog', { name: 'Insert Function' })
  await dialog.locator('.fn-filter-row input').fill('SUM')
  const sum = dialog.getByRole('option').filter({ has: frame.getByText('SUM', { exact: true }) })
  await expect(sum).toContainText(english['sheets-formula'].functionList.SUM.abstract)
  await sum.click()
  await expect(dialog).toContainText(english['sheets-formula'].functionList.SUM.description)
  await dialog.locator('input').last().fill('=SUM(1,2)')
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect(dialog).toBeHidden()
  await frame.getByRole('button', { name: 'Watch Window', exact: true }).click()
  const watch = frame.getByRole('dialog', { name: 'Watch Window' })
  await watch.getByRole('button', { name: 'Add Watch' }).click()
  await expect(watch.locator('tbody tr').first().locator('td').nth(2)).toHaveText('3')
})

// Error Checking loads on its first click, out of Sheets' first open (quality.md, Budgets)
test('Formulas › Error Checking finds the error on its first click', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('.ribbon-tabs').getByRole('button', { name: 'Formulas', exact: true }).click()
  await frame.getByRole('button', { name: 'Insert Function', exact: true }).click()
  const dialog = frame.getByRole('dialog', { name: 'Insert Function' })
  await dialog.locator('input').last().fill('=1/0')
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click()
  await expect(dialog).toBeHidden()
  // the formula engine computes in the background: check once the result is in the cell
  await frame.getByRole('button', { name: 'Watch Window', exact: true }).click()
  const watch = frame.getByRole('dialog', { name: 'Watch Window' })
  await watch.getByRole('button', { name: 'Add Watch' }).click()
  await expect(watch.locator('tbody tr').first().locator('td').nth(2)).toHaveText('#DIV/0!')
  await frame.getByRole('button', { name: 'Error Checking', exact: true }).click()
  await expect(frame.locator('.status-bar')).toContainText('1 errors — at A1: #DIV/0!')
})

for (const [help, input] of [
  ['autocomplete', '=SUM'],
  ['parameter help', '=SUM('],
]) {
  test(`first formula editing loads ${help} without another keystroke`, async ({
    page,
    request,
  }) => {
    const manifest = await (await request.get('/.vite/manifest.json')).json()
    const catalogue =
      manifest['../../node_modules/@univerjs/sheets-formula/lib/es/locale/en-US.js'].file
    let requested = false
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(`**/${catalogue}`, async (route) => {
      // The shell may prefetch every editor asset for offline use. Hold only
      // the island's actual import so this exercises a cold formula editor.
      if (!route.request().frame().parentFrame()) return route.continue()
      requested = true
      await held
      await route.continue()
    })
    try {
      await fallbackFileApis(page)
      await page.goto('/')
      await page.locator('.create-card.sheets').click()
      const frame = await editor(page, 'sheets')
      await frame.locator('#univer-container [contenteditable="true"]').first().focus()
      expect(requested).toBe(false)
      await page.keyboard.type(input)
      await expect.poll(() => requested).toBe(true)
      release()
      const sum = english['sheets-formula'].functionList.SUM
      if (input === '=SUM(') await frame.locator('div[style*="rotateZ(90deg)"]').click()
      await expect(
        frame
          .getByText(input === '=SUM' ? sum.abstract : sum.functionParameter.number1.detail, {
            exact: input === '=SUM',
          })
          .first(),
      ).toBeVisible()
      if (input === '=SUM') {
        await page.keyboard.press('Tab')
        await expect(frame.getByText(sum.abstract, { exact: true }).first()).toBeHidden()
        await expect(frame.getByText('SUM(', { exact: false }).first()).toBeVisible()
      } else await frame.locator('#univer-container [contenteditable="true"]').first().focus()
      await page.keyboard.type('1,2)')
      await page.keyboard.press('Enter')
      await expect
        .poll(() =>
          frame.locator('body').evaluate(() => {
            const api = (
              window as unknown as Window & {
                __gladofficeDebug: {
                  univerAPI: {
                    getActiveWorkbook(): {
                      getActiveSheet(): {
                        getRange(a1: string): { getValue(): unknown; getFormula(): string }
                      }
                    }
                  }
                }
              }
            ).__gladofficeDebug.univerAPI
            const cell = api.getActiveWorkbook().getActiveSheet().getRange('A1')
            return { formula: cell.getFormula(), value: cell.getValue() }
          }),
        )
        .toEqual({ formula: '=SUM(1,2)', value: 3 })
    } finally {
      release()
    }
  })
}

test('Tab accepts a function from the moment the list shows it', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  // the press comes with the list itself, before the browser goes on to any later task: a
  // slow computer leaves that much time between the list and what React runs after it
  await frame.locator('body').evaluate((body) => {
    const watch = new MutationObserver(() => {
      if (!body.querySelector('ul[data-u-comp="sheets-formula-editor"] li')) return
      watch.disconnect()
      const init = {
        key: 'Tab',
        code: 'Tab',
        keyCode: 9,
        which: 9,
        bubbles: true,
        cancelable: true,
      }
      body.ownerDocument.activeElement!.dispatchEvent(new KeyboardEvent('keydown', init))
    })
    watch.observe(body, { childList: true, subtree: true })
  })
  await page.keyboard.type('=SUM')
  await expect(frame.getByText('SUM(', { exact: false }).first()).toBeVisible()
  await page.keyboard.type('1,2)')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'A1')).toBe(3)
})

test('Enter and Tab leave a formula typed on past its suggestions as it is', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('7')
  await page.keyboard.press('Enter')
  const row = frame.locator('ul[data-u-comp="sheets-formula-editor"] li').first()
  // the list of functions with A is open when the user types on to the reference A1; the two
  // keys go out together, so the list is still the one made for A
  for (const [key, address] of [
    ['Enter', 'A2'],
    ['Tab', 'A3'],
  ] as const) {
    await page.keyboard.type('=A')
    await expect(row).toBeVisible()
    await Promise.all([page.keyboard.press('1'), page.keyboard.press(key)])
    await expect.poll(() => cell(frame, address)).toBe(7)
    await expect(row).toBeHidden()
  }
})

test('Tab completes the function just typed, before the list has followed the last key', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  const row = frame.locator('ul[data-u-comp="sheets-formula-editor"] li').first()
  // the last letter and Tab go out together: the open list is still the one made before it
  const typedOn = async (start: string, last: string) => {
    await page.keyboard.type(start)
    await expect(row).toBeVisible()
    await Promise.all([page.keyboard.press(last), page.keyboard.press('Tab')])
  }
  await typedOn('=1+su', 'm')
  await expect(frame.getByText('SUM(', { exact: false }).first()).toBeVisible()
  await page.keyboard.type('1,2)')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'A1')).toBe(4)
  // a constant is whole as it stands: Tab enters it
  await typedOn('=TRU', 'E')
  await expect.poll(() => cell(frame, 'A2')).toBe(1)
  // Escape closed the list: Tab enters the text as typed
  await page.keyboard.type('=SUM')
  await expect(row).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(row).toBeHidden()
  await page.keyboard.press('Tab')
  await expect.poll(() => cell(frame, 'B2')).toBe('#NAME?')
})

/** Opens A1's formula in the formula bar with the caret before its closing bracket. */
async function editA1InFormulaBar(page: Page, frame: FrameLocator) {
  // a press on the formula bar before the grid has drawn and selected A1 opens no edit
  await expect(frame.locator('#univer-container input').first()).toHaveValue('A1')
  await frame.locator('[data-u-comp="formula-bar"] canvas').click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
}

test('a recalculation keeps the caret and the help of a formula edited in the formula bar', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  type Api = {
    getActiveWorkbook(): {
      getActiveSheet(): {
        getRange(a1: string): {
          setValue(value: string): void
          getValue(): unknown
          getFormula(): string
        }
      }
    }
    getFormula(): { executeCalculation(): void; onCalculationEnd(): Promise<void> }
  }
  await frame.locator('body').evaluate(() => {
    const api = (window as unknown as { __gladofficeDebug: { univerAPI: Api } }).__gladofficeDebug
      .univerAPI
    api.getActiveWorkbook().getActiveSheet().getRange('A1').setValue('=SUM(1,2)')
  })
  await editA1InFormulaBar(page, frame)
  const help = frame.locator('div[style*="rotateZ(90deg)"]')
  await expect(help).toHaveCount(1)
  // the engine writes the cell's result again while it is being edited
  await frame.locator('body').evaluate(async () => {
    const formula = (
      window as unknown as { __gladofficeDebug: { univerAPI: Api } }
    ).__gladofficeDebug.univerAPI.getFormula()
    const ended = formula.onCalculationEnd()
    formula.executeCalculation()
    await ended
  })
  // keys typed after it still land at the caret, inside the brackets, so the formula bar's
  // help stays the only one (a refreshed cell editor took the focus and showed its own)
  await page.keyboard.type('+3')
  await expect(help).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      frame.locator('body').evaluate(() => {
        const cell = (
          window as unknown as { __gladofficeDebug: { univerAPI: Api } }
        ).__gladofficeDebug.univerAPI
          .getActiveWorkbook()
          .getActiveSheet()
          .getRange('A1')
        return { formula: cell.getFormula(), value: cell.getValue() }
      }),
    )
    .toEqual({ formula: '=SUM(1,2+3)', value: 6 })
})

// an agent's or the assistant's write while the user has the cell open (not a recalculation)
test('an outside write to the cell being edited is kept when the edit ends', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  type Range = { setValue(value: string | number): void; getValue(): unknown; getFormula(): string }
  type Debug = {
    __gladofficeDebug: {
      univerAPI: { getActiveWorkbook(): { getActiveSheet(): { getRange(a1: string): Range } } }
    }
  }
  const write = (value: string | number) =>
    frame.locator('body').evaluate((_, next) => {
      ;(window as unknown as Debug).__gladofficeDebug.univerAPI
        .getActiveWorkbook()
        .getActiveSheet()
        .getRange('A1')
        .setValue(next)
    }, value)
  await write('=SUM(1,2)')
  await editA1InFormulaBar(page, frame)
  // the edit is open: its function help shows
  await expect(frame.locator('div[style*="rotateZ(90deg)"]')).toHaveCount(1)
  await write(5)
  await page.keyboard.press('Enter')
  await expect
    .poll(() =>
      frame.locator('body').evaluate(() => {
        const cell = (window as unknown as Debug).__gladofficeDebug.univerAPI
          .getActiveWorkbook()
          .getActiveSheet()
          .getRange('A1')
        return { formula: cell.getFormula(), value: cell.getValue() }
      }),
    )
    .toEqual({ formula: '', value: 5 })
})

test('an existing formula opens help from the formula bar after language changes', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('body').evaluate(() => {
    const api = (
      window as unknown as Window & {
        __gladofficeDebug: {
          univerAPI: {
            getActiveWorkbook(): {
              getActiveSheet(): { getRange(a1: string): { setValue(value: string): void } }
            }
          }
        }
      }
    ).__gladofficeDebug.univerAPI
    api.getActiveWorkbook().getActiveSheet().getRange('A1').setValue('=SUM(1,2)')
  })
  for (const [language, pack] of [
    ['Français', french],
    ['Čeština', english],
    ['English', english],
  ] as const) {
    await page.locator('#language-button').click()
    await page.getByRole('menuitemradio', { name: language, exact: true }).click()
    await frame.locator('body').evaluate(() => {
      const api = (
        window as unknown as Window & {
          __gladofficeDebug: {
            univerAPI: {
              getActiveWorkbook(): {
                getActiveSheet(): { getRange(a1: string): { activate(): void } }
              }
            }
          }
        }
      ).__gladofficeDebug.univerAPI
      api.getActiveWorkbook().getActiveSheet().getRange('A1').activate()
    })
    await expect(frame.locator('#univer-container input').first()).toHaveValue('A1')
    await frame.locator('[data-u-comp="formula-bar"] canvas').click()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowLeft')
    await frame.locator('div[style*="rotateZ(90deg)"]').click()
    await expect(
      frame
        .getByText(pack['sheets-formula'].functionList.SUM.functionParameter.number2.detail, {
          exact: false,
        })
        .first(),
    ).toBeVisible()
    await frame.locator('div[style*="rotateZ(-90deg)"]').click()
    await frame.locator('#univer-container [contenteditable="true"]').first().focus()
    await page.keyboard.press('Escape')
  }
})
