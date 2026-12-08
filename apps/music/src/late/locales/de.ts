// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'An Breite anpassen (bis 100 %)',
  regions: 'Zwischen der oberen Leiste und dem Editor wechseln',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Melodie aufnehmen',
  humCountIn: 'Singe nach dem Einzählen: {beats}',
  humRecording: 'Aufnahme läuft. Singe oder summe eine einzelne Melodielinie.',
  humLevel: 'Eingangspegel',
  humStop: 'Stopp',
  humAnalysing: 'Melodie wird erkannt…',
  humSummary: '{notes} Noten in {bars} Takten, gesungen in {key}',
  humPreview: 'Erkannte Noten, Takt für Takt',
  humGrid: 'Raster',
  humEighths: 'Achtel',
  humSixteenths: 'Sechzehntel',
  humOctave: 'Oktave',
  humOctaveDown: 'Eine Oktave tiefer',
  humOctaveUp: 'Eine Oktave höher',
  humAsSung: 'Wie gesungen',
  humAsSungTooltip:
    'Die gesungenen Noten eintragen, ohne sie an die Tonleiter der Tonart anzupassen',
  humToKey: 'In die Tonart der Partitur transponieren ({key})',
  humInsert: 'Einfügen',
  humAgain: 'Erneut aufnehmen',
  humDenied:
    'Der Zugriff auf das Mikrofon wurde verweigert. Erlaube ihn für diese Website in den Website-Einstellungen des Browsers und versuche es erneut.',
  humNoMicrophone: 'Kein Mikrofon gefunden. Schließe eines an und versuche es erneut.',
  humUnsupported: 'Dieser Browser kann nicht über ein Mikrofon aufnehmen.',
  humNothing: 'Keine Melodie erkannt. Singe oder summe etwas lauter, einen Ton nach dem anderen.',
  humFailed: 'Melodie konnte nicht aufgenommen werden: {reason}',
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Notenwerte',
  noteValuesDouble: 'Verdoppeln',
  noteValuesHalve: 'Halbieren',
  noteValuesTooShort:
    'Einige Noten haben bereits den kürzesten darstellbaren Wert (64stel). Die Notenwerte lassen sich daher nicht halbieren.',
  noteValuesTuplet:
    'Eine N-Tole würde über einen Taktstrich hinausreichen. Ändern Sie zuerst die N-Tole.',
  noteValuesRefused: 'Die Notenwerte lassen sich hier nicht ändern.',
} satisfies Record<keyof typeof en, string>
