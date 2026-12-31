// SPDX-License-Identifier: Apache-2.0
import { defineStrings } from '@gladoffice/i18n'
import { zh } from './accessibility/zh'
import { zhTW } from './accessibility/zh-TW'

const en = {
  title: 'Accessibility',
  none: 'Nothing found.',
  missing_alt_text: 'No alternative text',
  empty_heading: 'Heading without text',
  heading_skip: 'Skipped heading level',
  fake_heading: 'Text that only looks like a heading',
  table_header: 'Table without a header row',
  low_contrast: 'Text hard to read on its background',
  link_text: 'Link that does not say where it leads',
  no_language: 'The document has no language',
  no_title: 'The document has no title',
  picture: 'Picture',
  altText: 'What it shows',
  save: 'Save',
  decorative: 'Decorative',
  makeParagraph: 'Make it a paragraph',
  makeHeading: 'Make it Heading {level}',
  repeatRow: 'Repeat the first row on every page',
  setLanguage: 'Set to {language}',
  setTitle: 'Use “{title}”',
}

/** The Check Accessibility panel's texts, loaded with it (docs/spec/document-accessibility.md). */
export const accessibilityStrings = defineStrings({
  zh,
  'zh-TW': zhTW,
  en,
  ja: en,
  ko: en,
  fr: en,
  de: en,
  es: en,
  th: en,
  id: en,
  ru: en,
  ar: en,
  pt: en,
  it: en,
  pl: en,
  cs: en,
  nl: en,
  ms: en,
  he: en,
  hi: en,
  vi: en,
})
