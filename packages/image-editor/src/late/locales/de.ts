// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Drehen mit Winkelangabe',
  rotateAngleField: 'Winkel',
  rotateAngleHint: 'Positive Werte: im Uhrzeigersinn. Negative Werte: gegen den Uhrzeigersinn.',
  transform: 'Transformieren',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Ecke ziehen zum Verzerren, Umschalt+Ziehen zum Skalieren, innen ziehen zum Verschieben',
  textHint: 'Text eingeben, dann Strg+Eingabetaste drücken oder außerhalb klicken',
  copyPressKeys: 'In die Zwischenablage kann hier nicht geschrieben werden. Drücke stattdessen {keys}.',
  removingBackground: 'Hintergrund wird entfernt…',
  magneticHint: 'Klicken zum Starten, an der Kante entlangfahren; Doppelklick oder Eingabetaste schließt',
  penHint: 'Klicken, um Punkte zu setzen; ziehen für weiche Punkte; zum Schließen auf den ersten Punkt klicken',
  warpHint: 'Punkt ziehen, um das Bild zu verbiegen; Eingabetaste wendet an, Esc bricht ab',
  sampleAllLayers: 'Alle Ebenen aufnehmen',
  swapSides: 'Breite und Höhe vertauschen',
  foregroundToTransparent: 'Vordergrund zu Transparent',
  batchFailed: 'Die Bilder konnten nicht exportiert werden: {error}',
  batchProgress: '{current} von {total}',
} satisfies Record<keyof typeof en, string>
