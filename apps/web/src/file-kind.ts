// SPDX-License-Identifier: Apache-2.0
import { isTextFile, type DesignBlank, type EditorKind, type OfficeFile } from '@gladoffice/platform'

export const editorKinds = ['docs', 'sheets', 'slides', 'pdf', 'design', 'code'] as const

/**
 * Home's create cards, in the spec's order. A category is an editor, or an editor
 * opened on a particular blank: Web & App is the design editor on a website canvas.
 */
export const homeCategories: {
  id: EditorKind | 'web'
  kind: EditorKind
  blank?: DesignBlank
}[] = [
  { id: 'docs', kind: 'docs' },
  { id: 'sheets', kind: 'sheets' },
  { id: 'slides', kind: 'slides' },
  { id: 'pdf', kind: 'pdf' },
  { id: 'design', kind: 'design' },
  { id: 'web', kind: 'design', blank: { kind: 'site', width: 1440, height: 1024 } },
  { id: 'code', kind: 'code' },
]
// Display names and actions live in the shell dictionaries under each kind.
export const editors: Record<EditorKind, { extensions: string[] }> = {
  docs: { extensions: ['docx'] },
  // xlsm keeps its macros; xls, xlsb, ods, csv and tsv open as converted workbooks
  sheets: { extensions: ['xlsx', 'xlsm', 'xls', 'xlsb', 'ods', 'csv', 'tsv'] },
  slides: { extensions: ['pptx'] },
  pdf: { extensions: ['pdf'] },
  design: { extensions: ['oab'] },
  // Code & Text also opens any other file whose bytes are text (kindForFile).
  code: {
    extensions: [
      'txt',
      'md',
      'markdown',
      'html',
      'htm',
      'svg',
      'css',
      'js',
      'mjs',
      'cjs',
      'jsx',
      'ts',
      'tsx',
      'json',
      'xml',
      'yaml',
      'yml',
      'py',
      'sh',
      'ini',
      'toml',
      'log',
    ],
  },
}

// Formats that are binary by definition, even when a short sample looks like text.
const binaryExtensions = new Set(
  (
    'zip gz tgz bz2 xz 7z rar exe dll so dylib bin iso dmg msi apk jar class wasm png jpg jpeg ' +
    'gif webp bmp ico tif tiff heic avif psd mp3 wav ogg flac m4a mp4 mov avi mkv webm woff ' +
    'woff2 ttf otf doc ppt odt odp odg epub sqlite db'
  ).split(' '),
)
// MIME types that still deserve a look at the bytes; any other declared type is not text.
const textualMime =
  /^(?:$|text\/|application\/(?:octet-stream|json|xml|javascript|x-sh|x-yaml|toml)$)/

export const supportedExtensions = editorKinds.flatMap((kind) =>
  editors[kind].extensions.map((ext) => `.${ext}`),
)

export function fileKind(name: string, mimeType = ''): EditorKind | undefined {
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  const kind = editorKinds.find((candidate) => editors[candidate].extensions.includes(extension))
  if (kind) return kind
  const mimeKinds: Record<string, EditorKind> = {
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docs',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'sheets',
    'application/vnd.ms-excel.sheet.macroenabled.12': 'sheets',
    'application/vnd.ms-excel': 'sheets',
    'application/vnd.oasis.opendocument.spreadsheet': 'sheets',
    'text/csv': 'sheets',
    'text/tab-separated-values': 'sheets',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'slides',
    'application/pdf': 'pdf',
    'application/vnd.gladoffice.oab+json': 'design',
  }
  const mime = mimeType.toLowerCase()
  return mimeKinds[mime] ?? (mime.startsWith('text/') ? 'code' : undefined)
}

/** The editor for a file, looking at its bytes when the name and type do not say. */
/**
 * Editors that open Markdown, the first being the default (docs/spec/editors.md, Docs ›
 * Markdown): Code & Text edits the source; Docs joins with phase 6b for WYSIWYG
 * editing. With more than one, the tab offers the other and the choice is remembered.
 */
export const markdownEditors: EditorKind[] = ['code']
const MARKDOWN_EDITOR_KEY = 'gladoffice-markdown-editor'

export const isMarkdown = (name: string) => /\.(?:md|markdown)$/i.test(name)

/** the editor a Markdown file opens in: the last one chosen, else the default */
export function markdownEditor(): EditorKind {
  try {
    const chosen = localStorage.getItem(MARKDOWN_EDITOR_KEY) as EditorKind | null
    if (chosen && markdownEditors.includes(chosen)) return chosen
  } catch {
    // storage blocked: the default
  }
  return markdownEditors[0]!
}

export function rememberMarkdownEditor(kind: EditorKind): void {
  try {
    localStorage.setItem(MARKDOWN_EDITOR_KEY, kind)
  } catch {
    // storage blocked: the choice lasts for this tab only
  }
}

export function kindForFile(
  file: Pick<OfficeFile, 'name' | 'mimeType' | 'bytes'>,
): EditorKind | undefined {
  if (isMarkdown(file.name)) return markdownEditor()
  const kind = fileKind(file.name, file.mimeType)
  if (kind) return kind
  const extension = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  if (binaryExtensions.has(extension)) return undefined
  if (!textualMime.test(file.mimeType.toLowerCase())) return undefined
  return isTextFile(file.bytes) ? 'code' : undefined
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function messageForError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function readHashRoute(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#\/?/, '')) || 'home'
  } catch {
    return 'home'
  }
}
