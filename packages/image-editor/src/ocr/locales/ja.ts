// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Recognise text (OCR)',
  ocrTitle: 'Recognise text',
  ocrLanguage: 'Language',
  ocrArea: 'Area',
  ocrAreaSelection: 'Selection',
  ocrAreaWhole: 'Whole image',
  ocrRecognise: 'Recognise',
  ocrRecognising: 'Recognising text… {percent}',
  ocrResult: 'Recognised text',
  ocrNothing: 'No text was found.',
  ocrFailed: 'The text could not be recognised. Check the connection and try again.',
  ocrCopied: 'Copied',
  ocrAddLayers: 'Add as text layers',
} satisfies Record<keyof typeof en, string>
