// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import english from '@univerjs/sheets-formula/locale/en-US'
import french from '@univerjs/sheets-formula/locale/fr-FR'
import { editor, fallbackFileApis } from './helpers'
import { cell } from './sheets-helpers'
import { api, fill, newSheet, select } from './sheets-nightly-helpers'

test.use({ serviceWorkers: 'block', actionTimeout: 30_000 })

test('Insert Function loads descriptions before browsing and applies the formula', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Formulas', exact: true }).click()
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
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Formulas', exact: true }).click()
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
      // the letters typed so far, marked in the first row: on a slow computer a list for S or SU
      // shows before the whole name is typed
      const typed = body.querySelector('ul[data-u-comp="sheets-formula-editor"] li span span')
      if (typed?.textContent !== 'SUM') return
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
    watch.observe(body, { childList: true, characterData: true, subtree: true })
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

/** A cell's formula through the grid's debug API. */
const formula = (frame: FrameLocator, ref: string) =>
  frame.locator('body').evaluate((_, at) => {
    type Sheet = { getRange(a1: string): { getFormula(): string } }
    const { univerAPI } = (
      window as unknown as {
        __gladofficeDebug: {
          univerAPI: { getActiveWorkbook(): { getActiveSheet(): Sheet } }
        }
      }
    ).__gladofficeDebug
    return univerAPI.getActiveWorkbook().getActiveSheet().getRange(at).getFormula()
  }, ref)

test('the Name Box takes a name spelled like a function', async ({ page }) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [[3]])
  const nameBox = frame.locator('#univer-container input').first()
  await expect(nameBox).toHaveValue('A1')
  await nameBox.fill('Rate')
  await nameBox.press('Enter')
  const names = () =>
    api<string[]>(
      frame,
      'return api.getActiveWorkbook().getDefinedNames().map((name) => name.getName())',
    )
  await expect.poll(names).toEqual(['Rate'])
  await api(
    frame,
    "api.getActiveWorkbook().getActiveSheet().getRange('B1').setValue({ f: '=Rate*2' })",
  )
  await expect.poll(() => cell(frame, 'B1')).toBe(6)
})

test('Enter enters the formula while the suggestions show, unless the arrows chose one', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  const rows = frame.locator('ul[data-u-comp="sheets-formula-editor"] li')
  const nameBox = frame.locator('#univer-container input').first()
  const suggest = async (text: string) => {
    await page.keyboard.type(text)
    await expect(rows.first()).toBeVisible()
  }
  // the function's help shows once the caret is between its brackets, a moment after its name
  const accepted = async (name: string) => {
    await expect(rows).toHaveCount(0)
    await expect(frame.getByText(`${name}(`, { exact: false }).first()).toBeVisible()
  }
  await suggest('=TRUE')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(frame, 'A1')).toBe(1)
  await expect(rows).toHaveCount(0)
  await expect(nameBox).toHaveValue('A2')

  // nested, with text after the caret: the formula is entered as it stands
  await page.keyboard.type('(),1)')
  await page.keyboard.press('Home')
  await suggest('=SUM(PI')
  await page.keyboard.press('Enter')
  await expect.poll(() => formula(frame, 'A2')).toBe('=SUM(PI(),1)')
  await expect(nameBox).toHaveValue('A3')

  // the arrows choose a row, the first one too; Enter then accepts it
  await suggest('=SUM(ROUND')
  const second = (await rows.nth(1).locator('span').first().innerText()).trim()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await accepted(second)
  await page.keyboard.type('1.26,1))')
  await page.keyboard.press('Enter')
  await expect.poll(() => formula(frame, 'A3')).toBe(`=SUM(${second}(1.26,1))`)
  await suggest('=SU')
  const first = (await rows.first().locator('span').first().innerText()).trim()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await accepted(first)
  await page.keyboard.type('1,2)')
  await page.keyboard.press('Enter')
  await expect.poll(() => formula(frame, 'A4')).toBe(`=${first}(1,2)`)

  // a choice belongs to its list: after another key the new list has none, and Tab takes its
  // first row
  await suggest('=SU')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('MIFS')
  await expect(rows).toHaveCount(1)
  await page.keyboard.press('Tab')
  await accepted('SUMIFS')
  await page.keyboard.type('A1:A2,A1:A2,1)')
  await page.keyboard.press('Enter')
  await expect.poll(() => formula(frame, 'A5')).toBe('=SUMIFS(A1:A2,A1:A2,1)')
})

test("Enter accepts the first suggestion in a rule's formula field", async ({ page }) => {
  const frame = await newSheet(page)
  const ruleFormula = () =>
    api<string>(
      frame,
      "return api.getActiveWorkbook().getActiveSheet().getRange('A1').getDataValidations()[0]?.rule.formula1",
    )
  await api(
    frame,
    `const range = api.getActiveWorkbook().getActiveSheet().getRange('A1')
     range.setDataValidation(api.newDataValidation().requireFormulaSatisfied('=B1').build())`,
  )
  await expect.poll(ruleFormula).toBe('=B1')
  await api(
    frame,
    `const rule = api.getActiveWorkbook().getActiveSheet().getRange('A1').getDataValidations()[0].rule
     api.executeCommand('data-validation.operation.open-validation-panel', { ruleId: rule.uid })`,
  )
  // the panel's fields are canvases: the range's, then the formula's
  const field = frame.locator('[data-u-comp="data-validation-detail"] canvas').last()
  await field.click()
  await page.keyboard.press('End')
  await page.keyboard.type('+SU')
  const rows = frame.locator('ul[data-u-comp="sheets-formula-editor"] li')
  await expect(rows.first()).toBeVisible()
  await expect(
    rows.filter({ hasText: english['sheets-formula'].functionList.SUMSQ.abstract }),
  ).toHaveCount(1)
  const first = (await rows.first().locator('span').first().innerText()).trim()
  await page.keyboard.press('Enter')
  await expect(rows).toHaveCount(0)
  // typed right away, without waiting for the caret: it is between the brackets by now
  await page.keyboard.type('1,2)')
  await expect.poll(ruleFormula).toBe(`=B1+${first}(1,2)`)
  // an input method's full-width signs
  await page.keyboard.type('＊（Ａ１＋２）')
  await expect.poll(ruleFormula).toBe(`=B1+${first}(1,2)*(A1+2)`)
})

