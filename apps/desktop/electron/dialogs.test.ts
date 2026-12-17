// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { confirmAgents, dialogCommands, refusedFolder } from './dialogs'

const window = {} as BrowserWindow

function setup(picked: { canceled: boolean; filePaths?: string[]; filePath?: string }) {
  const dialog = {
    showOpenDialog: vi.fn(async (_window: unknown, _options: unknown) => ({
      canceled: picked.canceled,
      filePaths: picked.filePaths ?? [],
    })),
    showSaveDialog: vi.fn(async (_window: unknown, _options: unknown) => ({
      canceled: picked.canceled,
      filePath: picked.filePath ?? '',
    })),
    showMessageBox: vi.fn(async (_window: unknown, _options: unknown) => ({ response: 0 })),
  }
  const addon = {
    dialogStart: vi.fn((): string | null => '/home/a/Documents'),
    plainName: vi.fn((name: string) => (/[\\/]/.test(name) ? null : name)),
    folderDialogStart: vi.fn((): string | null => '/home/a/work'),
    filesPicked: vi.fn(),
    folderPicked: vi.fn(),
  }
  // no folder on any runner: macOS has a /home, a link the dialog would resolve
  const folders = { home: '/u/a', refusal: 'Pick a project folder instead' }
  return {
    dialog,
    addon,
    commands: dialogCommands(dialog as never, addon, () => window, folders),
  }
}

