// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WrapStrategy } from '@univerjs/core'
import Chrome from '../src/chrome/Chrome.svelte'
import RibbonItem from '../src/chrome/RibbonItem.svelte'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { t } from '../src/renderer/i18n/locale'
import { parityWorkbook } from './parity-workbook'
import { click, mountChromePart, type Mounted } from './chrome-harness'

const books: ReturnType<typeof parityWorkbook>[] = []
let mounted: Mounted | undefined
function boot() {
  const book = parityWorkbook(
    {
      0: { 0: { f: '=5/4', s: { fs: 11 } }, 1: { v: 'outside', s: { it: 1 } } },
      1: { 0: { v: 1.25, s: { fs: 11 } } },
    },
    true,
    { numberFormats: true },
  )
  books.push(book)
  book.select('A1:A2')
  return book
}
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  books.splice(0).forEach((book) => book.dispose())
  document.body.innerHTML = ''
})

// Resolve the actual cell's xf; unused resources elsewhere in styles.xml do not count.
function savedStyle(saved: Awaited<ReturnType<ReturnType<typeof boot>['save']>>, address = 'A1') {
  const sheet = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
  const styles = new DOMParser().parseFromString(saved.stylesXml, 'application/xml')
  const xf =
    styles.querySelector('cellXfs')!.children[
      Number(sheet.querySelector(`c[r="${address}"]`)!.getAttribute('s'))
    ]!
  return {
    xf,
    font: styles.querySelector('fonts')!.children[Number(xf.getAttribute('fontId'))]!,
    border: styles.querySelector('borders')!.children[Number(xf.getAttribute('borderId'))]!,
    format:
      Number(xf.getAttribute('numFmtId')) < 164
        ? Number(xf.getAttribute('numFmtId'))
        : styles
            .querySelector(`numFmt[numFmtId="${xf.getAttribute('numFmtId')}"]`)
            ?.getAttribute('formatCode'),
  }
}

const styles = (b: ReturnType<typeof boot>) =>
  ['A1', 'A2'].map((address) => b.sheet.getRange(address).getCellStyleData())

async function assertContents(b: ReturnType<typeof boot>) {
  expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
  await vi.waitFor(() =>
    expect(b.workbook.save().sheets['sheet-1']!.cellData?.[0]?.[0]?.v).toBe(1.25),
  )
  const saved = await b.save()
  expect(saved.cells.A1?.formula).toBe('=5/4')
  expect(saved.cells.A2?.value).toBe(1.25)
  expect(saved.cells.B1?.value).toBe('outside')
  expect(savedStyle(saved, 'B1').font.querySelector('i')).not.toBeNull()
  return saved
}

