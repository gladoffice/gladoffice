// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Ruota di un angolo',
  rotateAngleField: 'Angolo',
  rotateAngleHint: 'Valori positivi: in senso orario. Valori negativi: in senso antiorario.',
  transform: 'Trasforma',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Trascina un angolo per deformare, Maiusc+trascina per ridimensionare, trascina all’interno per spostare',
  textHint: 'Digita, poi premi Ctrl+Invio o fai clic all’esterno',
  copyPressKeys: 'Qui non è possibile scrivere negli appunti. Premi invece {keys}.',
  removingBackground: 'Rimozione dello sfondo…',
  magneticHint: 'Fai clic per iniziare, segui il bordo, doppio clic o Invio per chiudere',
  penHint: 'Fai clic per aggiungere punti, trascina per punti curvi; fai clic sul primo punto per chiudere',
  warpHint: 'Trascina un punto per curvare l’immagine; Invio applica, Esc annulla',
  sampleAllLayers: 'Campiona tutti i livelli',
  swapSides: 'Scambia larghezza e altezza',
  foregroundToTransparent: 'Da primo piano a trasparente',
  batchFailed: 'Impossibile esportare le immagini: {error}',
  batchProgress: '{current} di {total}',
} satisfies Record<keyof typeof en, string>
