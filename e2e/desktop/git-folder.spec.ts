// SPDX-License-Identifier: Apache-2.0
// Git folders in the desktop app, through its own UI on a real repository
// (docs/spec/git-folder.md, Turning it on, Saving in a git folder, Version history in a git
// folder; desktop-electron.md, Tests).
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, parse, relative, sep } from 'node:path'
import { expect, test } from '@playwright/test'
import { editor, fileMenuItem } from '../web/helpers'
import { launchApp } from './electron'
import { answerDialogs, homeReady, openText, stubDialogs } from './desktop-helpers'

const git = (folder: string, ...args: string[]) =>
  execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

/** the folder's version subjects, newest first; none before it is a repository */
const subjects = (folder: string) => {
  try {
    return git(folder, 'log', '--format=%s')
  } catch {
    return ''
  }
}

/**
 * A new folder for the test that no dot folder holds: the folder dialog refuses a hidden
 * folder (dialogs.ts, refusedFolder), and a TMPDIR such as ~/.cache/… is one: then the
 * nearest writable folder above the first hidden one is used.
 */
async function visibleTemp(): Promise<string> {
  const real = await realpath(tmpdir())
  const { root } = parse(real)
  const names = relative(root, real).split(sep)
  const hidden = names.findIndex((name) => name.startsWith('.'))
  let base = hidden < 0 ? real : join(root, ...names.slice(0, hidden))
  for (;;) {
    try {
      return await mkdtemp(join(base, 'gladoffice-git-'))
    } catch (error) {
      if (dirname(base) === base) throw error
      base = dirname(base)
    }
  }
}

test('Version history turns on a git folder, Save with note makes a version, and its Preview shows the saved text', async () => {
  const root = await visibleTemp()
  try {
    const folder = join(root, 'project')
    await mkdir(folder)
    // history reuses a repository around the folder (git-folder.md, One repository): inside
    // a checkout, the test would commit into it
    expect(() => git(folder, 'rev-parse', '--show-toplevel'), 'no repository holds it').toThrow()
    const notes = join(folder, 'notes.txt')
    await writeFile(notes, 'first\n')
    const launched = await launchApp()
    try {
      const { app, page } = launched
      await stubDialogs(app)
      await homeReady(page)
      const code = await openText(app, page, notes)
      await expect(code.locator('.cm-content')).toContainText('first')

      // Keep history in a folder… asks for the folder through the system dialog
      const history = page.locator('#version-history-dialog')
      await fileMenuItem(page, /^Version history…/)
      await answerDialogs(app, [folder])
      await history.locator('[data-command="dialog.version-history.git-folder"]').click()
      await expect.poll(() => subjects(folder)).toBe('Save: notes.txt\nStart history')
      expect(git(folder, 'show', 'HEAD:notes.txt')).toBe('first')

      await code.locator('.cm-line').last().click()
      await page.keyboard.press('ControlOrMeta+End')
      await page.keyboard.type('second')
      await fileMenuItem(page, /^Save with note…/)
      const note = page.locator('#confirm-dialog')
      await note.locator('.confirm-field input').fill('Second draft')
      await note.locator('.gladoffice-dialog-primary').click()
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
      expect(await readFile(notes, 'utf8')).toBe('first\nsecond')
      await expect.poll(() => git(folder, 'log', '-1', '--format=%s')).toBe('Second draft')
      expect(git(folder, 'log', '-1', '--format=%b')).toBe('Save: notes.txt')
      expect(git(folder, 'show', 'HEAD:notes.txt')).toBe('first\nsecond')

      // the history lists both versions of the document, newest first with its note
      await fileMenuItem(page, /^Version history…/)
      const rows = history.locator('.version-row')
      await expect(rows).toHaveCount(2)
      await expect(rows.nth(0).locator('.version-message')).toHaveText('Second draft')
      await expect(rows.nth(1).locator('.version-message')).toHaveText('Save: notes.txt')
      await expect(rows.nth(0).locator('input')).toBeChecked()
      // the older version, whose text differs from the tab's and the disk's
      await rows.nth(1).click()
      await expect(rows.nth(1).locator('input')).toBeChecked()
      await history.locator('[data-command="dialog.version-history.preview"]').click()
      await expect(history).toBeHidden()
      await expect(page.locator('.tab')).toHaveCount(2)
      const preview = await editor(page, 'code')
      await expect(preview.locator('.cm-content')).toContainText('first')
      await expect(preview.locator('.cm-content')).not.toContainText('second')
      // Code & Text has no read-only state of its own: the shell makes its editor inert
      await expect(page.locator('.editor-panel:not([hidden]) .editor-page')).toHaveAttribute(
        'inert',
        '',
      )
    } finally {
      await launched.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
