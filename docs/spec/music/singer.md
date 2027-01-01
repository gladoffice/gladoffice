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

## Which words are sung

- **Version:** the score's default lyric version (`lyrics.default`), the one the score shows. Its
  other versions are not sung, but for the readings of kanji below.
- **Language:** that version's `lang`, one for all its words; a region (`pt-PT`, `es-ES`) changes
  nothing. The script of a syllable comes first: Hangul, kana and Chinese characters are read as
  what they are. Words of an unknown language (`und`, as many imported files have) are Japanese when
  any of them has kana, and else those in Latin letters are read as English. A wrong language is put
  right where it is kept, in the lyric version.
- **Verse:** the n-th time a bar is played it sings verse n, or the bar's highest verse below it,
  so a song whose sections play once sings verse 1.
- **Kanji** (`verse.ts`) are sung only by a reading the file gives: kana in brackets after them
  (round, square, angle or double angle ones), or another Japanese version of the same verses, all in kana or Latin
  letters and with words at every note where the shown one has some, which is then sung in place of the shown one. A text with a kanji that has neither is sung
  on "la", its kana too, as they are only a part of the word. We ship no reading data: the
  dictionaries there are carry CC BY-SA or need a large analyser, and a song often reads a kanji its
  own way.

## From the score to phrases (`packages/music-core/src/sing/phrases.ts`)

- The arranger gives each event of a singing track its syllable (`ArrangedEvent.sung`).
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

| Words                                                                        | Read by                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| English, and Latin letters in an unknown language                            | whole words, joined from their syllables: the dictionary (`src/sing/lexicon-en.json`), its regular inflections, else the letter-to-sound rules; the sounds are then shared out over the written syllables |
| Chinese characters                                                           | one syllable each without its tone, as in most songs: `models/sing-zh.txt`, with the words in which a character is read another way                                                                       |
| French, Portuguese, Spanish, Italian, German                                 | spelling rules on whole words, as in English (below)                                                                                                                                                      |
| Latin, Czech, Vietnamese, Indonesian, Malay, Dutch, Polish, Swedish, Turkish | spelling rules on whole words, one file a language, loaded on use (below)                                                                                                                                 |
| Japanese in kana or Latin letters, Korean in hangul                          | the letters' own values                                                                                                                                                                                   |
| Any other language in Latin letters                                          | plain letter values, without accents: understandable, not right                                                                                                                                           |
| Other scripts, and kanji the file gives no reading                           | "la"                                                                                                                                                                                                      |

The script decides first, then the lyric version's language. The dictionary files load only when a
singing track has such words. They are built by `bun packages/music-core/tools/sing-data.ts` from
the speech package's CMUdict and pypinyin data: the English words the American and British
spelling dictionaries list or build, with those the rules would read otherwise, and the common characters. The licences are in the
files. The English words are a lazy module instead of a data file (`LEXICON` in `synth/data.ts`),
which the robot voice reads too (docs/spec/tts.md, 12): one lexicon for both.

### Spelling rules (`packages/music-core/src/sing/spelling.ts`)

Written for this, with no word list from outside. A word is read whole, with a hyphen where its next
note begins, so a rule can see across the notes (ro-se, las-sen) and use them (German st begins a
syllable). A spelling that lies over two notes gives the first its vowel and the second its consonants.

- **French:** an e at a word's end is sung when it has a note of its own (chan-te) and silent
  otherwise. The silent end of an article, pronoun, preposition or "est" sounds before a vowel (les
  en-fants). A weak e before a vowel on the same note is left out (u-ne_a-mie).
- **Portuguese** is read as in Brazil (tar-de with "dj", sol with a final u).
- **Spanish** as in Latin America (cielo with an s). **German** ch, final b, d, g, the weak e of
  endings, and short vowels before two consonants. **Italian** keeps its double consonants.

