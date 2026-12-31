// SPDX-License-Identifier: Apache-2.0
// Prints every interface dictionary as JSON for the overflow walk (docs/testing/overflow.md):
// file → language → key → text. Run by Bun, which imports the TypeScript as it is.
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
type Texts = Record<string, string>

/** nested tables (the assistant's presets) as one level, their path joined with U+0001 */
function flat(value: unknown, at = '', out: Texts = {}): Texts {
  if (typeof value === 'string') out[at] = value
  else if (value && typeof value === 'object')
    for (const [key, inner] of Object.entries(value))
      flat(inner, at ? `${at}\u0001${key}` : key, out)
  return out
}

const folders: Record<string, Record<string, Texts>> = {}
const inline: Record<string, { table: string; langs: Record<string, Texts> }> = {}

// one file per language; search synonyms and place names are not interface text
for (const file of globSync('{apps,packages}/*/src/**/fr.ts', { cwd: root }).sort()) {
  if (/node_modules|styles-site|\/aliases\/|-names\//.test(file)) continue
  const folder = dirname(file)
  const langs: Record<string, Texts> = {}
  for (const name of globSync('*.ts', { cwd: join(root, folder) }).sort()) {
    const lang = basename(name, '.ts')
    if (!/^[a-z]{2}(-TW)?$/.test(lang)) continue
    const module = (await import(join(root, folder, name))) as Record<string, unknown>
    langs[lang] = flat(Object.values(module)[0])
  }
  folders[folder] = langs
}

// the English source, where it is not an en.ts beside the others
const english: Record<string, [file: string, name: string]> = {
  'packages/artboard/src/i18n/locales': ['packages/artboard/src/i18n/en.ts', 'en'],
  'packages/music-library/src/i18n': ['packages/music-library/src/strings.ts', 'en'],
  'apps/music/src/i18n': ['apps/music/src/strings.ts', 'en'],
  'apps/code/src/i18n': ['apps/code/src/strings.ts', 'english'],
  'apps/sheets/src/chrome/i18n': ['apps/sheets/src/chrome/strings.ts', 'en'],
  'packages/ai-web/src/agent-attachments-locales': [
    'packages/ai-web/src/agent-attachments-strings.ts',
    'agentAttachmentEnglish',
  ],
  'packages/ai-web/src/agent-panel-locales': [
    'packages/ai-web/src/agent-panel-strings.ts',
    'agentPanelEnglish',
  ],
  'packages/ai-web/src/agent-panel-queue-locales': [
    'packages/ai-web/src/agent-panel-queue-strings.ts',
    'agentPanelQueueEnglish',
  ],
  'packages/ai-web/src/agent-panel-sheets-preset-locales': [
    'packages/ai-web/src/agent-panel-sheets-preset-strings.ts',
    'agentPanelSheetsPresetEnglish',
  ],
  'packages/ai-web/src/agent-panel-pdf-preset-locales': [
    'packages/ai-web/src/agent-panel-pdf-preset-strings.ts',
    'agentPanelPdfPresetEnglish',
  ],
  'packages/ai-web/src/translate-document-locales': [
    'packages/ai-web/src/translate-document-strings.ts',
    'translateDocumentEnglish',
  ],
}
/** English kept with the code that loads later, translated in the same files */
const late: [folder: string, file: string, name: string][] = [
  ['packages/image-editor/src/locales', 'packages/image-editor/src/late/on-use.ts', 'onUse'],
  ['apps/code/src/i18n', 'apps/code/src/shortcut-rows.ts', 'ROW_ENGLISH'],
  ['apps/code/src/i18n', 'apps/code/src/convert/strings.ts', 'CONVERT_ENGLISH'],
  ['apps/svg/src/i18n', 'apps/svg/src/i18n/en-late.ts', 'enLate'],
]
/** some English modules use Vite's import.meta.glob, so only their table is evaluated */
function tableIn(file: string, name: string): Texts {
  const text = readFileSync(join(root, file), 'utf8')
  const start = text.indexOf(`export const ${name} = {`)
  const end = /^\}/m.exec(text.slice(start))
  if (start < 0 || !end) throw new Error(`${file}: no table ${name}`)
  const table = text.slice(text.indexOf('{', start), start + end.index + 1)
  return flat(new Function(`return (${table})`)())
}
for (const [folder, langs] of Object.entries(folders)) {
  if (langs.en) continue
  const source = english[folder]
  if (!source) throw new Error(`${folder}: no English dictionary known; add it to overflow-dump.ts`)
  langs.en = tableIn(...source)
}
for (const [folder, file, name] of late) Object.assign(folders[folder]!.en!, tableIn(file, name))

// small tables that hold every language in one file
const tables: Record<string, string> = {
  'packages/docs-core/src/i18n/strings-paste.ts': 'pasteStrings',
  'packages/ui/src/strings-colours.ts': 'COLOUR_LABELS',
  'packages/ui/src/strings-image-viewer.ts': 'IMAGE_VIEWER_TITLES',
  'packages/ui/src/strings-color-picker.ts': 'LABELS',
}
const temp = mkdtempSync(join(tmpdir(), 'overflow-'))
for (const [file, table] of Object.entries(tables)) {
  let path = join(root, file)
  if (table === 'LABELS') {
    // not exported: read from a copy that exports it, without the imports it does not need
    path = join(temp, basename(file))
    writeFileSync(
      path,
      readFileSync(join(root, file), 'utf8')
        .replace(/^import .*$/gm, '')
        .replace('const LABELS', 'export const LABELS'),
    )
  }
  const module = (await import(path)) as Record<string, Record<string, unknown>>
  inline[file] = {
    table,
    langs: Object.fromEntries(
      Object.entries(module[table]!).map(([lang, value]) => [lang, flat(value)]),
    ),
  }
}
rmSync(temp, { recursive: true })
process.stdout.write(JSON.stringify({ folders, inline }))
