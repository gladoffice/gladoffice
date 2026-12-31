// SPDX-License-Identifier: Apache-2.0
// The strings of the Translate document dialog (docs/spec/translate-document.md): English here,
// every other language fetched when first needed.
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import type { TextPlace } from '@gladoffice/i18n/translate-texts'

export const translateDocumentEnglish = {
  title: 'Translate document',
  language: 'Translate into',
  result: 'Result',
  copy: 'New copy',
  copyHint: 'The open document stays as it is.',
  copyUnprotected:
    'The copy is not protected: it opens without a password and has no restrictions.',
  replace: 'Replace the text',
  replaceTracked: 'Turn off Track Changes to replace the text.',
  replaceLocked: 'This document cannot be edited.',
  promptHint: 'Your AI tool works on the open document. Make a copy first to keep the original.',
  terms: 'Terms (optional)',
  termsHint: 'One per line: source = translation. A term alone stays as it is.',
  translate: 'Translate',
  cancel: 'Cancel',
  close: 'Close',
  openCopy: 'Open the copy',
  preparing: 'Reading the document…',
  progress: 'Texts translated: {done} of {total}',
  done: 'Texts translated: {count}.',
  nothing: 'There is no text to translate.',
  kept: 'Not translated; the original text stays:',
  compared: 'Not translated, because formulas, filters, lists or PivotTables compare with them:',
  thread: 'Not translated, because these comments are signed by their authors:',
  overflow: 'The text no longer fits in these boxes:',
  notRead: 'Not translated, because their text cannot be read (scans, for example): pages {pages}.',
  controls: 'Some content controls are not translated.',
  labels: 'The categories and series names of some charts are not translated.',
  failed: 'The document could not be translated. Nothing was changed.',
  changed: 'The document was changed meanwhile. Nothing was replaced.',
  onPage: 'Page {page}',
  onSlide: 'Slide {page}',
  text: 'Text',
  table: 'Table',
  header: 'Header',
  footer: 'Footer',
  footnote: 'Footnote',
  endnote: 'Endnote',
  textBox: 'Text box',
  altText: 'Alt text',
  chart: 'Chart',
  diagram: 'SmartArt',
  notes: 'Notes',
  cell: 'Cell',
  sheetName: 'Sheet name',
  comment: 'Comment',
} as const satisfies Record<TextPlace, string> & Record<string, string>

export type TranslateDocumentStrings = { [K in keyof typeof translateDocumentEnglish]: string }

export const { stringsFor, text } = lazyStrings<TranslateDocumentStrings>(
  translateDocumentEnglish,
  import.meta.glob<{ default: TranslateDocumentStrings }>('./translate-document-locales/*.ts'),
)
