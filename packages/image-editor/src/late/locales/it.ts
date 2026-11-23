// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Ruota di un angolo',
  rotateAngleField: 'Angolo',
  rotateAngleHint: 'Valori positivi: in senso orario. Valori negativi: in senso antiorario.',
  transform: 'Trasforma',
  adjustments: 'Regolazioni',
  imageRotation: 'Rotazione immagine',
  ocrMenu: 'Riconosci il testo (OCR)',
  ocrTitle: 'Riconosci il testo',
  ocrLanguage: 'Lingua',
  ocrArea: 'Area',
  ocrAreaSelection: 'Selezione',
  ocrAreaWhole: 'Intera immagine',
  ocrRecognise: 'Riconosci',
  ocrRecognising: 'Riconoscimento del testo… {percent}',
  ocrResult: 'Testo riconosciuto',
  ocrNothing: 'Nessun testo trovato.',
  ocrFailed: 'Impossibile riconoscere il testo. Controlla la connessione e riprova.',
  ocrCopied: 'Copiato',
  ocrAddLayers: 'Aggiungi come livelli di testo',
  aiFill: 'AI',
  aiFillHint:
    'Rimuove oggetti o imperfezioni con un modello di IA. Il modello viene scaricato al primo utilizzo (circa 14 MB).',
  aiFillHintInApp: 'Rimuove oggetti o imperfezioni con un modello di IA.',
  searchCommands: 'Cerca comandi',
  regions: 'Sposta il focus tra la barra superiore e l’editor',
} satisfies Record<keyof typeof en, string>
