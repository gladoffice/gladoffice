// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'

export const editorKinds = ['docs', 'sheets', 'slides', 'markdown', 'html', 'pdf'] as const
// Display names and actions live in the shell dictionaries under each kind.
export const editors: Record<EditorKind, { extensions: string[] }> = {
  docs: { extensions: ['docx'] },
  sheets: { extensions: ['xlsx'] },
  slides: { extensions: ['pptx'] },
  markdown: { extensions: ['md', 'markdown', 'txt'] },
  html: { extensions: ['html', 'htm'] },
  pdf: { extensions: ['pdf'] },
}

export const supportedExtensions = editorKinds.flatMap((kind) =>
  editors[kind].extensions.map((ext) => `.${ext}`),
)

export function fileKind(name: string, mimeType = ''): EditorKind | undefined {
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  if (['xls', 'xlsm', 'csv', 'tsv', 'ods'].includes(extension)) return undefined
  const kind = editorKinds.find((candidate) => editors[candidate].extensions.includes(extension))
  if (kind) return kind
  const mimeKinds: Record<string, EditorKind> = {
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docs',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'sheets',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'slides',
    'application/pdf': 'pdf',
    'text/markdown': 'markdown',
    'text/html': 'html',
    'text/plain': 'markdown',
  }
  return mimeKinds[mimeType.toLowerCase()]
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
