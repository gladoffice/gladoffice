// SPDX-License-Identifier: Apache-2.0
// The quick bar (docs/spec/desktop.md, Quick bar and file manager menus; desktop-electron.md,
// The quick bar window): a `gladoffice --quickbar <file>` launch opens the bar alone, converts
// the file beside its source and lists the result with Open and Show in folder.
import { copyFile, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp } from './electron'

const fixtures = resolve(__dirname, '../fixtures/conversion-matrix')
// no session bus: the shortcut portal's question and Show in folder's file manager would
// appear on the desktop of the person at the machine
const NO_SESSION_BUS = { DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent' }

for (const [source, entry, result, magic] of [
  ['matrix.docx', 'convert:pdf', 'matrix.pdf', '%PDF-'],
  ['pic.png', 'convert:webp', 'pic.webp', 'RIFF'],
] as const) {
  test(`a quick bar launch converts ${source} beside its source and lists Open and Show in folder`, async () => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'gladoffice-quickbar-')))
    await copyFile(join(fixtures, source), join(folder, source))
    const launched = await launchApp(
      [],
      ['--quickbar', join(folder, source)],
      undefined,
      NO_SESSION_BUS,
    )
    try {
      const { app, page: bar } = launched
      await expect(bar).toHaveURL(/\/quickbar\.html$/)
      // the bar alone: no main window until an entry needs it
      expect(app.windows()).toHaveLength(1)
      await expect(bar.locator('[data-quickbar-files]')).toHaveText(source)
      await app.evaluate(({ shell }) => {
        const shown: string[] = []
        ;(globalThis as { e2eShown?: string[] }).e2eShown = shown
        shell.showItemInFolder = (path: string) => void shown.push(path)
      })

      await bar.locator(`[data-quickbar-entry="${entry}"]`).click()
      const row = bar.locator('[data-quickbar-results] li').filter({ hasText: result })
      await expect(row).toBeVisible({ timeout: 120_000 })
      const written = await readFile(join(folder, result))
      expect(written.subarray(0, magic.length).toString('latin1')).toBe(magic)

      await row.getByRole('button', { name: 'Show in folder' }).click()
      await expect
        .poll(() => app.evaluate(() => (globalThis as { e2eShown?: string[] }).e2eShown))
        .toEqual([join(folder, result)])
      const opened = app.waitForEvent('window')
      await row.getByRole('button', { name: 'Open', exact: true }).click()
      const main = await opened
      await expect(main.locator('.tab[aria-selected="true"]')).toContainText(
        result.replace(/\.\w+$/, ''),
      )
    } finally {
      await launched.close()
      await rm(folder, { recursive: true, force: true })
    }
  })
}
