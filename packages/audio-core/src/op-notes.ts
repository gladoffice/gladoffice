// SPDX-License-Identifier: Apache-2.0
/**
 * The audio ops' notes, examples and groups (docs/spec/audio.md, AI): the words the agent's
 * catalogue and guide show beside each op's schema (`./op-specs`). Only the catalogue
 * (`./ops-catalog`) reads them, so the editor's first open, which checks and applies ops,
 * carries none of this text.
 */
import { EQ_BANDS } from './effects'
import type { AudioOpName } from './op-specs'

export const OP_NOTES: Readonly<Record<AudioOpName, { note: string; example?: string }>> = {
  select: {
    note: 'Select a range of a track (from = to places the cursor); without from and to, the whole track. Later ops without track, from and to act on it; only select sets it (an op with its own from and to does not), and their records end "(the selection)" or "(the whole track)".',
    example: '{"op":"select","track":"t1","from":2,"to":5.5}',
  },
  cut: { note: 'Remove the range to the clipboard; what follows moves up.' },
  copy: { note: 'Copy the range to the clipboard.' },
  paste: {
    note: 'Insert the clipboard at `at` (seconds); without it, in place of the selection or at the cursor.',
  },
  delete: {
    note: "Remove the range; what follows moves up. Find the part (a tone, the clicks between two others) in audio_read's sections.",
    example: '{"op":"delete","from":0,"to":1.25}',
  },
  trim: { note: 'Keep only the range, moved to the start.' },
  split: { note: 'Split the track into two clips at `at` (default: the cursor).' },
  crossfade: {
    note: 'Blend the sound before `at` (default: the cursor; where two parts meet, after a join, a paste or a split) into the sound after it over `length` seconds (default 0.5): the end before it fades out while the start after it fades in on top of it, so the track gets `length` shorter.',
    example: '{"op":"crossfade","at":12.5,"length":0.5}',
  },
  join: { note: 'Add a sound file after the end of the track.' },
  replaceSound: {
    note: "Put another file in place of the sound the clip at `at` plays (default: the cursor), in every clip that plays it: each keeps its place, cut, gain and fades, and one that ran to the sound's end runs to the new end. For a cleaned take, or a score (.gladmusic) changed with the music tools: audio_read's clips name a score. `document` in place of `file` puts a changed .gladsound there (guide audio sound).",
    example: '{"op":"replaceSound","track":"t2","at":0,"file":"song.gladmusic"}',
  },
  tts: {
    note: 'Speak `text` offline (Chinese and English) and insert it as a clip at `at` seconds (default: the cursor) on the track (default: the selected one); what follows moves later, and the clip is selected. `voice` is a voice id (default: the first of the text\'s language), `speed` 0.5 to 2 (default 1), `lang` zh or en (default: from the text). In a document without tracks it goes on a new track named `name` (default "Speech"). The summary gives the word times on the document\'s clock.',
    example: '{"op":"tts","text":"Welcome back.","at":2}',
  },
  silence: {
    note: "Make the range silent; the length stays, also when the range reaches the track's end. audio_read's sections show where each part is; clicks: true marks a burst of clicks. For a gap in the whole mix (every track, a fall before it), use gate.",
  },
  setLength: {
    note: "Make the document exactly `seconds` long: every track's sound past it is cut, and a shorter document gets silence at its end. A batch that makes the document longer (a sound placed near the end runs past it) says so in its result (lengthened); end such a batch with setLength to keep the film's length. A time at most 1 ms past a track's end (the end is shown rounded) means that end.",
    example: '{"op":"setLength","seconds":13.2}',
  },
  gain: {
    note: "Raise or lower the range by `db`. To even out parts, take each part's from, to and rmsDb from audio_read's sections and gain each by the difference.",
  },
  normalize: {
    note: 'One gain so the loudest peak of the range reaches `peakDb` dBFS (default -1).',
    example: '{"op":"normalize","peakDb":-1}',
  },
  fadeIn: {
    note: 'Fade the range in from silence.',
    example: '{"op":"fadeIn","from":0,"to":2}',
  },
  fadeOut: { note: 'Fade the range out to silence.' },
  loudnessMatch: {
    note: "One gain so the integrated loudness of the range reaches `lufs` (default -16, the usual podcast level; music -14). Without track, from and to, and with no range selected, it acts on the mix (what is saved): one gain on every track. For one part only, take its range from audio_read's sections.",
    example: '{"op":"loudnessMatch","lufs":-16,"truePeakCeilingDb":-1.5}',
  },
  gate: {
    note: 'Digital silence from `from` to `to` seconds on the track, or without `track` on every track (a gap in the mix before a lock-up or a hit): the level falls over `fadeMs` (default 30) ending at `from`, and comes back over `riseMs` (default 0) from `to`, so a hit at `to` is at full level from its first sample. The length stays; a `to` past the end gates up to the end. Do it after every sound is placed (it silences what is there).',
    example: '{"op":"gate","from":11.45,"to":11.9467,"fadeMs":40}',
  },
  noiseReduction: {
    note: 'Lower the noise of the range by `reductionDb` (default 24), learned from a stretch of only noise on the same track (profileFrom to profileTo, seconds; required). It does not remove clicks: a section with clicks: true in audio_read is cut with delete (or made silent).',
    example: '{"op":"noiseReduction","profileFrom":0,"profileTo":0.8}',
  },
  removeSilence: {
    note: 'Cut every stretch of the range quieter than `thresholdDb` (default -50 dBFS) lasting at least `minLength` seconds (default 0.5); audio_read lists them as quiet.',
  },
  eq: {
    note: `Five-band EQ in dB, each -12 to 12 (default 0): low ${EQ_BANDS[0]} Hz, lowMid ${EQ_BANDS[1]} Hz, mid ${EQ_BANDS[2]} Hz, highMid ${EQ_BANDS[3]} Hz, high ${EQ_BANDS[4]} Hz.`,
  },
  tempo: {
    note: 'Change the speed of the range to `speed` percent (50 to 200) and keep the pitch.',
    example: '{"op":"tempo","from":0,"to":2,"speed":90}',
  },
  pitch: {
    note: 'Move the pitch of the range by whole `semitones` (-12 to 12) and keep the length.',
  },
  reverse: { note: 'Play the range backwards.' },
  addTrack: {
    note: 'Add a track, empty or holding a sound file placed at `at` seconds (default 0); it becomes the selected track, with no range selected (later ops without from and to act on all of it).',
    example: '{"op":"addTrack","name":"Music","file":"music.wav"}',
  },
  removeTrack: { note: 'Remove a track.' },
  setTrack: {
    note: 'Change a track: name, volume (linear, 0 to 2, 1 as recorded), pan (-1 left to 1 right), mute, solo, ducking, colour.',
    example: '{"op":"setTrack","track":"t1","ducking":{"amount":12,"attack":0.05,"release":0.3}}',
  },
  setTrackCurve: {
    note: "Move a track's volume or pan over time (a fade under a voice, a swell, a sweep from left to right) without changing its samples: straight lines between the points, the first and last value holding before and after. The points replace the whole curve, or only the part from `from` to `to`; an empty list removes them. An edit that cuts or moves the track's sound moves its points along.",
    example:
      '{"op":"setTrackCurve","track":"t2","param":"volume","points":[{"at":4,"value":0},{"at":5,"value":-15},{"at":12,"value":-15},{"at":14,"value":0}]}',
  },
  compressor: {
    note: 'Compress the range: above `thresholdDb` (default -18 dBFS) the level rises only 1/`ratio` as fast (default 4); the gain reduction follows in `attackMs` (default 10) and recovers in `releaseMs` (default 150); `makeupDb` (default 0) raises it all after. The channels share one gain.',
    example: '{"op":"compressor","thresholdDb":-20,"ratio":3,"makeupDb":4}',
  },
  limiter: {
    note: 'Limit the range: raise it by `gainDb` (default 0), then no sample goes above `ceilingDb` (default -1 dBFS); the gain glides down 5 ms before a peak and comes back in `releaseMs` (default 50).',
    example: '{"op":"limiter","gainDb":6,"ceilingDb":-1}',
  },
  reverb: {
    note: "Add reverb to the range (an algorithmic room, no recordings): `roomSize` (percent, default 50) sets how long the tail lasts, `damping` (percent, default 50) how fast its highs die away, `mix` (percent, default 30) the reverb's share (100 is the reverb alone). The tail ends with the range: select some silence after the sound to hear it ring out.",
    example: '{"op":"reverb","roomSize":70,"mix":25}',
  },
  echo: {
    note: 'Echo the range: the sound comes back after `delay` seconds (default 0.5), each repeat `decay` percent as loud as the one before (default 50), until the range ends.',
    example: '{"op":"echo","delay":0.3,"decay":40}',
  },
  highPass: {
    note: 'Cut the lows of the range below `frequency` Hz (default 80; rumble, hum, wind), falling `slope` dB per octave (12, 24, 36 or 48; default 24).',
    example: '{"op":"highPass","frequency":100}',
  },
  lowPass: {
    note: 'Cut the highs of the range above `frequency` Hz (default 8000; hiss, harshness), falling `slope` dB per octave (12, 24, 36 or 48; default 24).',
    example: '{"op":"lowPass","frequency":5000,"slope":12}',
  },
  declick: {
    note: 'Repair short clicks and pops in the range: a jump `threshold` times (default 10) above the sound around it, lasting at most `maxLength` ms (default 2), is replaced by a smooth curve joining both sides. For the clicks: true sections of audio_read; a longer burst is left alone (cut it with delete).',
    example: '{"op":"declick","from":4.2,"to":6}',
  },
  channels: {
    note: 'Change the channels of the range: `mode` "mono" makes every channel the mean of all (the file keeps its channel count), "swap" swaps left and right, "balance" moves the sound toward one side by `balance` (-100 left only … 100 right only; the other side goes down, 0 changes nothing).',
    example: '{"op":"channels","mode":"balance","balance":-30}',
  },
  speed: {
    note: 'Play the range at `speed` percent (50 to 200; default 100) like a tape or a record: faster is shorter and higher, slower longer and lower. To keep the pitch use tempo.',
    example: '{"op":"speed","speed":125}',
  },
  envelope: {
    note: "Shape the volume of the range: a straight line in dB from `startDb` at its start to `endDb` at its end (default 0 each), or, given `points` ({at, db}: seconds from the range's start, dB from -60 to 24, in time order), through each point, holding the first before it and the last after it.",
    example:
      '{"op":"envelope","from":10,"to":20,"points":[{"at":0,"db":0},{"at":2,"db":-12},{"at":8,"db":-12},{"at":10,"db":0}]}',
  },
  insertSound: {
    note: "Place a built-in sound effect (`sound`, its id) at `at` seconds; `mode` insert by default (what follows moves later). The placement fields and every sound's length, peak and band: guide audio sound.",
    example: '{"op":"insertSound","sound":"whoosh","at":3.5,"align":"peak"}',
  },
  insertSynth: {
    note: 'Place a synthesized sound (`recipe` with its `params`) at `at` seconds; `mode` overlay by default (nothing moves). The recipes, their parameters and the placement fields: guide audio sound.',
    example:
      '{"op":"insertSynth","recipe":"impact","at":2,"params":{"freq":80,"toFreq":40},"reverbSend":0.3}',
  },
  addLabel: {
    note: 'Add a label: a point at `at` seconds, or a range from `at` to `to` (default: the selection, a range when it is one, else the cursor). Labels name parts of the sound: with one track they move with it when it is cut, pasted into or changed in speed, and a label whose sound is cut goes with it; with more tracks they stay where they are. A WAV keeps them as cue points, an MP3, FLAC or Ogg as chapters.',
    example: '{"op":"addLabel","text":"Chorus","at":4,"to":9.5}',
  },
  setLabel: {
    note: 'Change a label: its `text`, or move it to `at` (a range keeps its length unless `to` is given).',
    example: '{"op":"setLabel","label":"l1","text":"Verse 2"}',
  },
  removeLabel: { note: 'Remove a label.' },
  setDocumentInfo: {
    note: 'Set the project\'s tags (its Info): the common metadata of every GladOffice format plus album and date, written into the tags of a saved or rendered file. The fields given are set, "" or [] removes one, the others stay; authors are {name, role?} with role author (default), composer, lyricist, arranger, artist, editor, translator or illustrator; license is an SPDX expression (licenseText for other terms or a URL); language is a list of BCP 47 tags, the primary first. audio_read gives them as meta.',
    example:
      '{"op":"setDocumentInfo","title":"Interview","authors":[{"name":"Ana","role":"artist"}]}',
  },
}

export const GROUPS: readonly { name: string; summary: string }[] = [
  {
    name: 'edit',
    summary: 'selection, clipboard, delete, trim, split, crossfade, join, speech, silence, length',
  },
  {
    name: 'sound',
    summary:
      'sound effects placed by seconds: built-in ones (insertSound) and synthesized ones (insertSynth)',
  },
  {
    name: 'level',
    summary:
      'gain, normalize, fades, loudness (with a true-peak ceiling), gate, compressor, limiter, volume envelope',
  },
  {
    name: 'repair',
    summary: 'noise reduction, removing silence, EQ, high-pass, low-pass, de-click',
  },
  { name: 'time', summary: 'tempo, pitch, reverse, speed' },
  { name: 'space', summary: 'reverb, echo' },
  { name: 'channels', summary: 'stereo to mono, swapping left and right, balance' },
  { name: 'labels', summary: 'labels naming points and ranges of the sound' },
  {
    name: 'tracks',
    summary:
      'adding, removing and changing tracks: volume, mute, solo, ducking, volume and pan over time',
  },
  { name: 'info', summary: "the project's tags: title, authors, license, album, date and more" },
]
