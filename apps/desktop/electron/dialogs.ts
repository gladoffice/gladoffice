// SPDX-License-Identifier: Apache-2.0
// The system dialogs run in the main process, so the addon records what the user picked
// (docs/spec/desktop-file-access.md) and chooses where they start (docs/spec/desktop.md,
// Dialog start folder).
import { join } from 'node:path'
import type { BrowserWindow, Dialog, MessageBoxOptions } from 'electron'
import type { Addon, Confirmation } from './addon'

type Filter = { name: string; extensions: string[] }
type Dialogs = Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>
type Picks = Pick<
  Addon,
  'dialogStart' | 'plainName' | 'folderDialogStart' | 'filesPicked' | 'folderPicked'
>

export function dialogCommands(dialog: Dialogs, addon: Picks, window: () => BrowserWindow) {
  return {
    async pick_open_files(multiple: boolean | null, filters: Filter[]): Promise<string[]> {
      const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
        defaultPath: addon.dialogStart(null, null) ?? undefined,
        properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
        filters,
      })
      if (canceled || !filePaths.length) return []
      addon.filesPicked(filePaths)
      return filePaths
    },

    // the file a Save As started from says only where the dialog starts, never a grant
    async pick_save_file(
      suggestedName: string | null,
      currentPath: string | null,
      filters: Filter[],
    ): Promise<string | null> {
      const start = addon.dialogStart(currentPath, suggestedName)
      const name = suggestedName === null ? null : addon.plainName(suggestedName)
      const defaultPath = start && name ? join(start, name) : (name ?? start ?? undefined)
      const { canceled, filePath } = await dialog.showSaveDialog(window(), {
        defaultPath,
        filters,
        properties: ['showOverwriteConfirmation', 'createDirectory'],
      })
      if (canceled || !filePath) return null
      addon.filesPicked([filePath])
      return filePath
    },

    // without a document the start stays the system's, as for a document folder's Save As
    async pick_folder(currentPath: string | null): Promise<string | null> {
      const start = currentPath === null ? null : addon.folderDialogStart(currentPath)
      const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
        defaultPath: start ?? undefined,
        properties: ['openDirectory', 'createDirectory'],
      })
      const folder = canceled ? undefined : filePaths[0]
      if (!folder) return null
      addon.folderPicked(folder)
      return folder
    },
  }
}

/**
 * The local agents' confirmation before a wider setting is saved (docs/spec/ai-acp.md), its
 * words chosen by the addon in the page's language: only Allow says yes; Escape is Cancel.
 */
export async function confirmAgents(
  dialog: Pick<Dialog, 'showMessageBox'>,
  window: BrowserWindow | null,
  text: Confirmation,
): Promise<boolean> {
  const options: MessageBoxOptions = {
    type: 'question',
    title: text.title,
    message: text.message,
    buttons: [text.allow, text.cancel],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  }
  const { response } = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options)
  return response === 0
}
