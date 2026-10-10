// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile, SaveFormat, SaveOptions } from '@gladoffice/platform'
import { platform } from '@gladoffice/platform'

export type CloseAnswer = 'cancel' | 'discard' | 'save'

/** The two shell dialogs; their components show whichever request is pending. */
export const dialogs = $state<{
  close?: { name: string; answer(value: CloseAnswer): void }
  saveReady?: { name: string; start(): void; cancel(): void }
  saveFormat?: {
    name: string
    formats: SaveFormat[]
    selected: string
    answer(format: SaveFormat | undefined): void
  }
}>({})

/**
 * Save As › Save as type (docs/spec/shell.md): the type is chosen before the editor
 * serializes. Resolves the chosen format; closing the dialog cancels the save.
 */
export function askSaveFormat(
  name: string,
  formats: SaveFormat[],
  current: SaveFormat | undefined,
): Promise<SaveFormat> {
  return new Promise((resolve, reject) => {
    dialogs.saveFormat = {
      name,
      formats,
      selected: (current ?? formats[0]!).id,
      answer(format) {
        dialogs.saveFormat = undefined
        if (format) resolve(format)
        else reject(new DOMException('Save canceled', 'AbortError'))
      },
    }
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
export function askSaveGesture(file: OfficeFile, options: SaveOptions): Promise<OfficeFile> {
  return askGesture(file.name, () => platform.files.save(file, options))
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