**Languages in files** (2027-01-01): `models/sing-<lang>.txt`, a rule a line, `spelling = phones`, in
the same signs. `singFiles` names the file a score's words need and `loadDataFor` loads it, as the
Chinese readings. Malay has the file of Indonesian. Their order was taken from the words the music
library has (Latin in about 30 pieces, Swedish in 3; Czech, Malay and Vietnamese in one), then the app's languages.
Danish (5 pieces) was left out: its spelling does not tell its sounds.

- **Latin** is sung the Italian way: caelum with "ch", gratia with ts, mihi with k, excelsis with ksh.
- **Polish and Czech** lose a consonant's voice at a word's end and take the next one's (Bóg with k, prosba
  with z). Polish ą and ę are nasal before s, sz, ś, ż and the like, and a plain vowel with m, n or ng before a stop.
  Czech r and l between consonants carry a syllable (vlk).
- **Dutch** and **Swedish** tell long vowels from short by the consonants after them, and Dutch its weak e by
  place. **Turkish** ğ only keeps its vowels apart. **Indonesian** e is the weak one but in a few places.
- **Vietnamese** is read as in Hanoi. Its tones are not sung: the melody has their place.

Nasal vowels (`X*` in the rules; French an, in, on, un, Portuguese ã, em, im, om, um, Polish ą, ę) are
the voice's own since 2027-01-01. A Portuguese one still ends in m, n or ng before a stop.

Sounds the voice lacks are sung with the nearest it has:

| Sound                                                           | Sung as                                          |
| --------------------------------------------------------------- | ------------------------------------------------ |
| Polish ź, zi, dź, dzi                                           | `ZH`, `D ZH`                                     |
| Czech ř                                                         | a tap and `ZH`, or `SH` beside a voiceless sound |
| Czech ď, ť, ň                                                   | `D Y`, `T Y`, `N Y`                              |
| Dutch g and ch; short u; ui                                     | `KH`; `OE`; `OE ~UE`                             |
| Swedish sj; tj; short and long u                                | `SH`; `X`; `OE`, `UE`                            |
| Vietnamese ư, ơ; đ, b drawn in; the glide of ông, ong           | `EU`, `EE`; `D`, `B`; left out                   |
| French eu open (cœur) and closed (feu), German short and long ö | `OE`, one sound                                  |
| German short ü                                                  | `UE`                                             |
| the glide of nuit                                               | `W`                                              |
| French r (at the back of the mouth)                             | one tap, `DX`, as classical singers do           |
| the rolled r of perro                                           | two taps                                         |
| gn, ñ, nh; gli, lh                                              | `N Y`; `L Y`                                     |
| Spanish soft b, d, g between vowels                             | `B`, `D`, `G`                                    |
| Italian double consonants on one note                           | a single one                                     |

This is also the list of what the voice could add.

### How right the rules are

`packages/music-core/tests/sing-spelling-words.ts` has about 160 common words of each language with
their transcription, written by hand from general knowledge and checked against no dictionary. A word
is wrong when any of its sounds is; Italian open and closed e and o count as one. Half the words were
in view while the rules were written; the other half was counted when they were done (2026-12-31).
The same hand wrote both halves and the rules, so rarer words will fare worse than this.

| Language   | Words in view, wrong | Unseen words, wrong at the first count | Unseen, now |
| ---------- | -------------------- | -------------------------------------- | ----------- |
| French     | 0 of 85              | 0 of 83                                | 0           |
| Spanish    | 0 of 80              | 0 of 81                                | 0           |
| Italian    | 1 of 81              | 2 of 81 (2.5 %)                        | 2           |
| German     | 1 of 80              | 5 of 81 (6.2 %)                        | 3           |
| Portuguese | 0 of 81              | 9 of 80 (11.3 %)                       | 7           |

A review by another model then named about 40 words a language where the rules failed
(`sing-spelling-reviewed.ts`). The rules were mended by spelling, not by word (but for the list below), and more words of the
same kinds were counted to see that a rule does not only suit those named; they too were in view.

