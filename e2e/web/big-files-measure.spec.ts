// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import type { Platform } from '@gladoffice/platform'
import { PDFDocument } from 'pdf-lib'
import { createDocument, createPage } from '../../packages/artboard/src/utils/factory'
import { gladBytes } from './glad-file'
import { fallbackFileApis } from './helpers'
import { save } from './offline-saves'
import { pngBytes, stubPrint } from './pdf-acceptance-helpers'
import { independentlyReadPdfText, openPdf } from './pdf-helpers'

test('measure large saves, folder reopen and PDF printing', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium' || process.env.GLADOFFICE_E2E_CPU_THROTTLE !== '1')
  test.setTimeout(15 * 60_000)
  async function time<T>(work: () => Promise<T>) {
    const stop = await page.evaluateHandle(() => {
      const tasks: PerformanceEntry[] = []
      const observer = new PerformanceObserver((list) => tasks.push(...list.getEntries()))
      observer.observe({ type: 'longtask' })
      const start = performance.now()
      return () => {
        tasks.push(...observer.takeRecords())
        observer.disconnect()
        const longestMs = Math.max(0, ...tasks.map((task) => task.duration)) || '<50 ms'
        return { wallMs: Math.round(performance.now() - start), longestMs }
      }
    })
    const result = await work()
    return [await stop.evaluate((end) => end()), result] as const
  }

  await page.goto('/')
  const pages = Array.from({ length: 100 }, () => createPage())
  const zip = [...gladBytes({ ...createDocument({ width: 1280, height: 720 }), pages })]
  const job = await page.evaluateHandle(async (zip) => {
    const links = document.querySelectorAll<HTMLLinkElement>('link[rel=modulepreload]')
    const chunks = await Promise.all([...links].map((link) => import(link.href)))
    const api = chunks.flatMap(Object.values).find((v) => v?.autosave) as Platform
    const root = await navigator.storage.getDirectory()
    const target = await root.getFileHandle('big.bin', { create: true })
    Object.assign(window, { showSaveFilePicker: () => target, showDirectoryPicker: () => root })
    const data = new Uint8Array(350_000_000)
    for (let i = 0; i < data.length; i += 65536) crypto.getRandomValues(data.subarray(i, i + 65536))
    const file = { id: 'big', name: target.name, mimeType: '', bytes: data, lastModified: 0 }
    const book = { ...file, id: 'doc', name: 'book.glad', bytes: new Uint8Array(zip) }
    await api.files.save(book, { saveAs: true, folder: true })
    await api.autosave.put(file)
    return { files: api.files, autosave: api.autosave, file }
  }, zip)
  const [big] = await time(() => job.evaluateHandle((j) => j.files.save(j.file)))
  const stored = await job.evaluateHandle(async (j) => (await j.files.get('big'))!.bytes)
  expect(await stored.evaluate(sameBytes, await job.evaluateHandle((j) => j.file.bytes))).toBe(true)
  expect(await job.evaluate(async (j) => !(await j.autosave.get('big')))).toBe(true)
  const [folder, f] = await time(() => job.evaluateHandle((j) => j.files.get('doc', { ask: true })))
  expect(await job.evaluate((j, doc) => j.files.isUnreadCopy!(doc!), f)).toBe(false)
  expect(await f.evaluate((doc) => [...doc!.bytes])).toEqual(zip)

  const pdf = await PDFDocument.create()
  for (let i = 0; i < 10; i++) {
    const sheet = pdf.addPage([576, 720])
    const png = await pngBytes({ width: 1000, height: 1250, rgba: randomBytes(5_000_000) })
    sheet.drawImage(await pdf.embedPng(png), { width: 480, height: 600 })
    sheet.drawText('Hello', { x: 50, y: 650 })
  }
  const path = info.outputPath('large.pdf')
  writeFileSync(path, await pdf.save())
  await fallbackFileApis(page)
  await stubPrint(page)
  await page.reload()
  const frame = await openPdf(page, path)
  await frame.getByTestId('tab-edit').click()
  await frame.locator('[data-testid^="pdf-editor-run-"]').first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' world')
  await page.keyboard.press('Escape')
  await expect(page.locator('.tab.is-dirty')).toBeVisible()
  const [pdfSave, output] = await time(async () => (await save(page)).path())
  expect(await independentlyReadPdfText(readFileSync(output))).toContain('Hello world')
  await page.keyboard.press('Control+p')
  await frame.getByText('Normal (150 dpi)').waitFor()
  const [print] = await time(async () => {
    await frame.getByTestId('print-submit').click()
    await page.waitForFunction(
      () => (window as unknown as { gladofficePdfPrinted: number }).gladofficePdfPrinted === 1,
    )
  })
  console.log(JSON.stringify({ big, folder, pdfSave, print }))
})
