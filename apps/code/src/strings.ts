// SPDX-License-Identifier: Apache-2.0
import { format, type Params } from '@gladoffice/i18n'

// English defines the key set; translations live in ./i18n/<lang>.ts and load on demand.
export const en = {
  wrap: 'Wrap lines',
  preview: 'Preview',
  find: 'Find',
  syntax: 'Syntax',
  plainText: 'Plain text',
  position: 'Ln {line}, Col {col}',
  print: 'Print…',
  exportWord: 'Export as Word…',
  checkSpelling: 'Check spelling',
  outline: 'Outline',
  noHeadings: 'No headings yet',
  diagram: 'Diagram',
  previewOf: 'Preview of {name}',
  remoteNotLoaded: 'Content from other sites is not loaded in this preview.',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
  editorLabel: 'Text of {name}',
  notText: '“{name}” is not a text file in UTF-8 or UTF-16, so it cannot be edited here.',
  copyErrorDetails: 'Copy error details',
}
export type CodeKey = keyof typeof en
export type CodeStrings = Record<CodeKey, string>

const shards = import.meta.glob<{ default: CodeStrings }>('./i18n/*.ts')

/** The strings for a language, falling back to English when none are bundled. */
export async function loadStrings(lang: string): Promise<CodeStrings> {
  const load = shards[`./i18n/${lang}.ts`]
  if (!load) return en
  try {
    return (await load()).default
  } catch {
    return en
  }
}

export function translate(strings: CodeStrings, key: CodeKey, params?: Params): string {
  return format(strings[key] ?? en[key], params)
}
