// SPDX-License-Identifier: Apache-2.0
import { format, type Params } from '@gladoffice/i18n'
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'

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
  exportEpub: 'Export as EPUB…',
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
  notText: '“{name}” is not a text file, so it cannot be edited here.',
  copyErrorDetails: 'Report on GitHub',
  // where Search commands says a command lives (docs/spec/command-search.md)
  toolbar: 'Toolbar',
  statusBar: 'Status bar',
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
  notInEncoding:
    'Not saved: some characters do not exist in {encoding}. Choose another encoding under Save with encoding.',
  // Save As in another format (data and subtitle conversions)
  convertFailed: 'Not saved as {format}: {reason}',
  convertCsvRecords: 'CSV needs a list of records (an array of objects or of arrays).',
  convertTomlObject: 'TOML needs an object at the top level.',
  convertXmlName: '“{name}” cannot be an XML name.',
  // the Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button)
  shortcuts: 'Keyboard shortcuts',
  scFindNext: 'Find next',
  scFindPrevious: 'Find previous',
  scSelectNext: 'Select the next match',
  scSelectMatches: 'Select every match',
  scUndo: 'Undo',
  scRedo: 'Redo',
  scSelectAll: 'Select all',
  scSelectLine: 'Select the line',
  scMoveLine: 'Move the line up or down',
  scCopyLine: 'Copy the line up or down',
  scDeleteLine: 'Delete the line',
  scAddCursor: 'Add a cursor above or below',
  scIndent: 'Indent or outdent',
  scComment: 'Comment or uncomment',
  scBracket: 'Go to the matching bracket',
  scTabFocus: 'Let Tab move the focus instead of indenting',
  searchCommands: 'Search commands',
  regions: 'Move between the top bar and the editor',
}
export type CodeKey = keyof typeof en
export type CodeStrings = Record<CodeKey, string>

/** The strings for a language, fetched once; English when none are bundled or the fetch fails. */
export const { stringsFor: loadStrings } = lazyStrings<CodeStrings>(
  en,
  import.meta.glob<{ default: CodeStrings }>('./i18n/*.ts'),
)

export function translate(strings: CodeStrings, key: CodeKey, params?: Params): string {
  return format(strings[key] ?? en[key], params)
}

/**
 * Why a data conversion wrote nothing (a `ConvertError` of ./convert/error.ts): Save As's
 * status line and the CLI's `convert` (English) say the same.
 */
export function convertReason(error: unknown, strings: CodeStrings = en): string {
  const { code, params } = error as { code?: string; params?: Record<string, string> }
  if (code === 'csvRecords') return translate(strings, 'convertCsvRecords')
  if (code === 'tomlObject') return translate(strings, 'convertTomlObject')
  if (code === 'xmlName') return translate(strings, 'convertXmlName', params)
  return error instanceof Error ? error.message : String(error)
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