describe('the system dialogs', () => {
  it('the open dialog starts where the addon says and grants what was picked', async () => {
    const { dialog, addon, commands } = setup({
      canceled: false,
      filePaths: ['/d/a.docx', '/d/b.md'],
    })
    const filters = [{ name: 'Documents', extensions: ['docx'] }]
    expect(await commands.pick_open_files(true, filters)).toEqual(['/d/a.docx', '/d/b.md'])
    expect(addon.dialogStart).toHaveBeenCalledWith(null, null)
    expect(dialog.showOpenDialog).toHaveBeenCalledWith(window, {
      defaultPath: '/home/a/Documents',
      properties: ['openFile', 'multiSelections'],
      filters,
    })
    expect(addon.filesPicked).toHaveBeenCalledWith(['/d/a.docx', '/d/b.md'])
  })

  it('a cancelled dialog grants nothing', async () => {
    const { addon, commands } = setup({ canceled: true })
    expect(await commands.pick_open_files(false, [])).toEqual([])
    expect(await commands.pick_save_file('a.docx', null, [])).toBeNull()
    expect(await commands.pick_folder(null)).toBeNull()
    expect(addon.filesPicked).not.toHaveBeenCalled()
    expect(addon.folderPicked).not.toHaveBeenCalled()
  })

  it('Save As starts beside the current file with only a plain suggested name', async () => {
    const { dialog, addon, commands } = setup({ canceled: false, filePath: '/d/new.docx' })
    expect(await commands.pick_save_file('new.docx', '/d/old.docx', [])).toBe('/d/new.docx')
    expect(addon.dialogStart).toHaveBeenCalledWith('/d/old.docx', 'new.docx')
    expect(dialog.showSaveDialog.mock.calls[0]![1]).toMatchObject({
      defaultPath: join('/home/a/Documents', 'new.docx'),
    })
    expect(addon.filesPicked).toHaveBeenCalledWith(['/d/new.docx'])

    await commands.pick_save_file('../../etc/passwd', null, [])
    expect(dialog.showSaveDialog.mock.calls[1]![1]).toMatchObject({
      defaultPath: '/home/a/Documents',
    })
    addon.dialogStart.mockReturnValueOnce(null)
    await commands.pick_save_file(null, null, [])
    expect(dialog.showSaveDialog.mock.calls[2]![1]).toMatchObject({ defaultPath: undefined })
  })

  it('the folder dialog starts at the document only when the page names one, and grants the folder', async () => {
    const { dialog, addon, commands } = setup({ canceled: false, filePaths: ['/d/history'] })
    expect(await commands.pick_folder('/home/a/work/x.docx')).toBe('/d/history')
    expect(addon.folderDialogStart).toHaveBeenCalledWith('/home/a/work/x.docx')
    expect(dialog.showOpenDialog.mock.calls[0]![1]).toMatchObject({ defaultPath: '/home/a/work' })
    expect(addon.folderPicked).toHaveBeenCalledWith('/d/history')
    expect(addon.filesPicked).not.toHaveBeenCalled()
    await commands.pick_folder(null)
    expect(addon.folderDialogStart).toHaveBeenCalledTimes(1)
    expect(dialog.showOpenDialog.mock.calls[1]![1]).toMatchObject({ defaultPath: undefined })
  })

  it('a picked folder is refused when it is the root, home or above it, or hidden', async () => {
    for (const folder of [
      '/',
      '/u',
      '/u/a',
      '/u/a/',
      '/u/a/.ssh',
      '/u/a/.config/x',
      '/u/a/Library',
      '/u/a/AppData/Roaming',
    ]) {
      const { dialog, addon, commands } = setup({ canceled: false, filePaths: [folder] })
      expect(await commands.pick_folder(null), folder).toBeNull()
      expect(addon.folderPicked, folder).not.toHaveBeenCalled()
      expect(dialog.showMessageBox, folder).toHaveBeenCalledWith(
        window,
        expect.objectContaining({ message: 'Pick a project folder instead' }),
      )
    }
    for (const folder of ['/u/a/Projects', '/u/a/Projects/site', '/d/history', '/u/ab']) {
      const { addon, commands } = setup({ canceled: false, filePaths: [folder] })
      expect(await commands.pick_folder(null), folder).toBe(folder)
      expect(addon.folderPicked).toHaveBeenCalledWith(folder)
    }
  })

  it('a picked folder is refused on Windows and macOS in any letter case, a drive or share root included', () => {
    const windows = (folder: string) => refusedFolder(folder, 'C:\\Users\\Tom', 'win32')
    for (const folder of [
      'C:\\',
      'd:/',
      '\\\\server\\share',
      '\\\\server\\share\\',
      'C:\\Users',
      'c:\\users\\tom\\',
      'C:/Users/Tom',
      'C:\\USERS\\TOM\\APPDATA\\Roaming\\GladOffice',
      'C:\\Users\\Tom\\.ssh',
    ])
      expect(windows(folder), folder).toBe(true)
    for (const folder of [
      'C:\\Users\\Tom\\Projects',
      'C:\\Users\\Tomas',
      'D:\\Work',
      '\\\\server\\share\\team',
    ])
      expect(windows(folder), folder).toBe(false)
    const mac = (folder: string) => refusedFolder(folder, '/Users/tom', 'darwin')
    for (const folder of ['/', '/users', '/USERS/TOM', '/Users/Tom/library/Caches'])
      expect(mac(folder), folder).toBe(true)
    expect(mac('/Users/tom/Projects')).toBe(false)
    // Linux names are case-sensitive: another letter case is another folder
    expect(refusedFolder('/home/A', '/home/a', 'linux')).toBe(false)
    expect(refusedFolder('/HOME', '/home/a', 'linux')).toBe(false)
  })

  it('a picked folder is granted as the folder it leads to, as checked', async () => {
    // as the dialog resolves it: Windows' temporary folder is an 8.3 short name on CI
    const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'gladoffice-pick-')))
    try {
      const target = join(base, 'project')
      const link = join(base, 'link')
      mkdirSync(target)
      // a junction needs no rights on Windows; elsewhere the type is ignored
      symlinkSync(target, link, 'junction')
      const { addon, commands } = setup({ canceled: false, filePaths: [link] })
      expect(await commands.pick_folder(null)).toBe(target)
      expect(addon.folderPicked).toHaveBeenCalledWith(target)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})

describe("the agents' confirmation", () => {
  const text = { title: 'Local agents', message: 'Allow?', allow: 'Allow', cancel: 'Cancel' }

  it('only Allow says yes, and Cancel is the default and the Escape answer', async () => {
    for (const [response, allowed] of [
      [0, true],
      [1, false],
    ] as const) {
      const dialog = { showMessageBox: vi.fn(async () => ({ response, checkboxChecked: false })) }
      expect(await confirmAgents(dialog, window, text)).toBe(allowed)
      expect(dialog.showMessageBox).toHaveBeenCalledWith(
        window,
        expect.objectContaining({
          buttons: ['Allow', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          message: 'Allow?',
        }),
      )
    }
  })

  it('asks even with no window open', async () => {
    const dialog = { showMessageBox: vi.fn(async () => ({ response: 1, checkboxChecked: false })) }
    expect(await confirmAgents(dialog, null, text)).toBe(false)
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1)
  })
})
