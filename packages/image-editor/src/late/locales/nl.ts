// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Draaien met instelbare hoek',
  rotateAngleField: 'Hoek',
  rotateAngleHint: 'Een positieve waarde draait met de klok mee, een negatieve tegen de klok in.',
  transform: 'Transformeren',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Sleep een hoek om te vervormen, Shift+slepen om te schalen, sleep binnenin om te verplaatsen',
  textHint: 'Typ de tekst en druk op Ctrl+Enter of klik buiten het tekstvak',
  copyPressKeys: 'Er kan hier niet naar het klembord worden geschreven. Druk in plaats daarvan op {keys}.',
  removingBackground: 'Achtergrond verwijderen…',
  magneticHint: 'Klik om te beginnen, volg de rand, dubbelklik of Enter om te sluiten',
  penHint: 'Klik om punten toe te voegen, sleep voor vloeiende punten; klik op het eerste punt om te sluiten',
  warpHint: 'Sleep een punt om de afbeelding te buigen; Enter past toe, Esc annuleert',
  sampleAllLayers: 'Alle lagen bemonsteren',
  swapSides: 'Breedte en hoogte wisselen',
  foregroundToTransparent: 'Voorgrond naar transparant',
  batchFailed: 'De afbeeldingen konden niet worden geëxporteerd: {error}',
  batchProgress: '{current} van {total}',
} satisfies Record<keyof typeof en, string>
