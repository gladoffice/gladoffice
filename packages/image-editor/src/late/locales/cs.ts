// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Otočit o zadaný úhel',
  rotateAngleField: 'Úhel',
  rotateAngleHint:
    'Kladná hodnota znamená otočení ve směru hodinových ručiček, záporná proti směru.',
  transform: 'Transformovat',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Tažením rohu deformujete, Shift+tažení mění měřítko, tažením uvnitř přesunete',
  textHint: 'Napište text a stiskněte Ctrl+Enter nebo klikněte mimo',
  copyPressKeys: 'Do schránky zde nelze zapisovat. Stiskněte místo toho {keys}.',
  removingBackground: 'Odstraňování pozadí…',
  magneticHint: 'Kliknutím začněte, veďte podél hrany, dvojklikem nebo Enter uzavřete',
  penHint: 'Kliknutím přidáte body, tažením hladké body; kliknutím na první bod cestu uzavřete',
  warpHint: 'Tažením bodu ohnete obrázek; Enter použije, Esc zruší',
  sampleAllLayers: 'Vzorkovat všechny vrstvy',
  swapSides: 'Prohodit šířku a výšku',
  foregroundToTransparent: 'Popředí do průhledné',
  batchFailed: 'Obrázky se nepodařilo exportovat: {error}',
  batchProgress: '{current} z {total}',
} satisfies Record<keyof typeof en, string>