| Language   | What failed                                             | Reviewed words, wrong before and after | Other words, before and after |
| ---------- | ------------------------------------------------------- | -------------------------------------- | ----------------------------- |
| French     | -ent that sounds, in nouns and adjectives               | 40, 0 of 40                            | 9, 0 of 46 (half are verbs)   |
| Portuguese | open e and o under stress                               | 39, 0 of 40                            | 20, 6 of 52                   |
| Spanish    | í and ú beside a vowel on one note                      | 40, 0 of 40                            | 17, 0 of 28                   |
| Italian    | cc and gg before e and i over two notes: a single sound | 40, 0 of 40                            | not counted                   |
| German     | -tion                                                   | 40, 0 of 40                            | not counted                   |

**The languages in files** were measured on a large list instead: WikiPron's words from Wiktionary (CC
BY-SA; not in the repository, nor anything made from it), with `tools/sing-spelling-error.ts`. Names are
left out, and a word is right when it is read as any of its transcriptions. Whether i and u glide beside a
vowel is not counted, as the notes decide it, nor is what the table of nearest sounds gives up. Only
wrong words of one half of the list were looked at; the rates are those of the other half (2027-01-01).
That half is not wholly unseen: Latin x and s, Turkish ğ, Indonesian e and the Vietnamese rhymes were
counted over the whole list when their rules were written.
"Words people use" are those among the 3,000 most frequent of film subtitles (FrequencyWords).

| Language   | Words people use, wrong | All words of the list, wrong |
| ---------- | ----------------------- | ---------------------------- |
| Latin      | no list                 | 104 of 18,976 (0.5 %)        |
| Polish     | 6 of 1,395 (0.4 %)      | 907 of 64,891 (1.4 %)        |
| Vietnamese | 6 of 1,124 (0.5 %)      | 90 of 2,619 (3.4 %)          |
| Turkish    | 6 of 457 (1.3 %)        | 110 of 5,021 (2.2 %)         |
| Czech      | 20 of 1,022 (2.0 %)     | 2,282 of 26,800 (8.5 %)      |
| Malay      | 32 of 469 (6.8 %)       | 280 of 2,289 (12.2 %)        |
| Indonesian | 56 of 802 (7.0 %)       | 1,575 of 8,243 (19.1 %)      |
| Dutch      | 114 of 1,037 (11.0 %)   | 7,208 of 18,939 (38.1 %)     |
| Swedish    | 102 of 470 (21.7 %)     | 981 of 2,286 (42.9 %)        |

These are words read whole on one note. With a note for each syllable the rates are the same but for
Dutch (11.7 %); a Vietnamese word is one syllable. What stays wrong: e or the weak e in Indonesian; in Dutch the e of compounds (opnemen)
and words from French and English; in Swedish the length of vowels that only the stress tells, and the
same foreign words; di, ti, ni in Czech words from Latin (titulky).

`packages/music-core/tests/sing-spelling-common.ts` has 24 to 34 words of songs in each, all read right;
they were in view and only guard against a loss.

**Portuguese o:** no rule can tell open from closed. A stressed o before a last a or e is sung open
(bola, forte), but closed before m, n, lh and ç and in -ores (amores). Of such words that is right for
37 of the 38 reviewed (1 before) and 14 of the 21 others (17 before): 51 of 59 in all. As those it gets
wrong are common in songs, a list of 18 (`CLOSED_O`: toda, boca, doce, hoje…) goes before the rule; no
other language has one; with it all 59 are right, but the list was made with them in view. Before
a last o it stays closed (povo, but also logo).

What spelling does not tell stays wrong: Portuguese e (velho, sete), Italian z (pranzo) and a stressed i
without an accent (magia), long vowels before two consonants in German (Mond), and French words that
keep to themselves beyond the few the rules name.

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

A nasal vowel goes through one more pair, as in Klatt's: a resonance of the nose at 270 Hz and a gap at
470 Hz, which weakens the vowel's first resonance. On a high note the gap stays between the first two
harmonics, so that the note itself is never taken away. A phrase without a nasal vowel does not pass through
it and sounds as before.

