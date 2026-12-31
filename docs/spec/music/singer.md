<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: the robot singer

Part of [music.md](../music.md). Decisions of 2026-10-24, 2026-10-25 and 2026-12-31: a singing
voice made by code alone, with no recording, no voice model and no third-party voice. It sounds
like a robot of the 1980s on purpose. A natural singer needs a model or a sung corpus with a clean
licence and is not part of this.

## What the user does

Chooses the instrument **Robot singer** (`singer`, family Synth, MIDI 40-84) for a notes track. The
track then sings its words: the score's default lyric version, the same words the score shows. There
is no other control: words are written, imported and switched as before, and playback, every audio
export, stems, the CLI and MCP render the same voice. Nothing is stored but the preset's name and its
parameters, so a version without the singer opens the file, keeps it, and plays the track with its
role's default instrument.

**Robot singer, high** (`singerHigh`, MIDI 52-88; decision 2026-12-31) is a woman's voice, the same in
every other way.

Parameters: `tone` (size of the mouth and throat: below 1 a larger, darker singer, above 1 a
smaller, brighter one), `brightness`, `breath`, `glide` (s, from note to note), `vibratoDepth`,
`vibratoRate`, `vibratoDelay`, `release`.

## From the score to phrases (`packages/music-core/src/sing/phrases.ts`)

- The arranger gives each event of a singing track its syllable (`ArrangedEvent.sung`). The n-th
  time a bar is played it sings verse n, or the bar's highest verse below it: a chorus with one verse
  keeps its words.
- A **line** is one singer. Notes that sound together go to different lines, the highest pitch
  first, and a note without words takes those of the note it starts with. So a chord, or two voices
  on a staff, sing the same words together.
- A syllable is held over the notes after it that have none, and its last consonants are sung on the
  last of them. The first of the grace notes before a note takes its syllable; one that
  ends a bar goes on with the note before. A lyric that is only a sign (ー, っ, a lone "-") holds. A phrase without any words is sung
  on "la", a new one at each note that is not slurred to the one before.
- A **phrase** is rendered in one piece, so the voice goes from note to note without a break. It
  ends at a rest or gap over 60 ms, before a new word once it has lasted 8 s, and where a section
  with its own mix or a cut tail starts or ends. A phrase is one segment of the renderer: an edit
  renders the phrases it touches.
- The vowel starts on the beat. The consonants before it take their time from the end of the note
  before, or sound before the beat at the start of a phrase (at the start of the piece, where there
  is no time before the beat, they delay the vowel).

## From words to phones

A phone is a name in the table of `packages/music-core/src/sing/phones.ts`: ARPAbet, and a few
more vowels and consonants that English lacks. Each syllable is the phones before its held vowel,
that vowel, and the ones after.

| Words                                               | Read by                                                                                                                                                                                                   |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| English, and Latin letters in an unknown language   | whole words, joined from their syllables: the dictionary (`src/sing/lexicon-en.json`), its regular inflections, else the letter-to-sound rules; the sounds are then shared out over the written syllables |
| Chinese characters                                  | one syllable each without its tone, as in most songs: `models/sing-zh.txt`, with the words in which a character is read another way                                                                       |
| Spanish, Italian, Latin, German, Indonesian, Malay  | letter rules                                                                                                                                                                                              |
| Japanese in kana or Latin letters, Korean in hangul | the letters' own values                                                                                                                                                                                   |
| Any other language in Latin letters                 | plain letter values, without accents: understandable, not right                                                                                                                                           |
| Other scripts, and kanji in Japanese words          | "la"                                                                                                                                                                                                      |

The script decides first, then the lyric version's language. The dictionary files load only when a
singing track has such words. They are built by `bun packages/music-core/tools/sing-data.ts` from
the speech package's CMUdict and pypinyin data: the English words the American and British
spelling dictionaries list or build, with those the rules would read otherwise, and the common characters. The licences are in the
files. The English words are a lazy module instead of a data file (`LEXICON` in `synth/data.ts`),
which the robot voice reads too (docs/spec/tts.md, 12): one lexicon for both.

## The voice (`packages/music-core/src/synth/instruments/singer-voice.ts`)

Formant synthesis after D. H. Klatt's published description (1980), written from scratch: a
band-limited sawtooth (the glottal pulse) and noise (breath, h, the breath after p, t and k) through
five resonators in a row, and noise through one resonator beside them for s, sh, f and the bursts.
The resonances move smoothly from phone to phone. k, g and ng are shut where the vowel beside them has
the tongue, ch and ts open with a burst of their own hiss, and the Chinese ch, q and c hiss about twice as
long as zh, j and z, which differ in nothing else. The vowels' come from published averages
(Peterson and Barney, 1952; the "e" of "bed" nearer to Hillenbrand and others, 1995). The mouth gets smaller with the pitch, and the first resonance never lies under
the note's own frequency, as singers do. The level is computed from the resonances at every step, so a
high "ee" is as loud as a low "ah".

Both singers are one code path: what differs is a singer's `Body` and the defaults of the parameters.
The high one has the women's averages of the same table, other sounds by their mean ratio to the men's
(1.138, 1.174, 1.167), higher upper resonances, wider bandwidths, and a first harmonic 5 dB stronger, which
makes the glottal pulse softer.

Size budget: 1,300 source lines without the data, a quarter of them the letter tables. No first open
loads any of it but the presets' names and parameters (`singer.ts`): the phrases, the words and the voice
are one lazy part (`src/sing/singing.ts`), which `loadDataFor` loads before a score with a singer is
rendered, and Music keeps it in its offline copy.

## Limits, left open

French, Portuguese and other languages without rules of their own, kanji, heteronyms ("I read"),
choosing another verse or language than the score shows, and phonemes written by hand.

## Acceptance

`packages/music-core/tests/sing-words.test.ts`: `English words are read whole and shared out over
their syllables`, `common words and irregular inflections keep their own sounds`, `a word
the dictionary lacks is read by its letters`, `Chinese is read by
character, and by word where the reading changes`, `Spanish, Italian, German, Japanese and Korean are
read by their own rules`, `words in a script without rules are sung on la`, `only the dictionaries the words
need are loaded`.

`packages/music-core/tests/sing-phrases.test.ts`: `a syllable is held over the notes without words`,
`the second time a bar is played it sings the second verse`, `a second ending sings its own verse, though
it plays once`, `a lyric that is only a sign holds the syllable before it`, `a chord sings the same
words in lines of their own`, `a rest ends a phrase and a long phrase ends before a word`, `a phrase ends where a
section with its own mix or a cut tail starts`, `consonants sound before the beat and the vowel on
it`, `a grace note takes the syllable of its main note`, `a grace note that ends a bar goes
on with the note before it`, `a track without words sings la`, `another instrument's events carry
no words`.

`packages/music-core/tests/instruments/singer.test.ts`: the family checks, `the singer's vowels have
their resonances where the table says`, `the high singer's vowels have a woman's resonances and a softer pulse`,
`the singer keeps every note of a phrase in tune`, `an s is
noise above 4 kHz and a t is a silence`, `k bursts higher before "ee" than before "oh"`, `a Chinese ch
hisses about twice as long as zh`, `vowels are equally loud from low to high`.

`packages/music-core/tests/sing-render.test.ts`: `a new word renders only its phrase again`, `a section
that cuts tails keeps a phrase whose consonants sound before it`, `a sung score
renders the same in chunks as whole`, `a sung score without its dictionary loaded says which file is missing`.
