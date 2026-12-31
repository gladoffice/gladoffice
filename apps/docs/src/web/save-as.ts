// SPDX-License-Identifier: Apache-2.0
// Save As › Save as type (docs/spec/docs-format-entry.md): the formats Docs writes. Apart from
// their encoders (save-encode.ts), which load with the first Save As, as the editor lists the types
// when it opens.
import type { EditorContext, SaveFormat } from '@gladoffice/platform'
import { hasLegacyMacros, withMacrosCaution } from '@gladoffice/platform/compound-file'
import type { DocsExportFormat } from '../renderer/file-export'
import { docsMimeType, isDocsLegacy, type DocsFormat, type DocsLegacyFormat } from './docs-formats'

const extensions: Record<DocsFormat, string[]> = {
  docx: ['docx'],
  docm: ['docm'],
  dotx: ['dotx'],
  dotm: ['dotm'],
  doc: ['doc'],
  odt: ['odt'],
  rtf: ['rtf'],
  gladdoc: ['gladdoc'],
  txt: ['txt'],
  md: ['md', 'markdown'],
  html: ['html', 'htm'],
}
const order: DocsFormat[] = [
  'docx',
  'docm',
  'dotx',
  'dotm',
  'gladdoc',
  'doc',
  'odt',
  'rtf',
  'txt',
  'md',
  'html',
]
/** Save as type's folder form of `.gladdoc`, encoded as `gladdoc` (docs/spec/gladdoc.md) */
export const GLADDOC_FOLDER = 'gladdoc_folder'
const textFormats = new Set<DocsFormat>(['txt', 'md', 'html'])
export const macroFormats = new Set<DocsFormat>(['docm', 'dotm'])
/** the formats that carry embedded fonts (docs/spec/font-embedding.md, 2) */
export const fontFormats = new Set<DocsFormat>(['docx', 'docm', 'dotx', 'dotm', 'gladdoc'])

/**
 * A doc's VBA project never reaches the converter's docx, so its first Save is a Save As and
 * every type says the macros go (docs/spec/conversions.md, 11, A legacy file with macros).
 * `lost`: opening it already lost something, which the file still has until it is saved over.
 */
export function legacyMacrosFirst(context: EditorContext, source: DocsFormat, lost = false) {
  const found = !!context.file && isDocsLegacy(source) && hasLegacyMacros(context.file.bytes)
  if (found || lost) context.onSaveAsFirst?.()
  return found
}

/**
 * The Save As list of a document in `source`: the four Word families and `.gladdoc` (a
 * file, and a folder where the shell can write one: docs/spec/gladdoc.md) always, the
 * converter formats while the converter can write them, and the text formats, which
 * are copies unless they are the source's own.
 */
export function docsSaveFormats(
  source: DocsFormat,
  options: { macros: boolean | 'legacy'; canExport?: (format: DocsLegacyFormat) => boolean },
): SaveFormat[] {
  if (options.macros === 'legacy')
    return withMacrosCaution(docsSaveFormats(source, { ...options, macros: false }))
  return order
    .filter((format) => !isDocsLegacy(format) || format === source || options.canExport?.(format))
    .flatMap((format): SaveFormat[] => {
      const notice =
        format === source && !isDocsLegacy(source)
          ? undefined
          : textFormats.has(format)
            ? 'lossy'
            : isDocsLegacy(format)
              ? 'converter'
              : options.macros && !macroFormats.has(format)
                ? 'macros'
                : undefined
      // a converter or text type drops the macros too: its own notice, then the macros
      // caution (docs/spec/conversions.md, 11)
      const alsoMacros =
        options.macros && (notice === 'lossy' || notice === 'converter') && format !== source
      const entry: SaveFormat = {
        id: format,
        extensions: [...extensions[format]],
        mimeType: docsMimeType(format),
        ...(notice ? { notice } : {}),
        ...(fontFormats.has(format) ? { fonts: true as const } : {}),
        ...(alsoMacros ? { macros: true as const } : {}),
        // a text type cannot hold the whole document: it is written as a copy and the tab
        // keeps its own (docs/spec/shell.md, Save as type › A lossy Save As writes a copy)
        ...(format !== source && textFormats.has(format) ? { export: true as const } : {}),
      }
      // the same package as a folder; the shell offers it only where it can write folders
      return format === 'gladdoc'
        ? [entry, { ...entry, id: GLADDOC_FOLDER, extensions: ['gladdoc'], folder: true }]
        : [entry]
    })
}

/** File › Export's formats beyond Save As (docs/spec/agent-rpc.md, Workspace control). */
export const DOCS_EXPORT_FORMATS: readonly (SaveFormat & { id: DocsExportFormat })[] = [
  { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  // every page as a PNG in a ZIP; one PNG for a one-page document
  { id: 'images', extensions: ['zip', 'png'], mimeType: 'application/zip' },
  // a standalone page that looks like the document (Save As html writes its structure)
  { id: 'html', extensions: ['html'], mimeType: 'text/html' },
  // File › Export › EPUB without a dialog (docs/spec/conversions.md 10.7; option group `epub`)
  { id: 'epub', extensions: ['epub'], mimeType: 'application/epub+zip' },
]

/** The file name in another format: the known document extension is replaced. */
export function savedName(name: string, format: DocsFormat): string {
  return (
    name.replace(/\.(?:docx|docm|dotx|dotm|gladdoc|doc|odt|rtf|txt|md|markdown|html?)$/i, '') +
    `.${extensions[format][0]}`
  )
}