describe('Ribbon text formatting results', () => {
  it.each(['strike', 'underline'] as const)(
    '%s enables the font line, saves it and undoes once',
    async (command) => {
      const b = boot()
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(1.25))
      const before = styles(b)
      handleRibbonCommand(b.ribbon, command)
      for (const style of styles(b)) expect(style?.[command === 'strike' ? 'st' : 'ul']?.s).toBe(1)
      const saved = await assertContents(b)
      for (const address of ['A1', 'A2'])
        expect(
          savedStyle(saved, address).font.querySelector(command === 'strike' ? 'strike' : 'u'),
        ).not.toBeNull()
      await b.univerAPI.undo()
      expect(styles(b)).toEqual(before)
      expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
    },
  )

  it('underline:double toggles values, saves double underline and undoes each press', async () => {
    const b = boot()
    b.sheet.getRange('A1').setValue(1.25)
    const before = styles(b)
    handleRibbonCommand(b.ribbon, 'underline:double')
    const on = styles(b)
    for (const style of on) expect(style?.ul).toEqual({ s: 1, t: 10 })
    const saved = await b.save()
    for (const address of ['A1', 'A2']) {
      expect(savedStyle(saved, address).font.querySelector('u')?.getAttribute('val')).toBe('double')
      expect(saved.cells[address]?.value).toBe(1.25)
    }
    handleRibbonCommand(b.ribbon, 'underline:double')
    for (const style of styles(b)) expect(style?.ul).toBeUndefined()
    await b.univerAPI.undo()
    expect(styles(b)).toEqual(on)
    await b.univerAPI.undo()
    expect(styles(b)).toEqual(before)
    expect(b.sheet.getRange('A1:A2').getValues()).toEqual([[1.25], [1.25]])
  })

  it.each([
    { command: 'strike', key: 'st', xml: 'strike', value: undefined },
    { command: 'underline', key: 'ul', xml: 'u', value: undefined },
  ] as const)(
    '$command toggles selected cells, saves the font and restores both history steps',
    async ({ command, key, xml, value }) => {
      const b = boot()
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(1.25))
      const before = styles(b)
      handleRibbonCommand(b.ribbon, command)
      for (const style of styles(b)) {
        expect(style?.[key]?.s).toBe(1)
        if (value) expect(style?.ul?.t).toBe(10)
      }
      const on = styles(b)
      const saved = await assertContents(b)
      for (const address of ['A1', 'A2']) {
        const node = savedStyle(saved, address).font.querySelector(xml)
        expect(node).not.toBeNull()
        if (value) expect(node?.getAttribute('val')).toBe(value)
      }
      handleRibbonCommand(b.ribbon, command)
      for (const style of styles(b)) expect(style?.[key]?.s ?? 0).toBe(0)
      const cleared = await assertContents(b)
      for (const address of ['A1', 'A2'])
        expect(savedStyle(cleared, address).font.querySelector(xml)).toBeNull()
      await b.univerAPI.undo()
      expect(styles(b)).toEqual(on)
      await b.univerAPI.undo()
      expect(styles(b)).toEqual(before)
      expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
    },
  )

  it.each([{ command: 'underline:double', key: 'ul', xml: 'u', value: 'double' }] as const)(
    '$command toggles selected cells, saves the font and restores both history steps',
    async ({ command, key, xml, value }) => {
      const b = boot()
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(1.25))
      const before = styles(b)
      handleRibbonCommand(b.ribbon, command)
      for (const style of styles(b)) {
        expect(style?.[key]?.s).toBe(1)
        if (value) expect(style?.ul?.t).toBe(10)
      }
      const on = styles(b)
      const saved = await assertContents(b)
      for (const address of ['A1', 'A2']) {
        const node = savedStyle(saved, address).font.querySelector(xml)
        expect(node).not.toBeNull()
        if (value) expect(node?.getAttribute('val')).toBe(value)
      }
      handleRibbonCommand(b.ribbon, command)
      for (const style of styles(b)) expect(style?.[key]?.s ?? 0).toBe(0)
      const cleared = await assertContents(b)
      for (const address of ['A1', 'A2'])
        expect(savedStyle(cleared, address).font.querySelector(xml)).toBeNull()
      await b.univerAPI.undo()
      expect(styles(b)).toEqual(on)
      await b.univerAPI.undo()
      expect(styles(b)).toEqual(before)
      expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
    },
  )

  it.each([
    ['top', 1, 'top'],
    ['middle', 2, 'center'],
    ['bottom', 3, 'bottom'],
  ] as const)(
    'valign:%s aligns the selection, saves vertical alignment and undoes',
    async (value, vt, xml) => {
      const b = boot()
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(1.25))
      const before = styles(b)
      handleRibbonCommand(b.ribbon, `valign:${value}`)
      for (const style of styles(b)) expect(style?.vt).toBe(vt)
      const saved = await assertContents(b)
      for (const address of ['A1', 'A2'])
        expect(
          savedStyle(saved, address).xf.querySelector('alignment')?.getAttribute('vertical'),
        ).toBe(xml)
      await b.univerAPI.undo()
      expect(styles(b)).toEqual(before)
      expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
    },
  )

  it('wrap toggles selected cells, saves wrapText and restores both history steps', async () => {
    const b = boot()
    await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(1.25))
    const before = styles(b)
    handleRibbonCommand(b.ribbon, 'wrap')
    for (const style of styles(b)) expect(style?.tb).toBe(WrapStrategy.WRAP)
    const on = styles(b)
    const saved = await assertContents(b)
    for (const address of ['A1', 'A2'])
      expect(
        savedStyle(saved, address).xf.querySelector('alignment')?.getAttribute('wrapText'),
      ).toBe('1')
    handleRibbonCommand(b.ribbon, 'wrap')
    for (const style of styles(b)) expect(style?.tb).toBe(WrapStrategy.UNSPECIFIED)
    const cleared = await assertContents(b)
    for (const address of ['A1', 'A2'])
      expect(
        savedStyle(cleared, address).xf.querySelector('alignment')?.getAttribute('wrapText') ?? '0',
      ).toBe('0')
    await b.univerAPI.undo()
    expect(styles(b)).toEqual(on)
    await b.univerAPI.undo()
    expect(styles(b)).toEqual(before)
  })

  it.each([
    ['45', 45, 0, 45],
    ['-45', -45, 0, 135],
    ['90', 90, 0, 90],
    ['-90', -90, 0, 180],
    ['0', 0, 0, 0],
    ['vertical', 0, 1, 255],
  ] as const)(
    'rotate:%s changes text rotation, saves OOXML and undoes',
    async (argument, angle, vertical, xml) => {
      const b = boot()
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(1.25))
      handleRibbonCommand(b.ribbon, 'rotate:15')
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getCellStyleData()?.tr?.a).toBe(15))
      const before = styles(b)
      handleRibbonCommand(b.ribbon, `rotate:${argument}`)
      await vi.waitFor(() => {
        for (const style of styles(b))
          expect(style?.tr).toEqual(vertical ? { a: angle, v: vertical } : { a: angle })
      })
      const saved = await assertContents(b)
      for (const address of ['A1', 'A2'])
        expect(
          savedStyle(saved, address).xf.querySelector('alignment')?.getAttribute('textRotation') ??
            '0',
        ).toBe(String(xml))
      await b.univerAPI.undo()
      expect(styles(b)).toEqual(before)
      expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
    },
  )
})

