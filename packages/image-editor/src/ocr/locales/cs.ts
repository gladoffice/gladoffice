// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Rozpoznat text (OCR)',
  ocrTitle: 'Rozpoznat text',
  ocrLanguage: 'Jazyk',
  ocrArea: 'Oblast',
  ocrAreaSelection: 'Výběr',
  ocrAreaWhole: 'Celý obrázek',
  ocrRecognise: 'Rozpoznat',
  ocrRecognising: 'Rozpoznávání textu… {percent}',
  ocrResult: 'Rozpoznaný text',
  ocrNothing: 'Nebyl nalezen žádný text.',
  ocrFailed: 'Text se nepodařilo rozpoznat. Zkontrolujte připojení a zkuste to znovu.',
  ocrCopied: 'Zkopírováno',
  ocrAddLayers: 'Přidat jako textové vrstvy',
} satisfies Record<keyof typeof en, string>
