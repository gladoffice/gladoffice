// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { platform } from '@gladoffice/platform'

export type CloseAnswer = 'cancel' | 'discard' | 'save'

/** The shell dialogs; their components show whichever request is pending. */
export const dialogs = $state<{
  close?: { name: string; answer(value: CloseAnswer): void }
  saveReady?: { name: string; start(): void; cancel(): void }
  confirm?: { title: string; message: string; confirm: string; answer(value: boolean): void }
}>({})

/**
 * A modal yes/no question in the shell's own dialog (never a browser `confirm`).
 * The caller supplies already-translated text; a newer question cancels an older one.
 */
export function askConfirm(text: {
  title: string
  message: string
  confirm: string
}): Promise<boolean> {
  dialogs.confirm?.answer(false)
  return new Promise((resolve) => {
    const request = {
      ...text,
      answer(value: boolean) {
        if (dialogs.confirm === request) dialogs.confirm = undefined
        resolve(value)
      },
    }
    dialogs.confirm = request
  })
}

export function askClose(name: string): Promise<CloseAnswer> {
  return new Promise((resolve) => {
    dialogs.close = {
      name,
      answer(value) {
        dialogs.close = undefined
        resolve(value)
      },
    }
  })
}

/**
 * Some browsers need a fresh click before they show a save picker. The dialog's
 * Continue button calls `start` inside that trusted click, before any await.
 */
export function askSaveGesture(file: OfficeFile, saveAs: boolean): Promise<OfficeFile> {
  return askGesture(file.name, () => platform.files.save(file, { saveAs }))
}

/** Ask for a click before an action that opens a save picker after a long wait. */
export function askGesture<T>(name: string, run: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    dialogs.saveReady = {
      name,
      start() {
        dialogs.saveReady = undefined
        run().then(resolve, reject)
      },
      cancel() {
        dialogs.saveReady = undefined
        reject(new DOMException('Save canceled', 'AbortError'))
      },
    }
  })
}
