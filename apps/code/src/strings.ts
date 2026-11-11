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
  // CodeMirror's search and go-to-line panels (searchPhrases)
  searchFind: 'Find',
  searchReplace: 'Replace',
  searchNext: 'Next',
  searchPrevious: 'Previous',
  searchAll: 'All',
  searchMatchCase: 'Match case',
  searchRegexp: 'Regular expression',
  searchByWord: 'Whole word',
  searchReplaceOne: 'Replace',
  searchReplaceAll: 'Replace all',
  searchClose: 'Close',
  searchCurrentMatch: 'current match',
  searchOnLine: 'on line',
  searchReplacedMatches: 'Replaced {count} matches',
  searchReplacedOnLine: 'Replaced the match on line {line}',
  goToLine: 'Go to line',
  goToLineGo: 'Go',
  // the AI's steps as the dock shows them
  aiInsertedLines: 'Inserted {count} line(s) at line {line}',
  aiDeletedLines: 'Deleted {count} line(s) at line {line}',
  aiChangedLines: 'Changed {count} line(s) at line {line}',
  aiTextUnchanged: 'The text was already like that',
  aiEditRejected: 'Text edit rejected',
  aiReadLines: 'Read lines {from}–{to}',
  aiReadPastEnd: 'Read past the end',
  aiRenderedPreview: 'Rendered the preview',
  // the status bar's encoding and line-ending pickers
  encodingPicker: 'Encoding',
  reopenWithEncoding: 'Reopen with encoding',
  saveWithEncoding: 'Save with encoding',
  lineEndingPicker: 'Line endings',
  notInEncoding: 'Some characters do not exist in {encoding}; saved as UTF-8',
  // Save As in another format (data and subtitle conversions)
  convertFailed: 'Not saved as {format}: {reason}',
  convertCsvRecords: 'CSV needs a list of records (an array of objects or of arrays).',
  convertTomlObject: 'TOML needs an object at the top level.',
  convertXmlName: '“{name}” cannot be an XML name.',
}
/** New labels await the separate interface translation step. */
export const englishOnly = {
  exportEpub: 'Export as EPUB…',
} as const
export type CodeKey = keyof typeof en | keyof typeof englishOnly
export type CodeStrings = Record<keyof typeof en, string> & Partial<typeof englishOnly>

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
  const table = strings as Partial<Record<CodeKey, string>>
  return format(
    table[key] ??
      (en as Partial<Record<CodeKey, string>>)[key] ??
      englishOnly[key as keyof typeof englishOnly],
    params,
  )
}

/**
 * CodeMirror's own words in the search and go-to-line panels (`EditorState.phrases`), in
 * the interface language. CodeMirror writes `$` where a number goes.
 */
export function searchPhrases(strings: CodeStrings): Record<string, string> {
  const t = (key: CodeKey, params?: Params) => translate(strings, key, params)
  return {
    Find: t('searchFind'),
    Replace: t('searchReplace'),
    next: t('searchNext'),
    previous: t('searchPrevious'),
    all: t('searchAll'),
    'match case': t('searchMatchCase'),
    regexp: t('searchRegexp'),
    'by word': t('searchByWord'),
    replace: t('searchReplaceOne'),
    'replace all': t('searchReplaceAll'),
    close: t('searchClose'),
    'current match': t('searchCurrentMatch'),
    'on line': t('searchOnLine'),
    'replaced $ matches': t('searchReplacedMatches', { count: '$' }),
    'replaced match on line $': t('searchReplacedOnLine', { line: '$' }),
    'Go to line': t('goToLine'),
    go: t('goToLineGo'),
  }
}
