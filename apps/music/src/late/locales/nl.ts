// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Aanpassen aan breedte (tot 100 %)',
  regions: 'Wisselen tussen de bovenbalk en de editor',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Melodie opnemen',
  humCountIn: 'Zing na het intellen: {beats}',
  humRecording: 'Opname loopt. Zing of neurie één melodielijn.',
  humLevel: 'Ingangsniveau',
  humStop: 'Stoppen',
  humAnalysing: 'Naar de melodie luisteren…',
  humSummary: '{notes} noten in {bars} maten, gezongen in {key}',
  humPreview: 'De herkende noten per maat',
  humGrid: 'Raster',
  humEighths: 'Achtste noten',
  humSixteenths: 'Zestiende noten',
  humOctave: 'Octaaf',
  humOctaveDown: 'Octaaf lager',
  humOctaveUp: 'Octaaf hoger',
  humAsSung: 'Zoals gezongen',
  humAsSungTooltip:
    'De noten noteren zoals ze zijn gezongen, zonder ze aan te passen aan de toonladder van de toonsoort',
  humToKey: 'Transponeren naar de toonsoort van de partituur ({key})',
  humInsert: 'Invoegen',
  humAgain: 'Opnieuw opnemen',
  humDenied:
    'Toegang tot de microfoon is geweigerd. Geef deze site toegang via de site-instellingen van de browser en probeer het opnieuw.',
  humNoMicrophone: 'Geen microfoon gevonden. Sluit een microfoon aan en probeer het opnieuw.',
  humUnsupported: 'Deze browser kan geen geluid opnemen via een microfoon.',
  humNothing: 'Geen melodie herkend. Zing of neurie iets harder, één noot tegelijk.',
  humFailed: 'Opnemen van de melodie mislukt: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