describe('Ribbon formatting widgets reach the workbook', () => {
  it.each([
    ['Number', '0.00', 2],
    ['Percentage', '0.00%', 10],
    ['Time', 'h:mm:ss AM/PM', 'h:mm:ss AM/PM'],
    ['Scientific', '0.00E+00', 11],
    ['Text', '@', 49],
  ] as const)(
    'number-format widget picks %s, saves its numFmt and undoes',
    async (label, pattern, numFmt) => {
      const b = boot()
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(1.25))
      mounted = mountChromePart(
        RibbonItem,
        { item: { kind: 'widget', widget: 'number-format' } },
        {
          actions: { command: (command) => handleRibbonCommand(b.ribbon, command) },
        },
      )
      const before = b.sheet.getRange('A1:A2').getNumberFormats()
      click(mounted.target.querySelector('button')!)
      const option = [...mounted.target.querySelectorAll('[role="option"]')].find(
        (node) => node.textContent?.trim() === label,
      )
      expect(option).toBeDefined()
      click(option!)
      await vi.waitFor(() =>
        expect(b.sheet.getRange('A1:A2').getNumberFormats()).toEqual([[pattern], [pattern]]),
      )
      const saved = await assertContents(b)
      for (const address of ['A1', 'A2']) expect(savedStyle(saved, address).format).toBe(numFmt)
      expect(b.sheet.getRange('B1').getNumberFormat()).toBe('')
      await b.univerAPI.undo()
      expect(b.sheet.getRange('A1:A2').getNumberFormats()).toEqual(before)
      expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
    },
  )

  it('border-color widget supplies the next Borders choice, saves colored edges and undoes', async () => {
    const b = boot()
    await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(1.25))
    const before = styles(b)
    mounted = mountChromePart(
      Chrome,
      {},
      {
        actions: { command: (command) => handleRibbonCommand(b.ribbon, command) },
      },
    )
    click(mounted.target.querySelector('[aria-label="Border Color"]')!)
    // the palette loads on first open
    const swatch = await vi.waitFor(() => {
      flushSync()
      const red = mounted!.target.querySelector('.gcp-standard-row button[title="Red"]')
      expect(red).not.toBeNull()
      return red!
    })
    click(swatch)
    expect(mounted.chrome.colors.border).toBe('#ff0000')
    expect(styles(b)).toEqual(before)
    click(mounted.target.querySelector('[aria-label="Borders"]')!)
    click(
      [...mounted.target.querySelectorAll('[role="option"]')].find(
        (node) => node.textContent?.trim() === t('appBorderAll'),
      )!,
    )
    for (const style of styles(b))
      for (const edge of ['t', 'b', 'l', 'r'] as const)
        expect(style?.bd?.[edge]).toEqual({ s: 1, cl: { rgb: '#ff0000' } })
    const saved = await assertContents(b)
    for (const address of ['A1', 'A2'])
      for (const edge of ['top', 'bottom', 'left', 'right'])
        expect(
          savedStyle(saved, address).border.querySelector(`${edge} color`)?.getAttribute('rgb'),
        ).toBe('FFFF0000')
    await b.univerAPI.undo()
    expect(styles(b)).toEqual(before)
  })
})
