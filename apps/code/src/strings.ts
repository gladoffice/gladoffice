// SPDX-License-Identifier: Apache-2.0
import { format, type Params } from '@gladoffice/i18n'
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'

// English defines the key set; translations live in ./i18n/<lang>.ts and load on demand.
/** @public tools/i18n-untranslated.mjs reads the first exported object as the English */
export const english = {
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
  invalidBytes:
    'Some bytes are not {encoding} text and show as \uFFFD. The first Save asks where, so the original stays as it is.',
  notInEncoding:
    'Not saved: some characters do not exist in {encoding}. Choose another encoding under Save with encoding.',
  // Save As in another format (data and subtitle conversions)
  convertFailed: 'Not saved as {format}: {reason}',
  // the Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button)
  shortcuts: 'Keyboard shortcuts',
  // the diff view (docs/spec/editors/code-text.md, Compare)
  compareDisk: 'Compare with file on disk…',
  diffDisk: 'File on disk',
  diffVersion: 'Version of {time}',
  diffCurrent: 'Current text',
  diffSame: 'No differences.',
  diffUnchanged: '{count} unchanged lines',
  diffClose: 'Close',
  diskReadFailed: 'Could not read the file on disk: {error}',
  versionReadFailed: 'Could not read this version: {error}',
  aiComparedDisk: 'Compared with the file on disk',
  aiNoDiskFile: 'No file on disk to compare with',
  // the Project panel (docs/spec/editors/code-text.md, Project folder)
  projectPanel: 'Project',
  projectOpenFolder: 'Open folder…',
  projectRefresh: 'Refresh',
  projectReopen: 'Reopen {name}',
  projectNewFile: 'New file…',
  projectRename: 'Rename…',
  projectDelete: 'Delete…',
  projectSave: 'Save',
  projectCloseTab: 'Close {name}',
  projectUnsaved: 'Unsaved changes',
  projectUnsavedFiles: 'Project files with unsaved changes: {count}. Closing loses them.',
  projectNoPicker:
    'This browser cannot open a folder. Use Chrome or Edge, or the GladOffice desktop app.',
  projectEmpty: 'Open a folder to see its files here.',
  projectMoreHidden: '{count} more not shown',
  projectNamePrompt: 'File name',
  projectConfirmDelete: 'Delete “{name}” from the folder? This cannot be undone.',
  projectConfirmClose: '“{name}” has unsaved changes. Close it anyway?',
  projectErrorExists: '“{name}” already exists.',
  projectErrorBadName: '“{name}” is not a usable file name.',
  projectErrorTooLarge: '“{name}” is too large to open here (the limit is 5 MB).',
  projectErrorNotText: '“{name}” is not a text file, so it cannot be edited here.',
  projectErrorMissing: '“{name}” is no longer in the folder.',
  projectErrorOther: 'That did not work: {error}',
  projectChangedOnDisk: '“{name}” was changed on disk by another program since it was opened here.',
}
// The list's row labels are keys too, but their English is in shortcut-rows.ts, which loads with
// the list and the command search: here it would be in Code's first open (build 35 budget).
// English text for those keys at run time comes from `rowLabel` there, never from `en`. The
// same holds for the conversion errors, whose English is in convert/strings.ts (build 36).
export const en = english as typeof english &
  typeof import('./shortcut-rows').ROW_ENGLISH &
  typeof import('./convert/strings').CONVERT_ENGLISH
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
