// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Otočit o zadaný úhel',
  rotateAngleField: 'Úhel',
  rotateAngleHint:
    'Kladná hodnota znamená otočení ve směru hodinových ručiček, záporná proti směru.',
  transform: 'Transformovat',
  adjustments: 'Úpravy',
  imageRotation: 'Otočení obrázku',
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
  aiFill: 'AI',
  aiFillHint:
    'Pomocí modelu AI odstraňte z obrázku nežádoucí objekt nebo vadu. Při prvním použití se model stáhne (asi 14 MB).',
  aiFillHintInApp: 'Pomocí modelu AI odstraňte z obrázku nežádoucí objekt nebo vadu.',
  searchCommands: 'Hledat příkazy',
  regions: 'Přepnout mezi horní lištou a editorem',
  fontOnDevice: 'V tomto zařízení',
  fontGladOffice: 'Písma GladOffice',
  fontInDocument: 'V tomto dokumentu',
  fontShowAll: 'Zobrazit všechna písma v tomto zařízení',
  fontUnavailable: 'V tomto zařízení není k dispozici',
  fontSearch: 'Hledat v písmech ({count})…',
  fontNoMatch: 'Žádné písmo neodpovídá hledání',
} satisfies Record<keyof typeof en, string>
