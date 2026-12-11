// SPDX-License-Identifier: Apache-2.0
// Closing the window (docs/spec/desktop-electron.md, Main process › Close guard, Unsaved
// changes on close, Tests; git-folder.md, Saving): unsaved tabs ask Save, Discard changes or
// Cancel first, and a close asked for while a save's version is still being made waits for
// it, the version holding what the save wrote.
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { editor, fileMenuItem } from '../web/helpers'
import { launchApp } from './electron'
import { answerDialogs, homeReady, invoke, stubDialogs } from './desktop-helpers'

const git = (folder: string, ...args: string[]) =>
  execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' }).trim()

/** `file` opened from Home through the stubbed open dialog, in Code & Text */
async function openText(app: ElectronApplication, page: Page, file: string) {
  await answerDialogs(app, [file])
  const home = page.getByRole('button', { name: 'Open or drop a file', exact: false })
  if (await home.isVisible()) await home.click()
  else await fileMenuItem(page, /^Open…/)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(basename(file, '.txt'))
  return editor(page, 'code')
}

const windowCount = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)

/** the system's close, as its window button asks for it */
const closeWindow = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())

/** `file` opened and edited: its tab has unsaved changes */
async function editText(app: ElectronApplication, page: Page, file: string, text: string) {
  const code = await openText(app, page, file)
  await code.locator('.cm-line').last().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
  await expect(page.locator('.tab.is-dirty', { hasText: basename(file) })).toHaveCount(1)
}

/** the unsaved-changes question, about `name`, answered with `button` */
async function answerClose(page: Page, name: string, button: string) {
  const question = page.locator('#close-dialog')
  await expect(question).toBeVisible()
  await expect(question.locator('#close-message')).toContainText(name)
  await question.getByRole('button', { name: button, exact: true }).click()
}

test('closing with unsaved changes asks: Save writes the file and closes, Discard changes closes without bringing the tab back', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gladoffice-close-'))
  const kept = join(root, 'kept.txt')
  const dropped = join(root, 'dropped.txt')
  await writeFile(kept, 'kept')
  await writeFile(dropped, 'dropped')
  const launched = await launchApp()
  try {
    const { app, page } = launched
    await stubDialogs(app)
    await homeReady(page)
    await editText(app, page, kept, ' and saved')
    await editText(app, page, dropped, ' and discarded')

    const exited = new Promise((done) => app.process().once('exit', done))
    await closeWindow(app)
    await answerClose(page, 'kept.txt', 'Save')
    await answerClose(page, 'dropped.txt', 'Discard changes')
    await exited
    expect(await readFile(kept, 'utf8')).toBe('kept and saved')
    expect(await readFile(dropped, 'utf8')).toBe('dropped')

    // the next start brings neither tab back, and offers no unsaved work
    const next = await launchApp([], [], launched.userData)
    try {
      await homeReady(next.page)
      await next.page.waitForTimeout(2_000)
      await expect(next.page.locator('.tab', { hasText: /kept|dropped/ })).toHaveCount(0)
      await expect(next.page.locator('#notices')).not.toContainText('Unsaved work')
    } finally {
      await next.close()
    }
  } finally {
    await launched.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('Cancel in the unsaved-changes question keeps the window and its changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gladoffice-close-'))
  const notes = join(root, 'notes.txt')
  await writeFile(notes, 'first')
  const launched = await launchApp()
  try {
    const { app, page } = launched
    await stubDialogs(app)
    await homeReady(page)
    await editText(app, page, notes, ' second')
    // asked again on a later close: the first Cancel did not use the guard up
    for (let round = 0; round < 2; round++) {
      await closeWindow(app)
      await answerClose(page, 'notes.txt', 'Cancel')
      await expect(page.locator('#close-dialog')).toBeHidden()
      await page.waitForTimeout(1_000)
      expect(await windowCount(app)).toBe(1)
      await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
    }
    expect(await readFile(notes, 'utf8')).toBe('first')
  } finally {
    await launched.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('a pending git version is made before the window closes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gladoffice-close-'))
  const folder = join(root, 'history')
  await mkdir(folder)
  const notes = join(folder, 'notes.txt')
  await writeFile(notes, 'first\n')
  const launched = await launchApp()
  try {
    const { app, page } = launched
    await stubDialogs(app)
    await homeReady(page)
    const code = await openText(app, page, notes)
    await expect(code.locator('.cm-content')).toContainText('first')
    // history on for the folder, as Version history's Keep history in a folder… does
    await answerDialogs(app, [folder])
    expect(await invoke(page, 'pick_folder', { currentPath: notes })).toEqual({ ok: folder })
    expect(await invoke(page, 'git_folder_enable', { folder, document: notes })).not.toHaveProperty(
      'error',
    )
    expect(git(folder, 'log', '--format=%s')).toBe('Start history')

    // the version a save starts waits in the main process until the test lets it go
    await app.evaluate(({ ipcMain }) => {
      type Serve = (event: unknown, command: unknown, ...rest: unknown[]) => unknown
      // Electron keeps ipcMain.handle's handlers in this map; the gate's stays the one called
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Serve> })
        ._invokeHandlers
      const serve = handlers.get('gladoffice:invoke')!
      const held = { started: 0, release: () => {} }
      const gate = new Promise<void>((done) => (held.release = done))
      ;(globalThis as { e2eCommit?: typeof held }).e2eCommit = held
      handlers.set('gladoffice:invoke', async (event, command, ...rest) => {
        if (command === 'git_commit') {
          held.started++
          await gate
        }
        return serve(event, command, ...rest)
      })
    })
    await code.locator('.cm-line').last().click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('second')
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
    expect(await readFile(notes, 'utf8')).toBe('first\nsecond')
    await expect
      .poll(() =>
        app.evaluate(() => (globalThis as { e2eCommit?: { started: number } }).e2eCommit!.started),
      )
      .toBe(1)

    // held while the version is under way, then closed by the page once it is made
    const exited = new Promise((done) => app.process().once('exit', done))
    await closeWindow(app)
    await page.waitForTimeout(1_500)
    expect(await windowCount(app)).toBe(1)
    await app.evaluate(() =>
      (globalThis as { e2eCommit?: { release(): void } }).e2eCommit!.release(),
    )
    await exited
    expect(git(folder, 'log', '--format=%s').split('\n')).toHaveLength(2)
    expect(git(folder, 'show', 'HEAD:notes.txt')).toBe('first\nsecond')
  } finally {
    await launched.close()
    await rm(root, { recursive: true, force: true })
  }
})
