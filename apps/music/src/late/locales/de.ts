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
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
