// SPDX-License-Identifier: Apache-2.0
// The music editor's late strings (late/strings.svelte.ts): parts that load after the first
// open (the status bar's zoom group, the Record melody dialog), never in it. English is the source and defines the keys.
export const en = {
  fitWidthUpTo100: 'Fit width (up to 100 %)',
  // F6, the shell's key between the top bar and the editor (docs/spec/accessibility.md)
  regions: 'Move between the top bar and the editor',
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
}
