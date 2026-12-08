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
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Nootwaarden',
  noteValuesDouble: 'Verdubbelen',
  noteValuesHalve: 'Halveren',
  noteValuesTooShort:
    'Sommige noten hebben al de kortste nootwaarde die kan worden genoteerd (64ste noten). De nootwaarden kunnen daarom niet worden gehalveerd.',
  noteValuesTuplet:
    'Een antimetrische figuur zou over een maatstreep lopen. Pas eerst die figuur aan.',
  noteValuesRefused: 'De nootwaarden kunnen hier niet worden gewijzigd.',
} satisfies Record<keyof typeof en, string>