test('Suggestions in the formula bar, by mouse and during an IME composition', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const rows = frame.locator('ul[data-u-comp="sheets-formula-editor"] li')
  const nameBox = frame.locator('#univer-container input').first()
  const suggest = async (text: string) => {
    await page.keyboard.type(text)
    await expect(rows.first()).toBeVisible()
  }
  await expect(nameBox).toHaveValue('A1')
  await frame.locator('body').evaluate(() => {
    type Book = { insertDefinedName(name: string, ref: string): void }
    const { univerAPI } = (
      window as unknown as {
        __gladofficeDebug: { univerAPI: { getActiveWorkbook(): Book } }
      }
    ).__gladofficeDebug
    univerAPI.getActiveWorkbook().insertDefinedName('Pric', 'Sheet1!$H$1')
  })
  // the formula bar: a defined name the functions PRICE… start with stays the name
  await frame.locator('[data-u-comp="formula-bar"] canvas').click()
  await suggest('=Pric')
  await page.keyboard.press('Enter')
  await expect.poll(() => formula(frame, 'A1')).toBe('=Pric')
  await expect(nameBox).toHaveValue('A2')

  // a click accepts its row
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await suggest('=SUM')
  await rows.first().click()
  await expect(rows).toHaveCount(0)
  await expect(frame.getByText('SUM(', { exact: false }).first()).toBeVisible()
  await page.keyboard.type('1,2)')
  await page.keyboard.press('Enter')
  await expect.poll(() => formula(frame, 'A2')).toBe('=SUM(1,2)')
  await expect(nameBox).toHaveValue('A3')

  // the Enter that ends a composition (key code 229) is the input method's, a row chosen or
  // not; Shift+Enter is not the list's either; Escape closes the list and keeps the text
  await suggest('=TRUE')
  await page.keyboard.press('ArrowDown')
  await frame.locator('body').evaluate((body) => {
    const init = { key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true, bubbles: true }
    body.ownerDocument.activeElement!.dispatchEvent(new KeyboardEvent('keydown', init))
  })
  await page.keyboard.press('Shift+Enter')
  await expect(rows.first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(rows).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect.poll(() => formula(frame, 'A3')).toBe('=TRUE')
  await expect(nameBox).toHaveValue('A4')

  // Ctrl+Enter enters the formula and stays, a row chosen or not
  await suggest('=TRUE')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => formula(frame, 'A4')).toBe('=TRUE')
  await expect(nameBox).toHaveValue('A4')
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

// The stack differs by browser and by what already runs (MAX_DEPTH in formula-guard.ts).
test('a formula 2,500 levels deep is computed, and a deeper one stops no other', async ({
  page,
}) => {
  const frame = await newSheet(page)
  const chain = (terms: number) => `=${Array.from({ length: terms }, () => 'B1').join('+')}`
  await fill(frame, 'A1', [
    [chain(2_500), 1],
    // the longest Excel takes
    [`=${'-'.repeat(8_000)}B1`, null],
    ['=B1*2', null],
  ])
  const values = () => Promise.all(['A1', 'A2', 'A3'].map((at) => cell(frame, at)))
  await expect.poll(values).toEqual([2_500, '#VALUE!', 2])
  await fill(frame, 'B1', [[2]])
  await expect.poll(values).toEqual([5_000, '#VALUE!', 4])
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

test('the formula bar has no scroll bar beside one line or a few', async ({ page }) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [['Item'], ['one\ntwo\nthree\nfour']])
  const bar = frame.locator('[data-u-comp="formula-bar"]')
  /** the formula bar's height, and whether it draws text and a scroll bar at its right edge */
  const drawn = () =>
    bar.evaluate((el) => {
      const canvas = el.querySelector('canvas')!
      const ratio = canvas.width / canvas.getBoundingClientRect().width
      const ctx = canvas.getContext('2d')!
      const inked = (x: number, width: number) => {
        const { data } = ctx.getImageData(x, 0, width, canvas.height)
        return data.some((value, i) => value !== data[i % 4])
      }
      const edge = Math.ceil(8 * ratio)
      return {
        tall: el.getBoundingClientRect().height > 40,
        text: inked(0, canvas.width - edge),
        bar: inked(canvas.width - edge, edge),
      }
    })
  for (const [a1, tall] of [
    ['A1', false],
    ['A2', true],
    ['A1', false],
  ] as const) {
    await select(frame, a1)
    await expect.poll(drawn).toEqual({ tall, text: true, bar: false })
  }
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
