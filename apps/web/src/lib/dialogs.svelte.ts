// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { platform } from '@gladoffice/platform'

export type CloseAnswer = 'cancel' | 'discard' | 'save'

/** The two shell dialogs; their components show whichever request is pending. */
export const dialogs = $state<{
  close?: { name: string; answer(value: CloseAnswer): void }
  saveReady?: { name: string; start(): void; cancel(): void }
}>({})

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
