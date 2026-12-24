// SPDX-License-Identifier: Apache-2.0
// The music editor's late strings (late/strings.svelte.ts): parts that load after the first
// open (the status bar's zoom group, the Record melody and Transpose dialogs), never in it. English is the source and defines the keys.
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
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  // Transpose › Note values (docs/spec/music/editor.md, Transpose; owner decision, 2026-12-03)
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
  // the reference recording's strip (docs/spec/music/reference.md)
  refStrip: 'Reference audio {name}',
  refDrag: 'Drag sideways to move the recording against the bars',
  refMissing: 'Reference audio {name} is not on this device',
  refChoose: 'Choose file…',
  refNotSame: 'This is not the same file as before. The song now uses it.',
  refListen: 'Listen',
  refBoth: 'Both',
  refScoreOnly: 'Score only',
  refReferenceOnly: 'Reference only',
  refMute: 'Mute reference',
  refVolume: 'Reference volume',
  refBar1: 'Bar 1 starts here',
  refDetectTempo: 'Detect tempo from the recording',
  refRemove: 'Remove',
  refFailed: 'The reference audio could not be used: {reason}',
}

/** English strings still waiting for their translations; each moves to `en` with them. */
export const pendingEn = {
  // File › Export › Stems (docs/spec/music/interchange.md, Stems)
  stemsTitle: 'Export stems',
  stemsFormat: 'Format',
  stemsMuted: 'Include muted tracks',
  stemsNote:
    'A ZIP with one file per track, all of the same length. The master compressor and limiter are left out, so the stems can be mixed again.',
  // the reason in "Could not export this song: {reason}. Try another export format."
  stemsTooBig:
    'the stems would take about {gb} GB, and their ZIP can hold 2 GB. MP3 is smaller, and the GladOffice command line writes each stem as a file of its own',
  stemsLowered: 'A track was too loud for its file, so all stems are {db} dB quieter.',
}
