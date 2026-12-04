// SPDX-License-Identifier: Apache-2.0
/**
 * Document properties › Info (docs/spec/document-info.md, Editors): the words every host's
 * Info section shares, the English source. The hosts name Title, Keywords, Subject, Category
 * and Company themselves.
 */
export const en = {
  authors: 'Authors',
  /** an author row's name field, for a screen reader */
  authorName: 'Name',
  /** an author row's role list, for a screen reader */
  authorRole: 'Role',
  addAuthor: 'Add author',
  /** removes one author row */
  removeAuthor: 'Remove',
  /** what the work is about (Office's "Comments") */
  description: 'Description',
  /** the document's languages, the primary first */
  language: 'Language',
  languageError: 'Use language tags such as en or zh-Hans, separated by commas.',
  /** keywords or language tags over the limits the files keep */
  limitError: 'Use at most 100 entries of up to 4,096 characters each.',
  /** an SPDX license expression */
  license: 'License',
  licenseError: 'Use an SPDX license expression such as CC-BY-4.0 or MIT OR Apache-2.0.',
  /** the terms in words, or their URL */
  licenseText: 'License text',
  /** where the work comes from */
  source: 'Source',
  // the authors' roles (docs/format/README.md, Common metadata)
  roleAuthor: 'Author',
  roleComposer: 'Composer',
  roleLyricist: 'Lyricist',
  roleArranger: 'Arranger',
  roleArtist: 'Artist',
  roleEditor: 'Editor',
  roleTranslator: 'Translator',
  roleIllustrator: 'Illustrator',
}
