// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Rozpoznaj tekst (OCR)',
  ocrTitle: 'Rozpoznaj tekst',
  ocrLanguage: 'Język',
  ocrArea: 'Obszar',
  ocrAreaSelection: 'Zaznaczenie',
  ocrAreaWhole: 'Cały obraz',
  ocrRecognise: 'Rozpoznaj',
  ocrRecognising: 'Rozpoznawanie tekstu… {percent}',
  ocrResult: 'Rozpoznany tekst',
  ocrNothing: 'Nie znaleziono tekstu.',
  ocrFailed: 'Nie udało się rozpoznać tekstu. Sprawdź połączenie i spróbuj ponownie.',
  ocrCopied: 'Skopiowano',
  ocrAddLayers: 'Dodaj jako warstwy tekstowe',
} satisfies Record<keyof typeof en, string>
