// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { printedSheets } from '../src/exports/office'
import { CliError } from '../src/result'
import { tempDir } from './helpers'

const CHARTS = resolve(__dirname, '../../../fixtures/sheets/21-charts-combo-chartsheet.xlsx')

// Data, Daily and "Chart sheet" (a chart sheet), with Data hidden
async function hiddenAndChartSheets(): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(CHARTS))
  const workbook = await zip.file('xl/workbook.xml')!.async('string')
  const hidden = workbook.replace('<sheet name="Data"', '<sheet name="Data" state="hidden"')
  expect(hidden).not.toBe(workbook)
  zip.file('xl/workbook.xml', hidden)
  const path = join(tempDir(), 'hidden.xlsx')
  writeFileSync(path, await zip.generateAsync({ type: 'uint8array' }))
  return path
}

it('a workbook PDF holds every visible sheet in tab order: no hidden sheet and no chart sheet', async () => {
  const book = await hiddenAndChartSheets()
  expect(await printedSheets(book, undefined)).toEqual(['Daily'])
}, 60_000)

it('--sheet prints that sheet alone, a hidden one too, and a name the workbook does not have is sheet_not_found', async () => {
  const book = await hiddenAndChartSheets()
  expect(await printedSheets(book, 'Data')).toEqual(['Data'])
  const error = await printedSheets(book, 'Nope').catch((e: unknown) => e)
  expect(error).toBeInstanceOf(CliError)
  expect((error as CliError).code).toBe('sheet_not_found')
  expect((error as CliError).detail).toMatchObject({ sheets: ['Data', 'Daily', 'Chart sheet'] })
}, 60_000)
