// SPDX-License-Identifier: Apache-2.0
import type { SaveFormat } from '@gladoffice/platform'
/** A long serialization can outlive Chromium's transient picker permission. */
export function needsFreshSaveGesture(
  hasNativePicker: boolean,
  activation: { isActive: boolean } | undefined,
): boolean {
  return hasNativePicker && activation?.isActive === false
}

/** Save As asks for a type first when the editor writes more than one format. */
export function needsSaveFormatChoice(saveAs: boolean, formats: SaveFormat[] | undefined): boolean {
  return saveAs && (formats?.length ?? 0) > 1
}

/** The format of a file by its extension: the chooser's preselection. */
export function currentSaveFormat(
  formats: SaveFormat[],
  name: string | undefined,
): SaveFormat | undefined {
  const extension = name?.includes('.') ? name.split('.').pop()!.toLowerCase() : undefined
  return extension ? formats.find((format) => format.extensions.includes(extension)) : undefined
}

const token = /^[a-z0-9][a-z0-9+-]{0,15}$/
const notices = new Set(['macros', 'lossy', 'converter'])
/** An editor frame's format list, or undefined when any entry is malformed. */
export function saveFormatList(value: unknown): SaveFormat[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 32) return undefined
  const valid = value.every(
    (format: Partial<SaveFormat>) =>
      typeof format?.id === 'string' &&
      token.test(format.id) &&
      Array.isArray(format.extensions) &&
      format.extensions.length > 0 &&
      format.extensions.every(
        (extension) => typeof extension === 'string' && token.test(extension),
      ) &&
      typeof format.mimeType === 'string' &&
      (format.notice === undefined || notices.has(format.notice)) &&
      (format.export === undefined || format.export === true),
  )
  return valid
    ? value.map(({ id, extensions, mimeType, notice, export: copy }: SaveFormat) => ({
        id,
        extensions: [...extensions],
        mimeType,
        ...(notice ? { notice } : {}),
        ...(copy ? { export: copy } : {}),
      }))
    : undefined
}
