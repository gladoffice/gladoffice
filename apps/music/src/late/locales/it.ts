// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Adatta alla larghezza (fino al 100%)',
  regions: 'Sposta il focus tra la barra superiore e l’editor',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Record melody',
  humCountIn: 'Sing after the count-in: {beats}',
  humRecording: 'Recording. Sing or hum one melody line.',
  humLevel: 'Input level',
  humStop: 'Stop',
  humAnalysing: 'Listening to the melody…',
  humSummary: '{notes} notes in {bars} bars, sung in {key}',
  humPreview: 'The notes heard, bar by bar',
  humGrid: 'Grid',
  humEighths: 'Eighths',
  humSixteenths: 'Sixteenths',
  humOctave: 'Octave',
  humOctaveDown: 'Octave down',
  humOctaveUp: 'Octave up',
  humAsSung: 'As sung',
  humAsSungTooltip: 'Write the notes as sung, without moving them to the key’s scale',
  humToKey: 'Transpose to the score’s key ({key})',
  humInsert: 'Insert',
  humAgain: 'Record again',
  humDenied:
    'The microphone was refused. Allow it for this site in the browser’s site settings, then try again.',
  humNoMicrophone: 'No microphone was found. Connect one and try again.',
  humUnsupported: 'This browser cannot record from a microphone.',
  humNothing: 'No melody was heard. Sing or hum a little louder, one note at a time.',
  humFailed: 'The melody could not be recorded: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
