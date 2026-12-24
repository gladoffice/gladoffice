// SPDX-License-Identifier: Apache-2.0
import type { SaveFormat } from '@gladoffice/platform'
import {
  FACE_STYLES,
  FONT_EMBED_SCOPES,
  type EmbedFontRow,
  type EmbedStatus,
  type FontEmbedState,
} from '@gladoffice/platform/font-embed'
/** A long serialization can outlive Chromium's transient picker permission. */
export function needsFreshSaveGesture(
  hasNativePicker: boolean,
  activation: { isActive: boolean } | undefined,
): boolean {
  return hasNativePicker && activation?.isActive === false
}

/**
 * Save As asks for a type first when the editor writes more than one format, or a format
 * that embeds fonts (its Embed fonts row; docs/spec/font-embedding.md, 2). An AI's save
 * shows no Embed fonts row: it follows the stored setting.
 */
export function needsSaveFormatChoice(
  saveAs: boolean,
  formats: SaveFormat[] | undefined,
  agent = false,
): boolean {
  if (!saveAs || !formats?.length) return false
  return formats.length > 1 || (!agent && formats.some((format) => format.fonts))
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
      (format.folder === undefined || format.folder === true) &&
      (format.fonts === undefined || format.fonts === true) &&
      (format.project === undefined || format.project === true),
  )
  return valid
    ? value
        .filter((format: SaveFormat) => folders || !format.folder)
        .map(
          ({
            id,
            extensions,
            mimeType,
            notice,
            macros,
            export: copy,
            folder,
            fonts,
            project,
          }: SaveFormat) => ({
            id,
            extensions: [...extensions],
            mimeType,
            ...(notice ? { notice } : {}),
            ...(macros ? { macros } : {}),
            ...(copy ? { export: copy } : {}),
            ...(folder ? { folder } : {}),
            ...(fonts ? { fonts } : {}),
            ...(project ? { project } : {}),
          }),
        )
    : undefined
}

const statuses = new Set<EmbedStatus>([
  'hosted',
  'stored',
  'device',
  'no-access',
  'no-browser-access',
  'metric-only',
  'missing',
])
const styles = new Set<string>(FACE_STYLES)
const family = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 200

/**
 * An editor frame's font embedding answer (docs/spec/font-embedding.md, 2), or undefined
 * when anything in it is malformed.
 */
export function fontEmbedStateFrom(value: unknown): FontEmbedState | undefined {
  const state = value as Partial<FontEmbedState> | undefined
  const setting = state?.setting
  if (!state || !Array.isArray(state.rows) || state.rows.length > 1000 || !setting) return
  if (typeof setting.embed !== 'boolean' || !FONT_EMBED_SCOPES.includes(setting.scope)) return
  const families = setting.families
  if (families !== null && !(Array.isArray(families) && families.every(family))) return
  const rows: EmbedFontRow[] = []
  for (const row of state.rows as Partial<EmbedFontRow>[]) {
    if (!family(row?.family) || !statuses.has(row.status!)) return
    if (!Array.isArray(row.styles) || !row.styles.every((style) => styles.has(style))) return
    rows.push({
      family: row.family,
      status: row.status!,
      selectable: row.selectable === true,
      checked: row.checked === true,
      star: row.star === true,
      styles: [...row.styles],
      ...(family(row.standIn) ? { standIn: row.standIn } : {}),
    })
  }
  return {
    rows,
    setting: {
      embed: setting.embed,
      scope: setting.scope,
      families: families ? [...families] : null,
    },
  }
}
