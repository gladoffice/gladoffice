// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Obróć o podany kąt',
  rotateAngleField: 'Kąt',
  rotateAngleHint: 'Dodatni kąt: zgodnie z ruchem wskazówek zegara. Ujemny: w przeciwnym kierunku.',
  transform: 'Przekształć',
  adjustments: 'Korekty',
  imageRotation: 'Obrót obrazu',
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
  aiFill: 'AI',
  aiFillHint:
    'Usuń obiekt lub drobną niedoskonałość obrazu za pomocą modelu AI. Przy pierwszym użyciu model zostanie pobrany (około 14 MB).',
  aiFillHintInApp: 'Usuń obiekt lub drobną niedoskonałość obrazu za pomocą modelu AI.',
  searchCommands: 'Szukaj poleceń',
  regions: 'Przełącz się między górnym paskiem a edytorem',
} satisfies Record<keyof typeof en, string>
