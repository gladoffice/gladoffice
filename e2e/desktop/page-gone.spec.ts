// SPDX-License-Identifier: Apache-2.0
// A page whose process died (docs/spec/desktop-electron.md, IPC calls). Playwright's page is of
// no use once its process has crashed, so the new page is read through the main process.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication } from '@playwright/test'
import { recoveryBytes } from '../web/helpers'
import { launchAgain, launchApp, lettingGo } from './electron'
import { answerDialogs, dialogsAsked, editText, homeReady, stubDialogs } from './desktop-helpers'

/** the page's process ends as in a crash; answered once the main process has seen it */
const crash = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0]!
    return new Promise<void>((gone) => {
      webContents.once('render-process-gone', () => gone())
      webContents.forcefullyCrashRenderer()
    })
  })

/** the open tabs' names, and whether each has unsaved changes; none while the page loads */
const tabs = (app: ElectronApplication) =>
  app.evaluate(async ({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents
    if (!contents || contents.isCrashed() || contents.isLoadingMainFrame()) return null
    return contents.executeJavaScript(
      `[...document.querySelectorAll('.tab')].map((tab) => tab.textContent.trim() + (tab.classList.contains('is-dirty') ? ' (unsaved)' : ''))`,
    ) as Promise<string[]>
  })

const homeShown = (app: ElectronApplication) =>
  app.evaluate(async ({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents
    if (!contents || contents.isCrashed() || contents.isLoadingMainFrame()) return false
    return contents.executeJavaScript(
      `!!document.querySelector('.create-card.image')`,
    ) as Promise<boolean>
  })

test('a page whose process died opens again with its unsaved tab, and a file opened meanwhile opens too', () =>
  lettingGo('Target crashed', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'gladoffice-page-gone-'))
    const notes = join(folder, 'notes.txt')
    const later = join(folder, 'later.txt')
    await writeFile(notes, 'first')
    await writeFile(later, 'opened while no page was there')
    const launched = await launchApp()
    const { app, page } = launched
    try {
      await stubDialogs(app)
      await homeReady(page)
      await editText(app, page, notes, ' second')
      const copy = async () =>
        new TextDecoder().decode((await recoveryBytes(page, 'notes.txt')) ?? undefined)
      await expect.poll(copy, { timeout: 60_000 }).toContain('first second')

      await crash(app)
      expect(await launchAgain(launched, [later])).toBe(0)
      await expect
        .poll(() => tabs(app), { timeout: 60_000 })
        .toEqual(
          expect.arrayContaining([
            expect.stringMatching(/notes.*\(unsaved\)/s),
            expect.stringContaining('later'),
          ]),
        )
      const messages = (await dialogsAsked(app)).filter(({ kind }) => kind === 'message')
      expect(messages, 'one crash asks nothing').toEqual([])
    } finally {
      await launched.close()
      await rm(folder, { recursive: true, force: true })
    }
  }))

test('a page that dies again and again asks: Try again opens it, Close ends the app', () =>
  lettingGo('Target crashed', async () => {
    const launched = await launchApp()
    const { app, page } = launched
    const asked = async () => (await dialogsAsked(app)).map(({ buttons }) => buttons)
    const shown = () => expect.poll(() => homeShown(app), { timeout: 60_000 }).toBe(true)
    try {
      await stubDialogs(app)
      await homeReady(page)
      for (const crashes of [1, 2]) {
        await crash(app)
        await shown()
        expect(await asked(), `after ${crashes}`).toEqual([])
      }
      await answerDialogs(app, 0)
      await crash(app)
      await shown()
      expect(await asked()).toEqual([['Try again', 'Close']])

      for (const crashes of [4, 5]) {
        await crash(app)
        await shown()
        expect(await asked(), `after ${crashes}`).toHaveLength(1)
      }
      const exited = new Promise((done) => app.process().once('exit', done))
      await answerDialogs(app, 1)
      await crash(app).catch(() => undefined)
      await exited
    } finally {
      await launched.close()
    }
  }))
