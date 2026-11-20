// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Obróć o podany kąt',
  rotateAngleField: 'Kąt',
  rotateAngleHint: 'Dodatni kąt: zgodnie z ruchem wskazówek zegara. Ujemny: w przeciwnym kierunku.',
  transform: 'Przekształć',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Przeciągnij róg, aby zniekształcić, Shift+przeciąganie, aby skalować, przeciągnij wewnątrz, aby przesunąć',
  textHint: 'Wpisz tekst, a potem naciśnij Ctrl+Enter lub kliknij poza polem',
  copyPressKeys: 'Nie można tutaj zapisać do schowka. Naciśnij zamiast tego {keys}.',
  removingBackground: 'Usuwanie tła…',
  magneticHint: 'Kliknij, aby zacząć, prowadź wzdłuż krawędzi; dwukrotne kliknięcie lub Enter kończy',
  penHint: 'Kliknij, aby dodać punkty, przeciągnij dla gładkich; kliknij pierwszy punkt, aby zamknąć',
  warpHint: 'Przeciągnij punkt, aby wygiąć obraz; Enter zatwierdza, Esc anuluje',
  sampleAllLayers: 'Próbkuj wszystkie warstwy',
  swapSides: 'Zamień szerokość i wysokość',
  foregroundToTransparent: 'Pierwszy plan do przezroczystości',
  batchFailed: 'Nie udało się wyeksportować obrazów: {error}',
  batchProgress: '{current} z {total}',
} satisfies Record<keyof typeof en, string>