Both singers are one code path: what differs is a singer's `Body` and the defaults of the parameters.
The high one has the women's averages of the same table, other sounds by their mean ratio to the men's
(1.138, 1.174, 1.167), higher upper resonances, wider bandwidths, and a first harmonic 5 dB stronger, which
makes the glottal pulse softer.

Size budget: 1,750 source lines without the data and what the speech package shares, a third of them
tables of letters and spellings. No first open loads any of it but the presets' names and parameters
(`singer.ts`) and the choice of version and verse (`verse.ts`, part of the arranger): the phrases, the words and the voice
are one lazy part (`src/sing/singing.ts`), which `loadDataFor` loads before a score with a singer is
rendered, and Music keeps it in its offline copy.

## Limits, left open

Languages in Latin letters without rules of their own (Danish, Norwegian, Finnish, Hungarian…), Portuguese
as in Portugal, kanji without a reading in the file, the particle は (sung "ha"), heteronyms ("I read"),
choosing another verse or version than the score shows, and phonemes written by hand.

Imported words that name no language (`und`) are read as English. So are 922 of the library's pieces
with words, nearly all it has; by their common words over 700 of those are German, French, Latin or
Italian (a rough count, 2027-01-01), and their rules are not used until the pieces name their language. The app does not
tell which words are sung on "la".

## Acceptance

`packages/music-core/tests/sing-words.test.ts`: `English words are read whole and shared out over
their syllables`, `common words and irregular inflections keep their own sounds`, `a word
the dictionary lacks is read by its letters`, `Chinese is read by
character, and by word where the reading changes`, `Spanish, Italian, German, Japanese and Korean are
read by their own rules`, `words in a script without rules are sung on la`, `only the dictionaries the words
need are loaded`, `a word in Latin letters is read whole and shared out over its notes`, `an
accent parts two vowels of one note, and a double consonant closes the note before`, `French sounds
a silent end before a vowel, and drops a weak e before one on its note`, `a nasal vowel is sung as one, and ends in
m, n or ng before a stop but in French`, `Latin, Polish, Czech, Dutch, Swedish, Turkish, Indonesian and
Vietnamese have their own rules`, `Portuguese o is open before a last a or e, but for common words and
-ores`, `kanji are sung by the reading the file gives, and on la without one`, `a
Japanese version in kana or Latin letters is the reading of one with kanji`, `of several versions the
one the score shows is sung, in its language`.

`packages/music-core/tests/sing-spelling.test.ts`: `words in … are read with no more errors than
measured`, for each of the five languages; `common words in … are read right`, for the eight in files; `every
sound a rule file names is one of the voice`.

`packages/music-core/tests/sing-phrases.test.ts`: `a syllable is held over the notes without words`,
`the second time a bar is played it sings the second verse`, `a second ending sings its own verse, though
it plays once`, `a lyric that is only a sign holds the syllable before it`, `a chord sings the same
words in lines of their own`, `a rest ends a phrase and a long phrase ends before a word`, `a phrase ends where a
section with its own mix or a cut tail starts`, `consonants sound before the beat and the vowel on
it`, `a grace note takes the syllable of its main note`, `a grace note that ends a bar goes
on with the note before it`, `a track without words sings la`, `another instrument's events carry
no words`.

`packages/music-core/tests/instruments/singer.test.ts`: the family checks, `the singer's vowels have
their resonances where the table says`, `a nasal vowel has a gap where the plain one is full, and is as loud`, `the high singer's vowels have a
woman's resonances and a softer pulse`,
`the singer keeps every note of a phrase in tune`, `an s is
noise above 4 kHz and a t is a silence`, `k bursts higher before "ee" than before "oh"`, `a Chinese ch
hisses about twice as long as zh`, `vowels are equally loud from low to high`.

`packages/music-core/tests/sing-render.test.ts`: `a new word renders only its phrase again`, `a section
that cuts tails keeps a phrase whose consonants sound before it`, `a sung score
renders the same in chunks as whole`, `a sung score without its dictionary loaded says which file is missing`.
