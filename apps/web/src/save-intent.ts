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

/** The format of a file by its extension (and its form, a folder or a file): the chooser's
 * preselection. */
export function currentSaveFormat(
  formats: SaveFormat[],
  name: string | undefined,
  form?: 'folder',
): SaveFormat | undefined {
  const extension = name?.includes('.') ? name.split('.').pop()!.toLowerCase() : undefined
  if (!extension) return undefined
  const matching = formats.filter((format) => format.extensions.includes(extension))
  // a file opened from a folder starts on its folder type (docs/spec/gladdoc.md, Folder form)
  return matching.find((format) => !!format.folder === (form === 'folder')) ?? matching[0]
}

const token = /^[a-z0-9][a-z0-9+-]{0,15}$/
/** a format id may also name a variant (`gladdoc_folder`) */
const idToken = /^[a-z0-9][a-z0-9+_-]{0,23}$/
const notices = new Set(['macros', 'lossy', 'converter'])
/**
 * An editor frame's format list, or undefined when any entry is malformed. A folder format
 * stays only where the platform can write folders (`folders`; docs/spec/gladdoc.md).
 */
export function saveFormatList(value: unknown, folders = false): SaveFormat[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 32) return undefined
  const valid = value.every(
    (format: Partial<SaveFormat>) =>
      typeof format?.id === 'string' &&
      idToken.test(format.id) &&
      Array.isArray(format.extensions) &&
      format.extensions.length > 0 &&
      format.extensions.every(
        (extension) => typeof extension === 'string' && token.test(extension),
      ) &&
      typeof format.mimeType === 'string' &&
      (format.notice === undefined || notices.has(format.notice)) &&
      (format.macros === undefined || format.macros === true) &&
      (format.export === undefined || format.export === true) &&
      (format.folder === undefined || format.folder === true),
  )
  return valid
    ? value
        .filter((format: SaveFormat) => folders || !format.folder)
        .map(({ id, extensions, mimeType, notice, macros, export: copy, folder }: SaveFormat) => ({
          id,
          extensions: [...extensions],
          mimeType,
          ...(notice ? { notice } : {}),
          ...(macros ? { macros } : {}),
          ...(copy ? { export: copy } : {}),
          ...(folder ? { folder } : {}),
        }))
    : undefined
}
