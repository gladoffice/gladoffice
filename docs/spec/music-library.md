<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music library

A searchable, playable library of ready-made `.gladmusic` pieces: 1,385 originals in 127
styles, 201 video scores and 2,171 classical pieces, 3,757 in all (2026-12-31). A reader finds a piece by words or tags, listens to it in the
browser and opens a copy in the music editor ([music.md](music.md)). The pieces were
composed by models; each names its author as templates do. Classical pieces restored
from public-domain sources name their composer (Classical pieces, below).

## Package

`packages/music-library`: the code is Apache-2.0; the score files are CC0 1.0 Universal,
including both original pieces and classical pieces in `library/pieces/*.gladmusic`.
`library/LICENSE-CONTENT` carries the dedication and the full CC0 legal text. No
recordings ship. The import tool preserves this licence file when regenerating the
library. The Apache-2.0 code includes the import tool, the catalogue, facet
and search code, the preview player and the library view. The shell and the music editor
reach it through small hooks only (Shell, below). It depends on `@gladoffice/music-core`
and `@gladoffice/i18n`.

| Path                           | What                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| `scripts/import.ts`            | The import tool (`bun run --filter @gladoffice/music-library import`), repeatable      |
| `scripts/reorchestrate.ts`     | Deterministic style/role presets, range and level checks, statistics and MP3 excerpts  |
| `scripts/classical-batches.ts` | Prepares metadata and source records for the two ready-encoding batches                |
| `scripts/classical.ts`         | Adds the restored public-domain pieces of `classical/` (Classical pieces, below)       |
| `classical/`                   | Per classical piece its library meta and its repair record                             |
| `composers/`                   | The composer registry and its names in every interface language (Composer names)       |
| `scripts/translations.ts`      | Translation batches for piece names and descriptions (`extract`, `apply`, `status`)    |
| `library/`                     | What is served, written by the import tool: pieces, catalogue, search data, names      |
| `translations/<lang>.json`     | Translated names and descriptions, written by `scripts/translations.ts apply`          |
| `src/`                         | Catalogue types, facets, search, file URLs, preview player and Worker, the Svelte view |

## Import

`scripts/import.ts [--source <dir>]` reads the generator's output (default
`GLADOFFICE_MUSIC_LIBRARY`, or `music-library/` beside the checkout):
`out/<job>/<id>.gladmusic`, `<id>.meta.json` and `<id>.report.json`, `out/<job>/MODEL`
("`<model> <effort>`") and the style definitions `styles.json`, `styles-2.json`,
`styles-3.json`, `styles-4.json` and `styles-5.json`. It rewrites the generated files in `library/`, preserving `LICENSE-CONTENT`, so a second run with the same input
gives the same bytes, and prints what it took, dropped and renamed.

1. **Gate.** A piece is taken only when its report says `ok`, has no warnings and
   `clippedSamples` is 0 (the report's own, or `level.clippedSamples` in Duet's reports,
   below), its meta has a name, and the score passes `parseMusicFile` and
   `checkScore` with no issue. Every other piece is dropped as failing, with the reason.
   A preset or a parameter name this version does not have opens in `parseMusicFile`
   (format-ops.md, Renamed and removed instruments) and is refused here by its check
   (`unknown-preset`, `unused-param`): `import refuses a delivery with a preset or a
parameter this version does not have` (`packages/music-library/tests/import.test.ts`).
2. **Author.** The piece's `composer` author (`meta.authors`, role `composer`:
   docs/format/gladmusic.md, The song's metadata) is the model and effort that wrote the piece, written as
   templates write `author`: `gpt-6-astra high` → "GPT 6 Astra high", `gpt-6.1-sol
xhigh` → "GPT 6.1 Sol xhigh", `opus-5.5 medium` → "Claude Opus 5.5 medium"; a Claude model
   without its effort (`fable-5.2`) is refused (docs/spec/author-names.md; acceptance: `the
import refuses a Claude name without its effort`). The title is the (possibly renamed) name.
3. **Near-duplicates.** Within a style, in id order, a piece whose melody similarity to
   a piece already kept is at least 0.15, or whose chord similarity is at least 0.5, is
   dropped. Melody: the track whose name starts with "Main melody", else the notes track with
   the highest mean pitch, its notes along the form
   as (interval to the previous note, duration in 16ths), Jaccard of their 6-gram sets.
   Chords: the chord roots relative to the key with their quality, Jaccard of 4-chord
   windows (the fingerprint of the generator's `tools/collect.py`). The highest track may be a
   bell or a guitar above the lead: a pair alike in melody alone, where a piece with several
   notes tracks does not mark its tune, is listed for a look and kept.
4. **Duplicate names.** Names are compared trimmed and ignoring case, over the whole
   library, in id order. A later piece with a name already taken gets the first free
   name of `<name> <word>` with the words, in order from a start the id's hash gives:
   Reprise, Revisited, Variation, Encore, Echoes, Afterglow, Interlude, Refrain.
5. **Normalised.** The file is written with `serialize`; `parseMusicFile` then
   `serialize` gives the same bytes.

**Adding jobs.** `scripts/import.ts --add <job>[,<job>…]` adds the pieces of the named
jobs to the library as it stands, without importing everything again (a full import
would undo the re-orchestration and the re-balance below). The added pieces pass the same gate (step 1), get their author
the same way (step 2) and are normalised the same way (step 5). A piece whose melody or
chords are too close (step 3) to a library piece of its style, or to an added piece
earlier in id order, is dropped. A name the library already gives another piece is an
error, so nothing is renamed. Their styles join the catalogue in display order, the
authors list grows in sort order, and every other piece keeps its file, entry and
description. A piece already in the library under its id is replaced, so a second run
gives the same bytes. Added pieces are composed with their final instruments, at the
library level (Re-balance for the compressed master), as their reports show. A new style
also gets an orchestration palette (Re-orchestration), as every style has one.

The first added pieces (owner request, 2026-10-26) are original pieces by Claude Opus 5.5
in two styles the library lacked, both under Genres (`styles-4.json`): Rock and indie pop
(`rock-indie`, job `rock-indie-a`) and Children's (`kids`, job `kids-a`).

The next 33 (owner approval after listening, 2026-11-19) are new pieces by Fable 5.2 (author
"Claude Fable 5.2 medium" since 2026-11-30, the effort the session records show; jobs `fable-pilot` and `fable-r3`), one per style, ids `<style>-f1` (`lofi-f2`,
`kids-f2`), beside the styles' existing pieces: the five pilot pieces (lo-fi, cinematic, jazz
lounge, baroque, synthwave) and 28 of the third round. Their moods and tags were chosen in the
vocabulary (Moods; Tags and search words). Nine styles are new: Background › Documentary,
Inspirational and Presentation underscore; Genres › Upbeat pop; Games › Dungeon, Racing,
Romance, Space shooter and Town and tavern. Their labels are English in every language until
translated. `light-electronic-f1` was renamed "Glass Lift", as `house-02` is "Glass Elevator".

**One more Fable piece (owner request, 2026-12-10).** `kids-f3` "Slippers on the Stairs"
(author "Claude Fable 5.2 medium", job `fable-one-1210`) fills a gap, replacing nothing: the
Children's style had two pieces, both fast and in 4/4. It is a gentle 6/8 clarinet tune with
celesta echoes, a flute middle section, ukulele, harp and pizzicato bass, F major, 92 BPM,
70.4 s, balanced to the library level before the import. Its name and description come with
the next translation batch.

**98 pieces in 31 styles by Claude Opus 5.6 (2026-12-31).** New pieces by Claude Opus 5.6 at
medium effort (jobs `more2-<style>`), 91 of them in 30 styles the library lacked and seven more
for Children's (`kids-04` to `kids-10`), which had three. The new styles:

- Background: Calm classroom, Logo ident, Lullaby, News bed, Podcast intro;
- Genres: Birthday party, Contemporary R&B, Disco, Drum and bass, Electro swing, Graduation
  march, Indie rock, Punk pop, Quiz show, Ramadan evening, Remembrance, Ska, Soft rock, Spooky
  Halloween, Sports anthem, Surf rock, Techno, Trance, Trap beat, Wedding (the ceremonies and
  occasions stand here beside Holiday);
- World: Boogie-woogie and Ragtime (North America), Medieval and Renaissance, Orchestral waltz
  and Sea shanty (Europe).

The idents last 3 to 6 seconds and the podcast openings 10 to 12, all others 48 to 109; 47 pieces
loop. All passed the gate of `--add`, and none is a near-duplicate of any library piece or of
another new one, compared across all styles. The new styles are
defined in `styles-5.json`. Style labels and search words are translated in every language,
names and descriptions in fr, zh, es, ja and ko.

**M1 (owner approval, 2026-11-19).** The 1,100 pieces of the first three generator authors
("GPT 6 Astra high", "GPT 6 Astra xhigh", "GPT 6.1 Sol xhigh") were composed again by GPT-6.2
Astra at max effort (author "GPT 6.2 Astra max", 86 styles, jobs `m1-B01-max` to `m1-B11-max`)
and replaced in place: the same ids, names, descriptions, moods, uses, tags, loop and meter,
so translations and links stay valid. The 186 pieces a template or a video plan uses keep
their tempo and stay within 5 % of their length. Each new piece was written at its final
instruments and balanced to the library level at import, so Re-orchestration and Re-balance
below describe the passes over the pieces it replaced. The three old author names left the
catalogue's authors list.

**M2 (owner approval, 2026-11-19).** The next 135 are new pieces by GPT 6.2 Astra at
max effort (author "GPT 6.2 Astra max", as M1's, jobs `m2-B01-max` to `m2-B09-max`), 15 in each of the
nine styles that came with the Fable pieces, ids `<style>-01` to `<style>-15` beside
`<style>-f1`, so each of those styles now has 16 pieces. Their titles, descriptions, moods,
uses and tags were written inside the vocabularies; the intro of each piece is already in its
style. Each was rendered and balanced to the library level before the import; none was
dropped as a near-duplicate.

**Duet (owner approval, 2026-11-25).** Pieces from Duet, the outside agent that works from
our package, arrive as `pieces/<style>/<id>.gladmusic`, `<id>.meta.json` and
`<id>.report.json` (its gate's report: `ok`, `warnings`, and the render's `level` block with
`clippedSamples`, `peakDb`, `rmsDb`). They enter through the same `--add`, from a job folder
`out/<job>/` holding the three files of each piece and a `MODEL` file. The author is always
written from `MODEL`, never from the score's own `composer` or the report's, so a delivery
that names the wrong model is corrected at the import, and the library accepts any model name
there (`authorName`: `opus-5.5 medium` is "Claude Opus 5.5 medium"; nothing lists the
allowed authors, but a Claude model needs its effort, docs/spec/author-names.md). Duet still writes `.gladmusic` schema 1: the gate converts such a score
with `tools/gladmusic-schema1.ts` (`readOutsideScore`; docs/spec/music/format-ops.md, File
format) before it reads it, and the library stores schema 2. The classical sources and a
re-orchestration baseline are read the same way. Most classical sources are older still:
the development layout from before the compact format, in which a bar holds its tracks'
notes as objects (whatever its `schema` number says), and `meta` from before the common
metadata (`composer`, and `source` as an object with the URL, licence, edition and
deviations). `readOutsideScore` reads both: the bars are written in the current grammar,
`composer` becomes a composer author and `source` becomes `source`, the licence and
`transcription` (`fromSourceRecord`). The development layout's words have verses, not lyric
versions, and say no language: a sung piece's `classical/<id>.json` names it in `lyrics`,
the languages of its verses (`["de"]`: every verse is German; `["haw", "en"]`: verse 1 is
Hawaiian, the default, and verse 2 English, each a version of its own). So the full
`classical.ts` run reads every source and writes the files it wrote before. Where a source in
the current layout names no language (`und`), a re-import keeps the one the library's piece
names; the version's id stays `und` (`lyricLanguages`, 2027-01-01). Where the library's piece has
several versions, verse n of the source becomes the nth, as with `lyrics`.

The first three Opus 5.5 pieces (owner decision, 2026-11-25) are **new** pieces beside the
library's, ids `<style>-o1` as Fable's are `<style>-f1`: `corporate-o1` "Front Step
Morning" (the trial delivery, whose score said "Fable 5.2"), `lofi-o1` "Window Fog Sketches"
and `cinematic-o1` "Glasshouse Ascent" (the MS2 pilot). Their deliveries repeated the names
and descriptions of the GPT 6.2 Astra max pieces `corporate-01`, `lofi-01` and
`cinematic-01` ("Porchlight Conversation", "Rain in Graphite", "Kites Above Glass"), which
stay as they are, so the three got names and descriptions of their own at the import; their
translations come with the next translation batch. An earlier import that had let the trial
piece replace `corporate-01` was reverted.

**Opus policy (owner decision, 2026-11-26, after listening to the three Opus 5.5 pieces).**
`corporate-o1` "Front Step Morning", `lofi-o1` "Window Fog Sketches" and `cinematic-o1`
"Glasshouse Ascent" stay in the library. There is **no bulk re-composition of the library with
Opus**: Opus 5.5 is only slightly better than GPT 6.2 Astra max. A weak Astra piece may be
composed again with Opus, **one at a time, when it is found**. Superseded for Claude Opus 5.6
on 2026-12-22 (Astra pieces composed again by Claude Opus 5.6, below).

**All-purpose corporate loop (owner request, 2026-12-10).** One new piece by Fable 5.2 for
slides, product and explainer videos and a website's background: `corporate-f2` "Clear Runway"
(author "Claude Fable 5.2 medium", job `corporate-fable-two`): G major, 108 BPM, 40 bars
(88.9 s), a muted guitar arpeggio, Rhodes chords, round bass, a light kick with low claps on
two and four, a closed hat and an airy pad; a soft pluck and a shaker join for the eight bars
of the B section, the only lift; moods `confident`, `light`, `steady`; uses slides, video,
product-demo, background and ad; tags `business` and `technology`. Unlike the style's other
pieces it loops: bar 1 starts in the groove and bar 40 is the turnaround (Dsus4 to D, the bass
walking D, E, F# back to G), with no ending, ritardando or fade. The job was added from a
source folder whose `styles.json` holds only this style's definition. Its name and description
come with the next translation batch.

**Kites of Glass remake (owner decision, 2026-11-25).** The owner found the Tidewater album
story's music unpleasant; GPT 6.2 Astra at max effort (local Codex) composed `light-electronic-06`
"Kites of Glass" again at its tempo, key and length. After listening, the owner kept the old
piece and took the new one as a **new** piece beside it: `light-electronic-21` "Tines Over Still
Water" (author "GPT 6.2 Astra max", job `astra-kites`), an electric-piano melody over glassy
plucks, pad, a round bass and a soft kit, Db major, 112 BPM, 55.7 s, with the old piece's
moods, uses and tags. Its stored mix carries the gate's common gain (−0.67 dB), so it sits at
the library level; its name and description come with the next translation batch.

**Slide-deck underscore (owner request, 2026-12-10).** One new piece by Fable 5.2 made to sit
under a talk or a self-running deck: `presentation-underscore-f2` "Speaker Notes" (author
"Claude Fable 5.2 medium", job `presentation-underscore-fable-two`), the style's first piece
without drums and its slowest: E major, 84 BPM, 32 bars (91.4 s), electric piano, a two-bar
nylon guitar figure, finger bass, far-back strings and a few vibraphone notes; moods `calm`,
`steady`, `focused`; uses slides, background, study and video; tags `business`, `tutorial`. It
loops: bar 1 starts in the groove and bar 32 is the turnaround (B7sus4 back to E), with no
ending, ritardando or fade. The style is not in the generator's style files, so the job was
added from a source folder whose `styles.json` holds the style's definition. Its name and
description come with the next translation batch.

**Business-deck underscore (owner request, 2026-12-10).** One new piece by Fable 5.2 for
business updates, product decks and pitches: `presentation-underscore-f3` "Next Quarter"
(author "Claude Fable 5.2 medium", job `presentation-underscore-fable-three`): D major, 100 BPM,
32 bars (76.8 s), a muted marimba ostinato over a pedal D, felt piano chords, finger bass,
far-back strings and a soft shaker, with no kick or snare and no tune; moods `hopeful`,
`steady`, `focused`; uses slides, background and video; tag `business`. It loops: bar 1 starts
in the groove and bar 32 is the turnaround (A7sus4, the bass walking A, B, C# back to D), with
no ending, ritardando or fade. The style is not in the generator's style files, so the job was
added from a source folder whose `styles.json` holds the style's definition. Its name and
description come with the next translation batch.

**Slide-deck underscore for serious topics (owner request, 2026-12-10).** One new piece by
Fable 5.2 for research, teaching and reflective talks: `presentation-underscore-f4` "Open
Question" (author "Claude Fable 5.2 medium", job `presentation-underscore-fable-four`), the
style's slowest piece, without drums or a tune: between A minor and C major, 72 BPM, 24 bars
(80 s), a soft low-brightness piano in sparse broken chords, a warm pad, a low cello drone
and a rare celesta note; moods `calm`, `focused`, `reflective`; uses slides, background and
study; tags `tutorial`, `documentary`. It loops: bar 1 starts in the texture and bar 24
(Gsus4) turns back to the Am9 of bar 1, with no ending, ritardando or fade. The style is not
in the generator's style files, so the job was added from a source folder whose `styles.json`
holds the style's definition. Its name and description come with the next translation batch.

**Light electronic loop (owner request, 2026-12-10).** One new piece by Fable 5.2 for a
website's background, product videos, social clips and slides: `light-electronic-f2` "Soft
Launch" (author "Claude Fable 5.2 medium", job `light-electronic-fable-two`): Eb major, a key
the style lacked, 96 BPM, 32 bars (80 s), pad chords that swell in on every quarter like a
side-chained pad, a plucked ostinato in sixteenths grouped 3+3+2 over a pedal Bb, a warm sub
bass, a soft kick, a light snap, an offbeat hat, a shaker and a few glass bell notes, with no
tune; moods `light`, `dreamy`, `steady`; uses background, video, product-demo, social-media
and slides; tag `technology`. In B the pad holds instead of pulsing, the pluck thins to even
eighths and the kick plays beats 1 and 3, at the same level. It loops: bar 1 starts in the
groove and bar 32 is the turnaround (Bb7sus4 to Bb7, the bass walking Bb, C, D back to Eb),
with no ending, ritardando or fade. Its name and description come with the next translation
batch.

**Looping inspirational bed (owner request, 2026-12-10).** One new piece by Fable 5.2 for
brand and story videos, a website's about page and closing slides: `inspirational-f2`
"Where We Started" (author "Claude Fable 5.2 medium", job `inspirational-fable-two`): G major,
a key the style lacked, 88 BPM, 40 bars (109.1 s), felt piano broken chords, a soft pad and
bass, then picked acoustic guitar, warm low strings, a small piano motif and a light kick
and low tom, with no snare, cymbal or riser; moods `warm`, `hopeful`, `gentle`; uses video,
intro, outro, slides, background and ad; tags `inspiring`, `business`, `documentary`. It is
the style's first looping piece: the layers rise through the middle sixteen bars and step
back down over the last eight, bars 39 and 40 have bar 1's texture (piano, pad, bass), and
bar 40 is the turnaround (D7sus4, the bass walking D, E, F# back to G), with no ending,
ritardando or fade. The style is not in the generator's style files, so the job was added
from a source folder whose `styles.json` holds the style's definition. Its name and
description come with the next translation batch.

**Gemini 4 Neon additions (owner request, 2026-12-10).** Two original pieces by author
"Gemini 4 Neon xhigh" (job `antigravity-neon`, imported from a private source folder whose
`styles.json` holds `warm-acoustic` and `upbeat-pop`) fill two catalogue gaps: `warm-acoustic-n1`
"Kettle on Low" (`warm-acoustic`, Bb major, 92 BPM, 4/4, 32 bars, 83.5 s, looping, form A A' B A'',
fingerpicked steel guitar bed, quiet nylon guitar answering figure, soft piano chords, finger bass,
two cajon voices and shaker with no kick/snare kit, plus a calm low-mid flute two-bar motif that
rests in B; starts in the full groove on bar 1 with an `Eb/F` turnaround on bar 32 looping directly
back to bar 1 without intro, pickup, ritardando, fade or silence at the seam, with moods `warm`,
`relaxed`, `hopeful`, uses `background`, `video`, `vlog`, `slides`, `podcast`, `product-demo` and
tags `morning`, `travel`, `nature`, `tutorial`) and `upbeat-pop-n1` "Yellow Bike Bell"
(`upbeat-pop`, D major, 120 BPM, 4/4, 17 bars, 34.0 s, non-looping, glockenspiel hook doubled an
octave lower by clean guitar, offbeat electric piano chords, finger bass, kick, snare, hi-hat,
handclaps on 2 and 4 and a tambourine lift; hook from beat 1 with bars 1–8 cadencing on `D6` for a
16 s cut, bars 9–10 dropping drums to claps and bass, bars 11–16 returning fuller with tambourine
and bar 17 ending on a single staccato tutti hit with nothing ringing past the bar, with moods
`happy`, `bright`, `lively`, uses `social-media`, `ad`, `product-demo`, `intro`, `video`, `vlog`
and tags `technology`, `fashion`, `summer`, `party`). Both stored mixes carry `render.ts`'s common
gain (+3.992 dB and −0.193 dB) to sit at the library level (−16.5 dBFS RMS); their names and
descriptions come with the next translation batch.

**Gemini 4 Carbon loops (owner request, 2026-12-10).** Two original loops enter beside the
library's pieces through `--add` from job `antigravity-carbon` (author "Gemini 4 Carbon
high"), imported from a private source folder whose `styles.json` holds the `documentary` and
`cinematic` style definitions, balanced to the library level under the compressed master:
`documentary-c1` "Trace Elements" (A minor, 72 BPM, 4/4, 24 bars, 80.0 s; eighth-note muted
marimba ostinato, slow cello line, clarinet replies in B, harp colour, far-back string pad,
double bass on roots, soft toms and shaker; moods `curious`, `reflective`, `steady`; uses
`video`, `podcast`, `background`, `slides`, `study`; tags `documentary`, `nature`,
`technology`, looping across an `E7sus4` turnaround in bar 24 back to bar 1's `Am9`) and
`cinematic-c1` "Wide Morning Air" (Eb major, 66 BPM, 4/4, 16 bars, 58.2 s; spacious felt piano
motif, harp arpeggio shimmer, wide string pad and pad, cello, double bass, and a slow French
horn line in B; moods `hopeful`, `dreamy`, `calm`; uses `background`, `video`, `intro`, `ad`,
`product-demo`, `slides`; tags `inspiring`, `technology`, `nature`, looping across an `Ab/Bb`
suspended turnaround in bar 16 back to bar 1's `Ebadd9`). Their names and descriptions come
with the next translation batch.

**No Gemini 4 Neon below xhigh (owner decision, 2026-12-10).** Pieces composed by Gemini 4
Neon at medium or high effort are not kept: `solo-keys-n2` "Quiet Margin" (Neon medium, job
`antigravity-neon2`) was deleted with its file, entry and search text, and its author left the
authors list; `chillout-n4` "Slate Transit" (Neon high, job `antigravity-neon4`) was never added.
Neon xhigh and Gemini 4 Carbon pieces stay. These models ran in the Antigravity CLI; an
author names the model, never the tool (owner decision, 2026-12-10; docs/spec/author-names.md):
the MODEL file says `gemini-4-neon xhigh`, the import writes "Gemini 4 Neon xhigh", and the
pieces first imported as "Antigravity …" were renamed.

**Jazz lounge loop (owner request, 2026-12-10).** `jazz-lounge-c2` "Bistro Banquette" (author
"Gemini 4 Carbon medium", job `antigravity-carbon2`), a quiet cafe-jazz bed loop in
`jazz-lounge`: A minor, 88 BPM, 4/4, 16 bars (43.6 s), scored for a two-bar vibraphone motif,
syncopated electric-piano comping, two-feel and walking pizzicato double bass, and soft brushes.
Bar 1 opens in the full groove and bar 16 turns back through `Bm7b5` and `E7b9` to `Am9` for a
clean loop seam; moods are `cool`, `relaxed` and `cozy`, uses `podcast`, `vlog`, `background`,
`study`, `video` and `slides`, and tags `city`, `food` and `night`. The job enters via `--add`
from a private source folder whose `styles.json` holds `jazz-lounge`, balanced to the library
level; its name and description come with the next translation batch. After the owner's listen
(2026-12-10) the mix was brightened, then pulled back to a middle setting (a brighter and
slightly louder vibraphone; the electric-piano voicings an octave higher with a somewhat brighter
tine and harmonic setting; the brushes a little louder): the notes' pitch classes, harmony,
form, tempo, length and loop seam are unchanged, and the 1-4 kHz band (ffmpeg
`highpass=f=1000,lowpass=f=4000`, left channel, at -16.5 dBFS total) went from -33.1 dB to
-29.1 dB and the band above 4 kHz from -38.3 dB to -36.2 dB, against -26.8, -28.8 and -31.5 dB
(1-4 kHz) for `jazz-lounge-17`, `-f1` and `-01`.

**Bright lo-fi loop (owner request, 2026-12-10).** Added beside the existing `lofi` pieces:
`lofi-n3` "Open Notebook" (author "Gemini 4 Neon xhigh", job `antigravity-neon3`), in G major,
80 BPM, 4/4, 16 bars (48.0 s, form A B, loopable). The palette pairs a two-bar vibraphone motif
(stated in the first phrase of A, resting in the second and returning in B) with electric piano
9th, 11th and 13th chords, muted finger bass and a laid-back kit (`kickDrum`, `snareDrum` slightly
behind beats 2 and 4, and quiet `hiHat` with ghost notes). Its loop seam runs directly from bar
16's `D7sus4` to `D7` turnaround back into bar 1's `Gmaj9` full groove with no intro, fade,
ritardando or barline fill; stored track gains include the common balance shift (+4.191 dB) for
the compressed master. Moods are `light`, `warm` and `focused`; uses are `study`, `podcast`,
`slides`, `background`, `vlog` and `video`; tags are `tutorial`, `morning` and `technology`. The
job came through `--add antigravity-neon3` from a source folder whose `styles.json` holds the
`lofi` style, and its name and description come with the next translation batch.

**Astra pieces composed again by Neon xhigh (owner decisions, 2026-12-10).** Eight of the
weakest "GPT 6.2 Astra max" pieces, chosen without listening from a structure scan ranked within
each style (copied bars, static harmony, melody variety and range, repeated notes, chord likeness
to the style's other pieces) and the gate metrics, were composed again by Gemini 4 Neon xhigh
(author "Gemini 4 Neon xhigh", one job each, `antigravity-neon-x-<id>`) and replace them
through `--add` under the same id: `thai-southeast-asian-09` "Apricot Window Afterglow",
`korean-traditional-05` "Apricot at Dawn", `thai-southeast-asian-03` "Rain on Silk Refrain",
`klezmer-03` "Apricot Lamplight" and `samba-07` "Courtyard Pendulum", then, after the owner's
listen, `game-town-09` "The Mill Counts Twice", `jazz-lounge-13` "Lemon Windowseat" and
`chiptune-15` "Teacup Trapdoor". Each keeps its id, name, style, moods, uses, tags, tempo, key,
meter and form shape (bar count, length within 5 %, an intro and ending or the loop); the notes
are new. None of the eight is used by a template or a video plan.
A description that no longer fits was rewritten, and its translations come with the next
translation batch; the names stay.
Eight more, the next of the same ranking, followed on 2026-12-11 (owner request):
`game-racing-05` "Licorice Hairpin", `tango-08` "Threads in Blue", `pastoral-12` "Copper
Weathercock Refrain", `solo-keys-05` "Honey on Oak", `neo-soul-19` "Kite Above Rooftops",
`neo-soul-13` "Stillwater Letter", `funk-05` "Velvet Overpass" and `synthwave-20` "Obsidian
Marble Run". These keep every metadata field, the description and instruments included, so
their translations stay valid; only the notes are new.
Six more were composed again by GPT 6.3 Astra max (author "GPT 6.3 Astra max", one job each,
`dot-astra63-<id>`, owner request 2026-12-11, delivered by Dot) and replace the GPT 6.2 Astra max
pieces through the same `--add`: `house-07` "Iron Halo", `funk-14` "Rubber Rocket",
`meditation-04` "Linen Keepsake", `game-battle-10` "Saffron Fireworks", `samba-05` "Paper
Pinwheels" and `reggae-02` "Postcard Radio". Every metadata field is kept and the notes are new;
none is used by a template or a video plan.
All the other GPT 6.2 Astra max pieces were composed again by GPT 6.3 Astra max (author "GPT 6.3
Astra max", jobs `dot-mus2-<id>`, owner request 2026-12-12, delivered by Dot in six lanes of
batches of ten): every metadata field kept, the notes new.
The 79 pieces that a template, a video plan, a test or a doc depends on by id were composed again
by GPT 6.3 Astra max too (author "GPT 6.3 Astra max", jobs `dot-mus3-<id>`, owner request
2026-12-12, delivered by Dot in six lanes of batches of five), with the timing skeleton of the old
piece kept: the tempo map, the meter and length of every bar, the bar count, the bar where each
section starts, the loop setting and the render length (within 0.05 s), and an accent or a new
section on every bar where a film template cuts to the piece. Every metadata field is kept, so
the templates, the tests and the catalogue stay valid.
The 88 pieces of these two packages whose first GPT 6.3 Astra max version failed the
playability test (a wind or bowed leap of more than an octave within a beat, a clarinet note out
of range), so that the GPT 6.2 Astra max piece stayed in the library or was put back, were
composed again once more by GPT 6.3 Astra max (jobs `dot-musr-<id>`, owner request 2026-12-12,
delivered by Dot in six lanes of batches of five): every metadata field kept except the author,
the byte size and the length (within 5 %), `game-romance-04` with its timing skeleton and film
cuts kept as above. No GPT 6.2 Astra max piece is left in the library.
Eight video scores (below) by GPT 6.2 Astra xhigh, chosen as likely weak and likely heard (the
same structure scan, each score ranked against the other video scores, weighed by how common
its style and uses are; each is the soundtrack of one video template), were composed again by
Gemini 4 Neon xhigh (author "Gemini 4 Neon xhigh", one job each, `antigravity-neon-x-<id>`,
owner request 2026-12-16) and replace them in the shard through the same `--add`:
`video-score-115` "A Bite in Motion", `video-score-168` "Week in Good Order",
`video-score-102` "Keep the Warmth In", `video-score-064` "Three Colours, One Ruler",
`video-score-030` "An Unrolled Room", `video-score-153` "A Page Held Open", `video-score-039`
"Counter Print" and `video-score-020` "Along the Keybed". Every metadata field is kept, and so
is the timing its template is cut to: every bar keeps its meter and tempo, so the bar starts and
the length stay the same, and each scene cut and each restart of the template's music clip lands
on an accent or a section start. Only the notes are new.
Fable 5.2 composed again 101 more Astra pieces, chosen as likely weak and likely heard from the same
structure scan (each ranked within its style, weighed by how common its style and uses are and
whether a template uses it; author "Claude Fable 5.2 medium", one job each, `fable-<id>`, owner
request 2026-12-17; the picks that had not started when the owner stopped the batch keep their Astra
version, and so does `documentary-11`, whose new score broke the playability rule). They replace the
old versions through the same `--add`: 77 GPT 6.3 Astra max pieces of the
main catalogue, `afrobeat-09` "Ink in Motion", `ambient-04` "Reed and Ruler", `ambient-08` "Kite
Seeds", `arabic-01` "Glass at Dusk", `bollywood-07` "Rain on Paper", `bossa-nova-05` "Postcard Under
Glass", `c-pop-01` "Sunlit Paper", `caribbean-01` "Letters in the Awning", `chillout-03` "Graphite
Current", `chillout-09` "Lantern Under Leaves", `chillout-16` "Two Cups Cooling Revisited",
`chiptune-04` "Cartridge Afterglow", `cinematic-05` "Amber in a Drawer", `cinematic-06` "Amber
Correspondence", `cinematic-11` "A Well of Sky", `cinematic-20` "Clockwork Fireflies",
`corporate-09` "Cloud Correspondence", `country-bluegrass-02` "Creekglass", `dancehall-02` "Windows
After Rain", `documentary-09` "Air Between Winters",
`flamenco-01` "Apricot Courtyard Revisited", `funk-13` "Pocket Pinwheel Variation",
`game-adventure-01` "Obsidian Footbridge", `game-jingles-03` "Button Orchard", `game-jingles-05`
"Marble Swagger", `game-menu-02` "Chrome Courtyard", `game-puzzle-04` "Magnetic Shelves",
`game-romance-04` "Paper Moons Touch", `gamelan-02` "Folded Letter", `gamelan-03` "Kites Above Rain
Echoes", `german-oompah-01` "Chestnut Shade", `greek-01` "Apricot Courtyard Interlude",
`hawaiian-01` "Light Through Sailcloth", `house-04` "Lantern Parade", `house-10` "Midnight Viaduct",
`house-13` "Kites at Noon", `irish-folk-01` "Reeds at Dusk", `j-pop-anime-04` "Amber Teacups",
`japanese-city-pop-01` "Glass Balcony", `jazz-lounge-01` "Rain on Porcelain", `jazz-lounge-02`
"Apricot Staircase", `jazz-lounge-06` "Rain on Brass", `k-pop-01` "Amber Windows Echoes",
`korean-traditional-04` "Two Quiet Threads", `light-electronic-21` "Tines Over Still Water",
`lofi-01` "Rain in Graphite", `lofi-08` "Reeds Under Glass", `lofi-09` "Apricot Skylight", `lofi-19`
"Button Sparrows", `mariachi-03` "Petals on Glass", `meditation-07` "Windowsill Letter",
`meditation-11` "Tideglass", `neo-soul-04` "Paper Lanterns", `neo-soul-12` "Walnut Halo",
`pastoral-08` "Reedglass Pond", `persian-04` "Folded Sunlight Interlude", `polka-waltz-04` "Amber
Window Seat", `presentation-underscore-10` "Between Syllables", `presentation-underscore-11` "Cursor
at Rest", `reggae-02` "Postcard Radio", `reggae-15` "Sunward Steps", `samba-01` "Folded Sunlight
Refrain", `solo-keys-01` "Paper Lantern Lake Encore", `solo-keys-08` "Two Warm Cups", `solo-keys-11`
"Porcelain Compass", `south-african-01` "Apricot Courtyard Afterglow 2", `suspense-01` "Lanterns
Above", `suspense-03` "Dust on Glass", `swing-big-band-04` "Two Yellow Chairs", `synthwave-01`
"Chrome Afterglow", `tropical-house-07` "Glasswater", `tropical-house-10` "Open Shutters",
`upbeat-pop-01` "Peel the Corner", `upbeat-pop-06` "Wrong Sock First", `upbeat-pop-08` "Flip the
Sign", `warm-acoustic-05` "The Joiner's Pencil" and `warm-acoustic-14` "The Cedar Keepsake", and 24
GPT 6.2 Astra xhigh video scores, `video-score-003` "The Quiet Between Corners", `video-score-009`
"Opening at the Quay", `video-score-021` "Ink, Broth, Neon", `video-score-022` "Palette Weather",
`video-score-040` "Three in the Basket", `video-score-046` "Quay Four After Dark", `video-score-048`
"Lakeside Paper Pass", `video-score-066` "Paper for Two", `video-score-069` "One Street, Many
Pages", `video-score-091` "Leaves at the Door", `video-score-096` "Relay Cadence", `video-score-097`
"Three Postmarks", `video-score-098` "The Grain Holds", `video-score-110` "Two Ways to Light",
`video-score-120` "Outside and Inside", `video-score-131` "Window, Close and Wide",
`video-score-144` "Ink, Aisle, Atlas", `video-score-149` "Compass of One Room", `video-score-169`
"Three Snow Lines", `video-score-177` "Canvas and Brass", `video-score-179` "The Bevel of Light",
`video-score-185` "Two Folds, One Thread", `video-score-190` "Year in Small Moves" and
`video-score-194` "Light Arrives in Pieces". Every metadata field is kept; the video scores and
`chillout-03`, `country-bluegrass-02`, `funk-13`, `game-romance-04`,
`light-electronic-21`, `lofi-08`, `polka-waltz-04`, `swing-big-band-04` and `warm-acoustic-05`,
which a film template is cut to, also keep their timing skeleton and an accent or a section start on
every cut. Only the notes are new.
Thirty more pieces, chosen as likely weak and likely heard from the same structure scan of the
release candidate, were composed again by Gemini 4 Neon xhigh (author "Gemini 4 Neon xhigh", one
job each, imported as `neon-<id>`, owner requests 2026-12-16 to 2026-12-18) and imported
centrally, one `--add` per catalogue. Neon's version wins: `video-score-011` and `video-score-171`
replace Dot's MUS4 scores (below); the other 28 replace the GPT 6.3 Astra max or GPT 6.2 Astra
xhigh scores that MUS4 and MUS5 had left in place. Fifteen pieces of the main catalogue,
`ambient-15` "Silver Minnow", `chillout-18` "Photographs in Blue Refrain", `cinematic-09` "Kites
Above Slate", `corporate-02` "Ribbon in a Drawer", `corporate-12` "Honeyed Window",
`documentary-02` "Ink Beneath Gold", `documentary-15` "River Divides", `house-12` "Cobalt
Terrace", `jazz-lounge-10` "Wool and Walnut", `light-electronic-12` "Paper Halo",
`light-electronic-20` "Silk Airship", `lofi-10` "Indigo Pendulum", `presentation-underscore-04` "A
Quiet Checkbox", `solo-keys-13` "Frosted Atrium" and `solo-keys-15` "The Spare Chair", and fifteen
video scores, `video-score-004` "Eighty-Turn Loaf", `video-score-011` "A Ribbon for Five",
`video-score-013` "Missing Edge of Light", `video-score-054` "The Folded Menu", `video-score-081` "A
Spring Together", `video-score-093` "The Monthly Grind", `video-score-108` "Reading the Squares",
`video-score-124` "Resonance in a Notebook", `video-score-132` "Ink, Then Colour",
`video-score-139` "Across the Quad", `video-score-146` "Folded Around the Flowers",
`video-score-148` "One Hand to Midnight", `video-score-155` "Scanned and Sent", `video-score-171`
"Follow the Clues" and `video-score-199` "Across the Frost Line". Every metadata field is kept:
only the author, the byte size and the length change, the length by at most 0.2 s; the video
scores keep their template's timing and an accent on every cut. Only the notes are new.
Six more main-catalogue pieces by Gemini 4 Neon xhigh, the best-ranked in styles the thirty did
not cover, followed in a second central import (owner requests, 2026-12-18): `bossa-nova-08` "Moonlit Kites",
`game-puzzle-01` "Marble Doorway", `hawaiian-07` "Canvas in Sunlight", `meditation-08` "Porcelain
Hearth", `synthwave-12` "Postcards from Saturn" and `upbeat-pop-02` "Apricots by Bicycle". Each
replaces the GPT 6.3 Astra max score of MUS5 (below); every metadata field is kept and the length
is unchanged.

**Three pieces composed again by Claude Opus 5.6** (chosen by listening, 2026-12-22):
`c-pop-07` "Paper Boat Home" ("Claude Opus 5.6 max"), `suspense-20` "Under the Grating" and
`irish-folk-08` "Last Paper Lantern" (both "Claude Opus 5.6 xhigh") replace the GPT 6.3 Astra max
scores of MUS5. Title, description, style, moods, uses, tags, tempo, key, meter and loop are
kept, so the translations stay valid; the instruments of the last two change.

**Astra pieces composed again by Claude Opus 5.6** (owner decision, 2026-12-22). Every piece that
was still by "GPT 6.3 Astra max", 1,119 of the main catalogue and 152 video scores, is replaced by
a new one by "Claude Opus 5.6 xhigh" under the same id (Pieces composed again, below), so none by
Astra is left, `light-electronic-06` included. Name, description, tags, key, meter and loop stay.
The description decides the instruments; the few descriptions whose instrument the new piece does
not have name the new one, with their translations. The pieces a film is cut to keep every bar,
section start and accent on a cut.

**Video scores composed again (MUS4, owner request 2026-12-16).** The other GPT 6.2 Astra xhigh
video scores are composed again by GPT 6.3 Astra max, delivered by Dot one zip per
batch (`gladoffice-dot-MUS4-lane<N>-b<NNN>[-r<k>]-delivery-<date>.zip`, each piece
`<id>/<id>.gladmusic`, `<id>/<id>.report.json` and `<id>/REPORT.md`, and `SHA256SUMS`).
They were checked and imported by a script for these zips, which Pieces composed again (below)
replaced.
Dot delivered 191 in 42 batches (2026-12-17), all of which passed. 154 were imported (jobs
`dot-mus4-<id>`). 37 were held back: the 24 that Fable composed meanwhile, and 13 that Gemini 4
Neon xhigh has since composed again (owner decisions, 2026-12-17; imported 2026-12-18, above).

**Main-catalogue pieces composed again at reasoning effort max (MUS5, owner decision
2026-12-17).** Every library piece was to be composed by GPT 6.3 Astra max with reasoning effort
max, and the earlier reports could not prove the effort of each piece. So every main-catalogue
piece of the author "GPT 6.3 Astra max" was composed again by GPT 6.3 Astra max at max: 1,203 of
the 1,220, all but the eight that Gemini 4 Neon xhigh composed, the eight the owner gave to Claude
and `light-electronic-06`, which the owner kept then. Dot delivered them in six lanes of batches of
five (243 zips, 2026-12-17). Each piece's REPORT.md holds exactly one worker line,
`worker: GPT 6.3 Astra max`; a piece with any other line is refused. 1,126 were imported (jobs
`dot-mus5-<id>`, one `--add` run and one commit per lane). 77 were held back because another
version wins: the 70 of them that Fable composed (above), and `chillout-18`, `documentary-02`,
`house-12`, `light-electronic-20`, `lofi-10`, `presentation-underscore-04` and `solo-keys-13`,
which Gemini 4 Neon xhigh has since composed again (above); the six Neon pieces of the second
central import (above) later replaced their MUS5 scores. Each piece keeps every metadata
field (the translations stay valid) and its length within 5 %; the 65 imported pieces that a
film, a test or a document depends on by id keep the timing skeleton of MUS3 (every bar's meter,
length and start, the section starts, the render length within 0.05 s, and an accent on every
film cut).
Every piece passed `check`, the playability rules (`play-check`), the structure targets and the
near-duplicate test against its style, the old piece included; Dot's render numbers were taken
from its report, and the pinned pieces and a fixed 10 % sample were rendered and accepted again,
every line equal to Dot's.

**Pieces composed again.** `scripts/recompose.ts <folder> --author "<name>" --replaces "<name>"
[--write]` (`bun run --filter @gladoffice/music-library recompose -- …`) puts new scores in the
place of library pieces under the same ids. The folder holds `<id>.gladmusic` and
`<id>.report.json` of each piece. A piece is refused unless the library has it by the author
`--replaces` (or by the new one: a corrected score may come again); it passes the import gate
with its catalogue entry as the meta; its one author is `--author` and its title the old name;
a description in the file is the library's; it has no source, licence or lyrics; every track is
playable and in range (Re-orchestration, never waived); no
catalogue field changes but the author, the byte size, the instruments, and the length and main
tempo by 5 % at most; a tempo the description states stays. So the name, description and tags stay, and their translations with them. A video score
also keeps every bar's meter, length, section start and start time (within 1 ms) and its master
block, as its film is cut to them. The stored file holds the title and the author alone, its
tracks named by instrument (Track names after re-orchestration). `--add`'s own step then runs in
memory and refuses a near-duplicate. Without `--write` nothing is written; with it, the pieces
that pass replace the old ones. The accents on each film cut are not checked here: they need the
rendered sound.

**Video scores (owner decision, 2026-11-25).** A piece whose meta says `"collection":
"video-score"` is a video score (Collections, Video scores): the soundtracks composed for the
video templates, ids `video-score-001`, … . It still names an ordinary `style` (an existing
style id) and enters through the same `--add` with the same gate, author and normalising; the
gate refuses any other `collection` value (`unknown collection <value>`). Its near-duplicate
check (step 3) runs against the library's pieces of its style, the main library's and the
shard's alike, and its name must be free across both. `writeIndex` writes it into the shard
(Served files, `video/`), never into the main catalogue; its file is in `pieces/` as every
piece's. A full import keeps the shard: its pieces whose ids the source's jobs do not have stay
with their files, entries and descriptions, their names reserved before the duplicate-name
step, so a source piece with such a name is the one renamed; a source job that has a shard id
imports it again. The classical step, the tags, track names and translations read and write
the library through `readIndex`/`writeIndex`, which join and split the shard, so each keeps it.

### Classical pieces

Public-domain works converted from ready encodings or restored from scans (owner, 2026-10-24) follow the import policy of
[music.md](music.md) (Classical and public-domain imports) and join the generated
pieces through `scripts/classical.ts` (`bun run --filter @gladoffice/music-library
classical`), which the import also runs at its end, so a re-import keeps them.
`classical/<id>.json` holds, per piece, the library meta (name, description, style,
moods, uses) and `from`, the path of its finished `.gladmusic` under the classical
source folder (default `classical/` in that import source folder,
outside the repository; `--source <dir>`); `classical/<id>.repairs.json` is its repair
record, the file `meta.transcription.record` links to. Ids start with `classical-`
(`classical-pachelbel-canon`).

No AI reads printed scores (owner decision, 2026-12-11; any model or agent, no exceptions):
a new classical piece comes only from an existing digital encoding (PDMX, OpenScore,
Hauptstimme, Mutopia, MusicXML), imported and cross-checked by scripts, and a piece with no
digital encoding is not in the library. The pieces an AI already read follow AI-transcribed
pieces below.

- **Gate.** The score passes `parseMusicFile` and `checkScore` with no issue, has
  a source (`meta.source`) under CC0 or in the public domain, as are its other sources
  (`meta.transcription.others`), and has no deviation without
  `explained`; otherwise the script fails and writes nothing.
- **Ready-encoding batches (owner, 2026-10-26).** Import now the 144 `top200`
  entries marked `needs review`, excluding the already imported Canon and the three OMR
  entries `traditional-mo-li-hua`, `okano-furusato`, `traditional-sakura`, and the 87
  `top500` entries marked `converted; needs review`. Deferred and unusable entries stay
  out. `scripts/classical-batches.ts` selects those entries and writes their metadata
  and source records, preserving existing curated names and popularity scores when
  rerun. This specific batch may retain its existing score-check issues
  and unexplained conversion deviations while the owner's listening remains pending;
  both lists are kept verbatim in each repair record's `review`, with the decision date
  and batch. The gate accepts only those recorded issues and deviations, never a new
  problem or a non-free source. It does not mark a deviation explained or invent repairs.
  An owner override (music.md, Owner overrides) adds its `corrected` row to the score's
  deviations and to the record's list alike.
  The work, composer dates, publication evidence, encoding edition/licence, piano-version
  contributors and credits are retained in the record. The library meta names its work,
  composer, period, moods and uses; instrument, tempo and length facets use the score.
  No notes, instruments or mix are changed. Source lists have no mood tags: broad moods
  use their tempo (calm below 80 BPM, flowing below 120, energetic otherwise) and mode
  (reflective in minor, bright otherwise). Uses are background and study. Scores remain CC0 under `LICENSE-CONTENT`.
- **Descriptions (owner, 2026-11-19).** The listener's description (`description`, shown
  under the name and searched) says in one or two English sentences what the piece is (its
  form and instrumentation), its character and typical uses, grounded only in the
  metadata: work and movement, composer, period, key, meter, tempo, length, instruments,
  moods, uses and the scoring and section of the source note; no history, dates, anecdotes
  or praise. The encoding's source note (scoring, selection, edition and licence) moves to
  `sourceNote` beside it, and the repair record keeps the full provenance.
  `scripts/classical-batches.ts` keeps a curated description on a rerun and rewrites only
  `sourceNote`. The first descriptions were written by the bulk labeller (Codex, AGENTS.md)
  under a validator that refuses archive words, years and numbers not in the metadata, and a
  sample of 30 was reviewed against the metadata. A translation whose English name is
  unchanged keeps serving its name (`nameSource`, the name's own hash) with the English
  description until the translators return the new description; `translations.ts extract`
  offers such a piece with its name filled in.
- **Popularity (owner, 2026-10-26).** Every classical metadata file has an explicit integer
  `popularity` from 0 to 100, carried into the catalogue. It estimates worldwide public
  familiarity today: recognisable melodies, recordings/streaming, concert programming,
  and film, advertising or ceremonial use. Judge the specific movement or excerpt,
  not the parent work or composer. Scores are editorial estimates, not measured market
  shares; `reports/popularity.md` lists every id, name, score and short reason, highest
  first (catalogue order breaks ties). Generated originals omit the source field and
  have popularity 0; an absent catalogue field also means 0.
  Report titles match the current catalogue names, including non-Latin titles;
  the reasons and other report prose remain English.
- **Author** is the composer (the `composer` author, "Johann Pachelbel"), not a model. It is
  a registry name (Composer names, below); the script refuses a composer the registry
  does not list.
- **Key** (2026-10-28, MCP test pass). The ready encodings name a key signature's major
  key when the source gives no mode (Moonlight Sonata's four sharps came out as E major),
  and a few lost the signature. `key` in the meta names the opening key ("C# minor"); the
  record's `presentation` lists it as `{ field: "key", from, to, why }` with the source's
  name, and the script refuses a `key` the record does not list. The bulk import sets it
  itself when the title names a minor key whose signature the score carries and the last
  bar's bass is that key's tonic (`titledMinorKey`); a title in a minor key that fails
  either test gets a `key` in its job only after a look at the notes. Only the score's opening
  key changes (`global.key`, the signature drawn and the catalogue's key); the notes and
  later key changes stay as encoded. The broad moods follow the corrected mode and the
  main tempo (the facet table's `bpm`).
- **Tempo and length** come from the score's tempo map (the facet table's `bpm` and
  `seconds`): the Pathétique's Grave introduction at 33 BPM had named the movement's
  tempo and made it 38 minutes long.
- **Unchanged.** The mix (presets, gain, pan, reverb send, master) is kept as the
  owner approved it; the score is only normalised (title set, `serialize`). Neither
  near-duplicate detection nor renaming applies; a name already taken is an error.
- **Track and section names.** A track is named by its part ("Violin I", "Cello",
  "Flute", "Soprano", "Right hand"), never by the instrument that plays it, which the
  instrument setting shows (owner rule, 2026-11-02). `partNames`
  (`scripts/part-names.ts`) derives the names from the source's mechanically: score part
  names in any language become the standard English part ("Violino I." → "Violin I",
  "Kontrabass" → "Double bass", "바이올린, 1st Violins" → "Violin I"); LilyPond staff and
  voice ids name a keyboard part's hands ("up:", "rh", "upper", "treble" → "Right hand",
  "downII" → "Left hand 2"); a keyboard part's staves ("Piano 1", "Piano 2") are "Right
  hand" and "Left hand" (an organ's third "Pedal") when it is the piece's only piano,
  harpsichord or organ part, else they carry the part ("Harp right hand", "Piano II
  left hand"); transpositions, tunings and counts go ("Bb Clarinet 1" → "Clarinet 1",
  "Timpani in D, A" → "Timpani", "2 Oboes" → "Oboe") unless two parts of one name differ
  only by them ("Clarinet in A", "Clarinet in B♭"); other parts of one name are numbered
  I, II, III; "Bass" is a voice only beside other voices, an orchestral "Basso" stays.
  `trackNames` and `sectionNames` in the meta (id → name) rename where the source's name
  says nothing of the part (a General MIDI program name, "one:" to "fourteen:", a hymn's
  "upper" and "lower" staves: "Soprano and alto", "Tenor and bass"); notes and mix stay
  as they are. Every such rename is listed in the repair record's `presentation`, with
  the old and new name and why, so the record shows it is not a note change. A
  `trackNames` override is also how a name is chosen on purpose, and the part-name rules
  never rewrite or number it (`partNames` keeps a track marked `fixed` as it is, and a
  name of the form "Piano (Violin I)", a part played on another instrument, stays; where both
  names are the same part, "Singstimme (Voice)", it is the part named in two languages and
  becomes the part's name, "Voice"). The
  Canon's first track, the Violin I part played on piano, is "Piano (Violin I)" and its
  one section, "Canon in D restored" in the restoration, is "Canon" (owner, 2026-10-25;
  the 2026-11-02 pass had wrongly made it "Violin I", restored the same day). The 2026-11-02 pass
  renamed 924 tracks in 226 pieces; every renamed piece's score and arranged output are
  identical apart from the names (`classical tracks are named by their parts, never by
the instrument that plays them`, `every classical track name is a part name, and only
names changed (owner, 2026-11-02)`). The editor shows the standard part names in the
  interface language (music/editor.md, Tracks in the panel).
- **Names (owner, 2026-10-27).** Every classical piece uses its best-known name.
  A famous popular name comes first, followed by an em dash and the formal work:
  "Ode to Joy — Symphony No. 9, Op. 125, IV", "Air on the G String — Orchestral
  Suite No. 3, BWV 1068, II", "Moonlight Sonata — Piano Sonata No. 14, Op. 27 No. 2, I"
  and "Clair de lune — Suite bergamasque, III". Use the title English-speaking
  listeners know, retaining an original-language title when customary (Für Elise,
  Eine kleine Nachtmusik, Ave Maria). A well-known formal title stays short, as in
  "Canon in D" or "Goldberg Variations, BWV 988 — Aria". Without a popular name,
  keep the formal title and catalogue numbers, with movements after a comma
  (", I" or ", II Largo"). Carols and hymns lead with their familiar title
  ("O Holy Night (Cantique de Noël)", "Silent Night"). Do not include composers,
  edition credits or publication details in list names; source records retain them.
  The catalogue, opened score title and popularity report use the same name.
- The script replaces the piece's entry in `library/` (file, catalogue, search text)
  and leaves every other piece as it is. A replaced entry keeps what labelling gave it
  (Tags): the old entry's tags and its uses beside the meta's, as `scripts/tags.ts apply`
  writes them. `--only <id>[,<id>…]` adds or replaces only the
  named pieces; every other piece, classical or not, keeps its file and entry.
- **Happy Birthday to You (owner decision, 2026-12-03).** `classical-hill-happy-birthday`,
  "Happy Birthday to You", composer Mildred J. Hill (died 1916), Folk and traditional,
  popularity 99. Melody and piano part are transcribed by hand, note for note, from her
  Good-Morning to All in _Song Stories for the Kindergarten_ (Chicago: Clayton F. Summy Co.,
  1896, p. 3; first edition 1893), the public-domain scan at the Internet Archive; no modern
  engraving or arrangement. It is the one piece read by eye rather than converted or OMR-read
  (music/interchange.md, Which pieces), by the owner's order; the repair record lists the print
  bar by bar. As the song is sung, and only there: the four upbeats
  are two eighths instead of a quarter (voice and the right hand that doubles it), the name
  (bar 6, beat 2) has a fermata, and the voice carries the traditional birthday words (its
  English lyric version) with the neutral name "friend" held over two notes; each change is a `corrected` deviation that
  names the owner decision. Key G major (the print's), 112 BPM for "Brightly". The words are
  traditional (Marya v. Warner/Chappell, 2015, settled 2016); a few countries with terms longer
  than life plus 70 years (Mexico, life plus 100) may protect the melody until about 2046, which
  the owner accepted. Tags `birthday` and `party`. Its name and description are translated into
  zh, fr, es, ja and ko, and the composer name into the 19 languages (TR39, 2026-12-07). Acceptance
  (`tests/classical.test.ts`): `Happy Birthday is the 1896 print's melody and piano part, split
only at the upbeats (owner, 2026-12-03)`.
- **The Canon's structure** is checked in the tests: Violin II repeats Violin I four
  bars later and Violin III eight bars later, and the cello repeats the four-bar ground,
  in every bar except the **final cadence** (bars 113–114). The cadence is exempt because
  the manuscript (p.3, system 2; the bass on p.1, system 1) and Seiffert (bar 57) end
  all parts together on one short note and rests: a strict canon and an endless ground
  cannot both stop there. The exemption is exactly that: each string part plays one
  note at the start of bar 113, then rests to the end. The harpsichord's lowest note equals the
  cello's on every half bar, except the bars the record lists as muted and the final
  cadence (its D2 is printed an octave below the cello).

### Re-import with the current importers (2026-12-11)

The 233 pieces were re-imported from their recorded sources with the importers of 2026-12-11 and
compared note by note (`tmp/classical-reimport`, outside the repository). Owner rule: an existing
piece changes only when that is certain. 146 pieces whose re-import has the same notes, bars, marks
and form as the library score, and are not one of the six with owner overrides or repairs, take the
re-import's report, explained again by the harmless-deviation rule (and their records'
`review.deviations` and `scoreIssues` with it), and, in 8 sung pieces, the words the importer now
keeps, with their languages in the meta's `lyrics`. Their source score is
`<classical source>/reimport-a/<id>.gladmusic`; tracks, mix, master, names, keys and every note stay
as they were (a script compares each library file with the one before). Every other piece is
unchanged: notes that differ (class B, 43, listed in `TODO.md` for the owner), marks or bar fields
that differ (37), a changed tempo or track (A!, 5), words that are not lyrics (Ave verum's stray
dots), and Happy Birthday (no raw source).

Class B (owner decision, 2026-12-12): a class-B piece takes the current importer's notes from the
same recorded encoding when a script shows, against the notes read straight from that encoding
(MusicXML or MIDI, digital data only), that the new import loses no note the library score had and
every difference is one of the importer's improvements: notes it used to drop (more than four
voices, arpeggios, notes past a padded bar), pickups and irregular bars as long as the source
writes them, tuplet and tie lengths, and kept words. The library score's tracks (names,
instruments, mix), master and meta stay; the source score is
`<classical source>/reimport-b/<id>.gladmusic` and the record's `review` follows its report. The
five pieces with an owner percussion override (Beethoven 9/IV, Carmen, Jupiter, William Tell,
Danse macabre) take the import plus the same `corrected` record, re-applied by script: the
corrected track must equal the library's and every other track the import's. A piece whose new
import drops a note the library has (a nested tuplet, a silenced placeholder note) keeps its
score, as does the Canon (its library score is a restoration from three encodings, not an import).

When the check's ranges reached the instruments' standard ranges (music/format-ops.md, Check), 32
ready-encoding records' `review.scoreIssues` were refreshed to what `checkScore` now finds: the same
notes, range warnings gone or naming the new range; a script refused any issue at a note the record
did not list.

### Verification

Coordinator, 2026-12-11. Every classical meta (`classical/<id>.json`) says how its notes were
verified, `verification`, one of:

- `cross-checked`: two independent encodings, or two prints, agree;
- `curated`: one encoding from a curated CC0 corpus (OpenScore, Hauptstimme) alone;
- `settled`: a near-agreeing pair whose differing bars were resolved by a majority of
  independent encodings or by two agreeing readings of a print (Cross-checked bulk import);
- `single-source`: one encoding, or one print.

The import refuses a meta without it, and the Duet imports use the same field. The 233 pieces
before the bulk import were given it from their source notes and records: `curated` for an
OpenScore or Hauptstimme encoding, `cross-checked` where the record shows an agreeing second
encoding or print, else `single-source` (Happy Birthday: `single-source`, one print). Nothing
else in those pieces changes. Acceptance (`tests/classical.test.ts`): `every classical piece
says how its notes were verified`.

### Cross-checked bulk import

Owner decisions, 2026-12-11 (all "as recommended"): the classical collection grows beyond its
233 pieces (Duet's MuseScore 3 deliveries, and bulk imports). The collection has no target count
(owner decision, 2026-12-18: the earlier "about 1,000 pieces" is dropped; the library holds
2,171 classical pieces after bulk13); it takes every piece that passes the gate below, and the rows held there
stay open (More sources, Classical residue). The first
bulk batch takes up to 300 new pieces from the cross-checkable rows of the survey
(`recommended-new.csv`: works with at least two independent encodings, ranked by fame, not
already in the library or in Duet's list). `scripts/classical-bulk.ts` does it, repeatably,
from a job file outside the repository (`--jobs <file>`, default
`<classical source>/bulk1/jobs.json`):

- **Sources.** PDMX (MuseScore user files, PDMX v9) is accepted when its per-score licence is
  CC0 or Public Domain with no licence conflict, and the composer and any arranger or editor
  died in 1955 or earlier and the work was first published in 1930 or earlier (US rule;
  music/interchange.md, Which pieces). OpenScore Lieder and Hauptstimme (OpenScore orchestral
  movements, scores CC0) are accepted as before. Mutopia LilyPond files came later, through
  python-ly (More sources, below).
- **Cross-check.** Each piece is imported from one encoding, the _primary_, and compared with
  a second, independent encoding of the same movement (not a copy: another MuseScore score, or
  another source). `crossCheck` (`scripts/cross-check.ts`) compares the written notes as they
  are played (every repeat and jump followed, ties joined, the first note at beat 0; marks
  that change how a note is played but not which note is written are left out: articulations,
  ornaments, tremolos, pedal, arpeggios, slurs, techniques, dynamics). A pitch doubled at the
  same time and length by two parts counts once. The two agree when every note, by pitch,
  onset and duration in beats, is in both; the differing bars are listed otherwise. A piece
  whose primary agrees with no other encoding goes to the tiers below; it is never guessed or
  merged from both.
- **Verification tiers (owner decision, 2026-12-11, 01:30).** Strict agreement was rare (6 of
  the first 221 rows: independent amateur encodings differ in real notes), so a piece is
  taken in one of four tiers, recorded as `verification` in `classical/<id>.json`
  (Verification, below):
  1. `cross-checked`: the primary agrees with a second independent encoding (above).
  2. `curated`: a single encoding from a curated CC0 corpus (OpenScore Lieder, OpenScore
     String Quartets, Hauptstimme) counts as verified alone.
  3. `settled`: a PDMX pair sharing at least 95 % of their notes (`crossCheck`'s `shared`).
     Only the differing bars are settled, each by a third independent encoding that agrees
     with one of the two in that bar (the majority), or else by reading those bars in a
     public-domain print: two independent readings by agents with no access to each other
     must agree, else the piece is held. Each settled bar is a `corrected` deviation (schema 3)
     whose `what` names the bar, what the primary wrote and what now plays, and whose
     `explained` names the evidence (the agreeing encodings, or the print with its page and
     both readings) and "owner decision 2026-12-11". The print is downloaded politely (one
     request at a time, a site's bot checks never bypassed). A bar that cannot be settled holds
     the piece.
  4. `single-source`: a PDMX encoding with no usable second encoding, taken only after the
     title and instrumentation check (below) passes; the pieces of this tier are listed apart
     in `reports/classical-bulk.md` for the owner.
- **Nested repeats** (coordinator, 2026-12-11): the model and the importer support nested
  repeats (music/score-model.md, Repeats). A source with two repeats starting or ending on
  the same bar is held (the import reports it: music/interchange.md, MusicXML).
- **Which encoding.** Among the encodings that agree, the primary is the one whose
  instrumentation is the original work's (the solo piano of a piano piece, the voice and piano
  of a song, the string quartet of a quartet), then the one with more views. A pair of two
  reductions of an orchestral or vocal work (melody only, piano reduction, other
  instruments) is **rejected**.
- **Title and instrumentation check.** Every row is read by title, subtitle, composer and part
  names against the work before import (the survey found about 20 % wrong items:
  arrangements, a wrong composer, a performer or band named as composer, a part's
  instrumentation that is not the work's). Anything suspicious is **rejected** with the reason.
- **Gate.** The primary passes the Classical pieces gate (above) with no recorded exception:
  `checkScore` with no issue and every deviation explained, by the harmless-deviation rule
  (music/interchange.md) or not at all. Any other unexplained deviation: **held** (not
  imported), with the kinds listed. No note is changed and no deviation explained by hand.
  Owner decision, 2026-12-11: exact notes whose playback marks the importer approximated
  (colliding or playback-only dynamics, conflicting tempos, rit./accel. without a target tempo
  and the like; the list is in music/interchange.md) pass, each approximation recorded in the
  deviations and the source's marks kept in the MusicXML pack; out-of-range notes beyond the
  instruments' standard ranges and changed durations stay held, since they can be wrong notes.
- **Long files.** A file that holds several movements of a whole work is skipped and listed;
  a single movement of any length is taken.
- **Batches.** Batch 1 (`bulk1`) is the recommended list; later batches (`bulk2`, …) take the
  next rows of the survey's ranked list (`ranked-top3000.csv`) in fame order, skipping library
  pieces, Duet's MuseScore 3 targets and works first published after 1930, through the same
  gate, reviews and checks, until the list ends
  (coordinator, 2026-12-11). Each batch keeps its decided jobs (`<classical source>/<batch>/jobs.json`),
  so `classical-bulk.ts --all` re-imports every batch mechanically after an importer change, with no
  new review.
- **What it writes.** Per piece: the `.gladmusic` under `<classical source>/<batch>/`, built
  from the piece's MusicXML pack file (MusicXML pack, below), so the pack file and the library
  piece hold the same notes; `classical/<id>.json` (id `classical-<composer>-<work>`, the
  meta, and a popularity estimated as for every classical piece, Popularity above, its reason in
  `reports/popularity.md`) and
  `classical/<id>.repairs.json` (work, composer and dates, publication evidence, the primary
  and second encoding with licence, URL and archive path, the cross-check result, the
  deviations with their rule; never the path of the downloaded file on the importing machine,
  test `no repair record names a file on the importing machine`). Then `classical.ts --only` adds them. `reports/classical-bulk.md`
  lists every row of the batch: imported, held (with the differing bars or the unexplained
  kinds) or rejected (with the reason).
- **Names and descriptions.** English only, short and factual (Names and Descriptions above):
  the best-known name, then one or two sentences of form, instrumentation, key and character
  from the metadata. New pieces and composers wait for the translators
  (`tests/awaiting-translators.ts`); `TODO.md` lists them for the next Dot package.

Acceptance (`tests/classical-bulk.test.ts`): `cross-check agrees on the same notes however
the parts, marks and repeats are written`, `cross-check lists the bars where two encodings
differ`, `bulk import takes a piece only when its primary agrees with a second encoding and
passes the gate`, `every classical score file imports to the notes of its library piece` (every
bulk piece has one).

### More sources

Owner decision, 2026-12-11 (afternoon): the collection takes, through the same gate, title and
instrumentation check and verification tiers, five more sources beyond the survey's top 3,000
(the count and the tiers: `tmp/classical-all/COUNT.md`, outside the repository):

1. **PDMX tail, tiers A and B** (a canon composer, or a known composer with a work that shows
   interest), every cluster, not a sample; tiers C and D (obscure composers and works, mostly
   gospel songs and fiddle tunes) are not taken. A cluster with two agreeing encodings is
   `cross-checked`, else `single-source`.
2. **OpenScore Lieder**, every song whose composer died in 1955 or earlier and whose work is not
   undated by a composer who died 1931–1955: `curated`.
3. **OpenScore String Quartets**, cut into movements (Movements, below): `curated`.
4. **Hauptstimme** (OpenScore orchestral movements): `curated`.
5. **Mutopia**, Public Domain entries only (no arranger or editor alive or unknown), converted
   from LilyPond with python-ly (`ly musicxml`), a conversion tool run on the import machine and
   never shipped or depended on: `single-source` (one encoding), the record naming the `.ly`
   source URL and the converter's version. The encoding's corpus is `mutopia`, its licence
   `public-domain`.

The same rules as the bulk batches apply: not a library piece, not a Duet MS3 target; a
Renaissance work (composer died before 1630) and a work first published after 1930 are out.
A source that passes the gate for an MS3 target, or for a piece Duet or we already transcribed
by reading a print, is **not** imported: it is listed for the coordinator, as a reason for Duet to
skip the target or as a second encoding to cross-check the transcription; so is an encoding that
would be a second, independent encoding of a library piece now `single-source`. Names are English;
tier A and curated pieces get a description, the others a name only (an empty description).
Batches continue the bulk numbering (`bulk7`, …), so `classical-bulk.ts --all` re-imports them.

**Movements.** A whole-work MusicXML (an OpenScore quartet holds every movement in one file) is
taken as one piece per movement, id `<work>-<n>` (`classical-mozart-quartet-k387-2`). A movement
starts at bar 1 and at every bar whose preceding bar ends with a final barline (light-heavy)
and which either restarts the bar numbering (0 or 1, as MuseScore writes after a section break)
or writes a movement number ("II.", "III Andante"); a final barline inside a movement (a minuet
before its trio, a da capo's Fine) does neither. The job's `cut` names the movement's bars; the
cut gives its first bar what was in force before it (divisions, key, time, staves, clefs,
transposition and the tempo), so the movement reads and plays as inside the work, and the
pack file is that cut, its `encoding-description` saying which bars it holds
(`scripts/movements.ts`).

**Song texts.** A song keeps its words only when its poet is known to have died in 1955 or
earlier (Wikidata, the namesake of the song's era); a song whose poet died later, cannot be
found, has no death date, or is anonymous or traditional (a text that may be a recent
translation) is taken without its words: the job's `withoutWords` names why, the source's
`<lyric>` elements are left out before the import, so neither the library piece nor its pack
file has them, and the record and the pack's `encoding-description` say so. A part the importer
plays on the choir for its voice's name and words (music/interchange.md, MusicXML import) is
marked as a voice first (`<instrument-sound>voice.vocals</instrument-sound>`), so without its
words it still plays and downloads as a voice, and the `encoding-description` names the parts so
marked (2026-12-18, bulk11; `bulk import keeps a sung part on the choir when it leaves out the
words`). Of the library's earlier pieces only Bach's Magnificat, Quia respexit, changes under
that rule (two near pairs, Schubert's Unfinished I and E lucevan le stelle, keep the tracks kept on
purpose on 2026-12-15): it was re-imported from its recorded job (bulk1, the job alone through
`classical-bulk.ts --jobs`, then `classical.ts --only`) on 2026-12-18. Soprano I's instrument
changes, flute to choir with the choir's default sound, and the organ continuo's track takes the
bass clef its source writes (the importer of 2026-12-11 did not read first clefs yet); its notes,
words, mix and score file stay as they were (the re-import's score file differs from the pinned
one only by its encoding date, so the pinned one stays).

**Held rows, second pass** (coordinator, 2026-12-12). The OpenScore songs and quartet
movements bulk7 held for open hairpins and slurs, cue notes, dangling grace notes and "al
Fine" went through the gate again after the importer learnt those marks (music/interchange.md,
MusicXML: cue notes, Marks left open at the end; music/score-model.md, after-graces); the gate
itself is unchanged. A row that now passes takes the same title and instrumentation review,
names and popularity as bulk7's, as batch `bulk10`; every row's outcome is in
`reports/classical-bulk.md` (607 rows: 381 imported, 14 rejected, 212 still held).

**Classical residue** (owner decision, 2026-12-18: no target count, the residue goes on in Alpha).
The 212 held rows went through the unchanged gate again with the importer of 2026-12-18; every
row's causes and bars are in `reports/classical-residue.md`, with the pieces still without a
score file (MusicXML pack, Tracks matched in order). Two songs now pass and were imported as
batch `bulk12` after the same title and instrumentation review (Brahms's Die Spröde, Op. 58
No. 3; Munktell's Fascination). No second encoding exists for the rest: all 210 are OpenScore
Lieder or String Quartets files that the survey found in no other corpus (one quartet has a
Mutopia encoding of another movement), so neither a cross-check nor a majority can settle them.
The causes, by the rules each would need (a row counts under every cause it has):

- **Accepted (owner decision, 2026-12-18): R2, R3 and R5.** None changes a written pitch, onset
  or duration. They are entries of the harmless list (music/interchange.md, Harmless deviations
  are explained by rule; `explained` names `owner decision, 2026-12-18: classical residue rules
R2, R3 and R5`), so the gate itself is unchanged and applies them to every later import too:
  - R2, playback marks moved or approximated like those the owner accepted on 2026-12-11: a trill
    line drawn over its note, a technique mark moved to the next event, colliding techniques, two
    hairpins at once, a niente hairpin's level, a rit./accel. amount held to the tempo range (22;
    11 alone).
  - R3, marks the importer keeps but does not play: soft accents, other articulations and
    notations, `open` marks (`<technical><open/>`), slides, `sound` play and instrument-change hints, accidental
    words, a second ornament, and words on rests, grace notes or in a second verse (58; 43
    alone). Only a mark reported `kept` qualifies: one the importer had to drop is not covered.
    `detached-legato` is not part of R3: the harmless list names it as not harmless, and the
    owner decides it apart (it holds one row that R3 would otherwise release).
  - R5, a hairpin that starts on a part's last note or rest (a swell over the final chord): the
    model ends a hairpin on a later event, so `checkScore` reported it open; the importer now
    leaves it out and reports it (`hairpin on the part's last event left out`;
    music/interchange.md, Marks left open at the end) (18; 13 alone).
- **Awaiting the owner's listening; not applied: R1 and R4.** They decide what sounds, so a row
  that needs either stays held, whatever else it needs:
  - R1, `placeholder note without a notehead silenced`: the importer's own rule since the
    owner's report on the Emperor Quartet's turns (music/interchange.md, Mark placeholders); the
    silenced note doubles a pitch that another voice already sounds at that moment, so this
    does change what sounds: that doubled note is no longer struck (40 rows; 30 held for it
    alone).
  - R4, a natural harmonic (`<harmonic><natural/>`) that names neither a base nor a touching
    pitch plays its written pitch, as MuseScore, which wrote these files, plays it; this decides
    which pitch sounds, since the circle alone does not say whether the written note is the
    sounding or the touched one (20; 8 alone).
- **Left for a person** (82 rows): written rhythm the importer had to round or reinterpret
  (event timing rounded to the grid, tuplets and meters flattened, overfull bars, a duration
  that disagrees with its written value), notes dropped (chord members, a tremolo's second
  note), dangling grace notes, ranges, al Fine, ottavas and keys. These change what sounds, so
  no rule takes them; the report names the bars for each.

With R2, R3 and R5 the 210 rows went through the gate again (2026-12-18): 70 pass (R3 alone 42,
R5 alone 13, R2 alone 11, R2 and R3 2, R2 and R5 1, R3 and R5 1). The title and instrumentation
review took 67 as batch `bulk13` and rejected 3 (a voice part on a clarinet sound, a quartet first
published in 1988, two movements in one cut). 140 stay held: 82 for a person, 37 for R1, 17 for
R4, 3 for both, 1 for `detached-legato`; `reports/classical-residue.md` gives each row's status.

Acceptance (`tests/classical-bulk.test.ts`): `the residue rules R2, R3 and R5 release a held
row; a row that also needs R1 or R4 stays held`.

Acceptance (`tests/movements.test.ts`): `a whole-work file is cut into its movements where a
final barline is followed by a new numbering or a movement number`, `a cut movement keeps the
key, time, clef and tempo in force before it`, `bulk import takes one movement of a whole-work
file and leaves out the words when asked`.

### AI-transcribed pieces

Owner decision, 2026-12-11. A piece whose notes an AI read from a public-domain print (Duet's MS3
deliveries, music/interchange.md, Duet transcriptions from prints, and our own readings of the
same kind) gets an extra check and a clear label.

- **Plausibility check.** `scripts/plausibility.ts` (`bun scripts/plausibility.ts <score>…`, a
  MusicXML, `.mxl` or `.gladmusic` score; JSON out) flags the bars a reader most likely misread,
  by fixed rules and with no AI at run time; it never changes a note. Each reason has a weight:
  `high` (most often a misreading) or `low` (often right in real music, a hint only).
  - `bar-length` (high): a bar longer than its time signature, or shorter, except a pickup
    (the first bar, the last, a bar marked `implicit`) and a bar senza misura; a short bar beside
    a repeat sign, ending or double bar line is low.
  - `voice-length`: a voice that does not fill its bar; high for a staff's first voice and for
    an overfull voice, low for the other voices.
  - `accidental-sign` (high): a written accidental that is not the note's pitch;
    `accidental-key` (high): a note whose pitch differs from what the key and the bar's earlier
    accidentals on that staff make it and that has no sign (not after a tie; only in a score that
    writes a sign on at least as many notes off the key as such unsigned notes, since some
    readers write signs only now and then); `accidental-clash` (high): the same step and octave sounding
    with two alterations at once on one staff.
  - `range` (high): a note outside the instrument's standard range (`checkScore`, music/format-ops.md, Check).
  - `tie-pitch` (high): a tie whose next note in the part is not the same pitch.
  - `octave-outlier` (high): a single note more than an octave and a half (18 semitones) from
    both neighbours in its line, there and back; `octave-jump` (low): one such leap, not at a
    phrase start (after a rest, a gap, a fermata, a breath mark or caesura, a double bar line).
  - `bar-count` (high): parts with different numbers of bars; `staff-empty` (high): a staff of a
    part with neither notes nor rests in a bar.
  - `minor-second` (low): a note struck on a strong beat (beat 1; beat 3 of 4/4, the second
    dotted quarter of 6/8) a minor second or ninth from a held note or the bass.
- **Owner's plan** (2026-12-11). All AI-read pieces are processed together once Duet's round 3
  is in. A piece for which an independent digital encoding is found is verified by comparing
  the two bar by bar instead (Cross-checked bulk import). Of the rest, a piece with more than
  20 uncertain items (the readers' uncertain bars plus the checker's high-weight flagged bars)
  is dropped from Alpha. For a piece with 20 or fewer, a Sonnet subagent compares each of those
  bars first: our bar rendered by the music editor's score export (`gladoffice music render
--format png`) beside the same bar cropped from the print, answering same, different (what)
  or unreadable. Only the bars it does not call same go to the owner's review page, one row a
  bar: the print crop, our bar, a play button for our bar, Same / Different and a note, and an
  Export button that downloads the answers as JSON; the page is static and makes no outside
  request. Nothing is changed by this check.
- **Alpha rule** (owner decision, 2026-12-11, after the owner found 7 of 14 bars the Sonnet
  pass called same different from the print). Only class B is imported: a piece whose two
  independent readings leave no uncertain note or rhythm, not one the owner rejected and not one
  imported from a digital encoding instead. Every other AI-read piece (Sonnet-judged, or more
  than 20 items) stays staged with its bar list; the Sonnet verdicts decide nothing.
- **Label.** The meta (`classical/<id>.json`) names the print in `aiTranscribedFrom` (edition,
  year, pages and scan), and the repair record holds `aiTranscription: {print, tier}` with the
  same print and tier 1 or 2; its `verification` is `cross-checked` or `single-source`.
  `classical.ts` refuses a piece where they disagree, and writes the label everywhere the piece
  goes: the catalogue entry's `aiTranscribedFrom`, the library file's `meta.description`
  ("AI transcription — two independent readings agree; public-domain print: <print>."), and so
  the MusicXML download, which the app converts from that file: its description is the same
  sentence (interchange.md, Song metadata). An AI-transcribed piece never has a score file of
  its own (it has no source encoding). The
  library row shows the badge **AI
  transcription** (`ml-ai`) beside the name, its tooltip "AI transcription — two independent
  readings agree; public-domain print: <print>" (keys `aiTranscribedBadge`, `aiTranscribedTitle`; English until the
  translators return them).

Acceptance: (`tests/plausibility.test.ts`) `a plain score has no flagged bar`, `flags a bar whose
length is not its time signature, but not a pickup or the bar completing it`, `flags an
accidental that contradicts the key or the same note earlier in the bar`, `flags a tie between
different pitches`, `flags a note an octave and a half away from both neighbours, and a lone leap
only lightly`, `flags parts with different bar counts and a staff left empty`, `flags a note
outside the instrument's standard range`, `flags a minor second against a held note on a strong
beat, with low weight`, `checks a .gladmusic score through its MusicXML`;
(`tests/classical.test.ts`) `an AI-transcribed piece names one print in its meta and record, and
only in tier 1 or 2`, `an AI-transcribed piece's MusicXML download says it was transcribed by
AI from its print`; (`tests/view.test.ts`) `an AI-transcribed piece shows its label and print in
the library`.

### MusicXML pack

Decisions, 2026-12-11 and 2026-12-22. A classical piece made from a MusicXML encoding offers
that encoding as compressed MusicXML (`.mxl`): the verified **source**, never an export of the
`.gladmusic`, which the app makes on the spot instead (Download):

- **The file.** The source MusicXML, cut to the measures the piece uses, with the piece's
  recorded repairs and corrections applied (none in a bulk piece), and its `identification`
  rewritten: `work-title` and `movement-title` the piece's name, `creator type="composer"` the
  composer (and arranger or editor where the record names one), `rights` "Public domain
  composition. Encoding: <source licence>, <source URL>. Changes by GladOffice: CC0 1.0." and
  `encoding` with `software` GladOffice, the date of the pack and `encoding-description`
  naming the source (archive path or file) and what changed. Nothing else in the file
  changes. `scripts/classical-scores.ts` writes `scores/<id>.mxl` and beside them
  `scores/README.txt` (the licence and the list of pieces) under
  `packages/music-library/library/`, and their list, `classical/scores.json` (per piece id
  its bytes, SHA-256 and route), in git. There is no zip of the whole set (owner decision,
  2026-12-12): whoever wants every score takes the `music-scores` pack from the GitHub
  release.
- **Same notes.** Importing a piece's `.mxl` gives exactly the notes of its library piece:
  every bar of every track, note for note (`every classical score file imports to the notes of
its library piece`, `tests/classical-bulk.test.ts`; words aside, whose lyric versions are the
  library's). The pack build imports every file before it lists it; the test checks every
  file against its pin and imports every tenth again (all 2,092 take longer than a test runs).
- **Written names.** `bun scripts/classical-scores.ts --names` reimports the pack's
  scores and reports notes, changed names and unpaired pieces. With `--write` it restores
  only the spellings, after comparing the saved piece with the original without names, and
  writes the index files with the new sizes.
  Acceptance (`tests/classical-bulk.test.ts`): `restores written note names only when the whole piece pairs`.
- **Outside git.** The `.mxl` files and the README are a packed group, `music-scores`
  (`packages/music-library/library/scores/`; architecture.md, Large files outside git),
  optional (published; the push tier's web build does not fetch it; pinned 2026-12-18 as `assets-20261218scores3`, the
  whole group in one pack after bulk11, replacing `assets-20261215scores2` and
  `assets-20261215scores`, neither of them uploaded; the 81 score files of 2026-12-18 (Tracks
  matched in order, and bulk12) and the README listing them wait for the next repack; the
  scripts write the day of the run as the identification date, so a rebuild on another day
  either sets each file's date back to its pinned bytes' date, as the 2026-12-15 rebuild did,
  or changes its pins):
  fetched by `bun run assets:fetch` and copied by the
  build with the rest of the library, so they are served from the library's `scores/` folder
  (beside `pieces/`, on the template site or the library's own origin, an R2 bucket; never a
  third-party URL), and `check-web-build` checks the copies against their pins. Unit tests and the CLI read the package's
  own `library/scores/`.
- **Marks** (decision 2026-12-22). `score: 1` in the catalogue means: the piece's route in
  `classical/scores.json` is `source`, and a pack of `packs.json` holds its file
  (`scoreIds`, which `writeIndex` calls). The app, the CLI and MCP ask for a file only where
  the mark is; they convert every other piece from its `.gladmusic`. A score exported from the
  `.gladmusic` (route `export`, 148 pieces) is therefore neither stored nor marked. Today 1,954
  pieces are marked; the 69 `source` files that are in no pack yet are converted too, until the
  next repack. 57 `export` files are still in the published pack; nothing asks for them, and the
  next repack leaves them out (`writePack` deletes them from `library/scores/` and from
  `scores.json`). After a repack is pinned, write the catalogue again so the new files are
  marked. Acceptance (`tests/catalog.test.ts`): `every piece marked with a score has its source
score in a published pack`.
- **Existing pieces** (after the re-import comparison of 2026-12-11;
  `classical-scores.ts --existing <classical source> [--only <id,…>]`, the latter leaving every
  other piece's file and pin as they are): a piece imported from MusicXML (PDMX or
  OpenScore) uses the recorded input, already cut to its recorded measures, when it imports to
  exactly the library piece's notes (route `source`). Every other piece (converted from
  LilyPond or MIDI, read by OMR or by hand, carrying repairs, or whose source the current
  importer reads differently) has no score file and is listed; until 2026-12-22 it got one
  exported from its `.gladmusic` (route `export`).
  Words are not compared: their lyric versions are the library's. `classical/scores.json`
  records each piece's route. The cluster route (route `cluster`: another digital encoding of
  the same work from the survey, PDMX, OpenScore, Hauptstimme or a Mutopia conversion, whole or
  cut to one movement or to the measures the piece's own source was cut to) was tried on
  2026-12-15 for the 107 pieces without a score file, under the same check, and gave none: 78
  pieces hold the notes of a MIDI conversion (tracks `midi-*`, MIDI velocities), which no
  MusicXML import gives; 16 have an encoding that `crossCheck` finds playing the same notes
  but whose current import writes them differently (marks such as hairpins, pedal, sound
  levels and tremolos, voices, rests), a near pair; 13 have none closer. A score is never read
  from a print by AI for this (owner ban, 2026-12-11), so the MIDI pieces and the 13 keep the
  browser's export until a human settles them (overtaken on 2026-12-18 for all but 12 of them:
  Tracks matched in order, below).
- **Tracks matched in order** (2026-12-18). The same-notes check (`sameNotes`) pairs the two
  scores' tracks in their order, not by id: a track's id is a name, not a note, and a MusicXML
  import names its tracks `track1`, `track2`, … while a MIDI conversion's are `midi-<n>-<m>`. The
  scores still need the same tracks in number and kind and, in every bar of every track, the same events
  (MIDI velocities included, which the export writes as each note's `dynamics` and the import
  reads back). With it, 79 of the 91 pieces left without a score file get one by the `export`
  route: 77 of the 78 MIDI conversions, Jupiter (its override moved tracks) and the Canon (its
  continuo tracks), whose only difference was the ids. The other 12 (O Holy Night, the one MIDI conversion
  among them, and 11 others), whose export loses or moves a mark on the way back (words, a slur,
  a hairpin end, an ornament's accidental, a voice number), are listed in the residue report (More sources,
  Classical residue); since 2026-12-18 the export carries those marks back (interchange.md,
  MusicXML), and all 12 have a score file by the `export` route (2,104 files; 2,171 with bulk13's 67, route `source`). Acceptance (`tests/classical-bulk.test.ts`): `a score file matches its piece whatever
its tracks are called, but not with its tracks in another order`.
- **Near pairs** (owner decision, 2026-12-15, as proposed): the 16 near pairs get a score file
  the class-B way (Re-import with the current importers, Class B), notes being equal instead of
  improved. Every one of their encodings is the piece's own recorded MusicXML input, so the
  library piece takes the current import of that input (its marks, voices, rests and tempo
  marks: in Dvořák's Largo and Grieg's Arietta the import adds tempo ramps, so their length
  in seconds grows by under 2 %), with the library score's tracks (names, instruments, mix),
  master, meta and seed kept, the record's `review` following its report, and the source score
  `<classical source>/reimport-g/<id>.gladmusic`. A piece the library keeps without words gets
  none from the import (Après un rêve, Ave Maria, E lucevan le stelle); Ständchen and Der
  Lindenbaum keep their words, now versioned in the meta's language (`de`) instead of `und`.
  The score file is then that input with its identification rewritten (route `source`), not
  an export of the import, exactly as class B's pieces got theirs, so Download › MusicXML and
  the library piece give the same notes and marks. A piece went in only when a script showed,
  for the import against the library score and again for the rebuilt library piece against
  the one before, the same notes (pitch, onset and duration per track, its voices merged,
  grace notes included), bars, form, global, keys, time signatures, pickups and repeats, and
  when its score file passes the pack's same-notes check (`sameNotes`); all 16 did
  (`../tmp/music-scores-near-1215/`: gen.ts, verify.ts, scores.ts).

**Download** (owner decision, 2026-12-11: both formats on every piece). Every piece's row has a
**Download** button (`ml-download`) that opens a menu of exactly two formats: **GladOffice music
(.gladmusic)**, the library file (with the interface language's words, as Open), and **MusicXML
(.mxl)**: the published pack's verified source where the catalogue marks one (`score: 1`), else the
piece exported in the browser by the music editor's MusicXML exporter (the same core as `music
convert`) and compressed; `LibraryFiles.musicXml` is the one place that chooses. The menu is the
shared menu button of `@gladoffice/ui` (`svelte/MenuButton.svelte`, the `.gladoffice-menu`
rows): Enter, Space or ↓ opens it with its first row focused, ↑ and ↓ (Home, End) move, Escape
closes it and returns the focus to the button without closing the library, a press outside
or Tab closes it; its rows show the pointer cursor. The file is handed to the host
(`onDownload`), which saves it as every export (a save picker where the browser has one, else
a download); its name is the piece's shown name. The library offers no bulk download of the
scores (owner decision, 2026-12-12): every piece has only its own Download menu, and the
whole set is the `music-scores` pack of the GitHub release. The CLI writes
either format: `music open <id> --out <file>` writes `.gladmusic`, or with an `.mxl` path the
piece as MusicXML, chosen as the menu does; MCP `music_library_open` the same. Acceptance
(`tests/view.test.ts`): `a piece downloads as .gladmusic or as its MusicXML score from the row's
menu`, `a piece without a packed score downloads as MusicXML exported from the piece`,
`Classical masterpieces offers no bulk score download, only each piece’s own`;
(`tests/catalog.test.ts`) `a piece's MusicXML score is read from the
library's scores folder`; (`packages/ui/tests/menu-button.test.ts`) `the menu button opens
with the keyboard, moves through its rows and gives the focus back on Escape`; (`packages/cli/tests/music-library.test.ts`) `music open writes the
library piece as .gladmusic or MusicXML`.

### Composer names

Owner, 2026-10-31. The library shows a classical composer in the interface language.

- **Registry.** `composers/composers.json` lists every composer of a classical piece
  once: `id`, `name` (the canonical English or original name the `composer` author holds,
  "Ludwig van Beethoven"), `short` (the name where space is tight, "Beethoven",
  "J. S. Bach", "Strauss II"), `born` and `died` when a repair record gives them, and
  `aliases`, other spellings that name the same person. One person has one spelling in
  the catalogue: "Nikolay Rimsky-Korsakov" became "Nikolai Rimsky-Korsakov" (the
  Capriccio espagnol's meta and its record's `presentation`, `field: "composer"`).
- **Translations.** `composers/i18n/<lang>.json` holds per id `[full, short]` in each
  interface language but English (the source) and zh-TW, which is generated from zh by
  the interface's converter (`bun run --filter @gladoffice/music-library composers`;
  in a transliterated name the converter's "inside" character for the sound li is put
  back; where Taiwan's usual transliteration differs, an override of `tools/zh-tw.mjs`
  limited to `composers/` gives it, as for Pachelbel, Pa-he-bei-er in zh and Pa-hai-bei-er in
  zh-TW, owner 2026-12-12). Each language uses its established form (Beethoven in Chinese, Japanese and
  Korean characters, Tchaikovsky in Cyrillic, Tschaikowski in German); a non-Latin
  script never falls back to the Latin name. Translators follow the repository's rule
  (AGENTS.md, Who does what).
- **Use.** `loadComposerNames(lang)` (`@gladoffice/music-library`) loads the registry
  and the language's file, each a chunk of its own (none in the CLI bundle, where
  authors stay as written); `composerName(author, names, { short })` gives the shown
  name, the author unchanged when it is not a registry name (a model) or before the
  names load. Lists and cards show the short name with the full name as the native
  tooltip and accessible name; a detail view shows the full name. The music editor
  shows the `composer` authors as document content (the score's title block, exports) and
  does not localize it.

### Classical masterpieces

A top-level category of its own (owner, 2026-10-26): every piece whose `meta.source` is a
classical import's with CC0 or public-domain licences only (the Classical pieces gate)
is in it; the import writes `collection: "classical"` on its catalogue entry. Pieces
composed by models in a classical or baroque style are not. A piece of the collection
uses a style belonging only to the `classical` group, with its own id
(`classical:baroque`, `classical:romantic`, …). The classical import creates
five period styles in this order: Baroque (c. 1600–1750), Classical era (c. 1750–1820),
Romantic (c. 1820–1910), Early 20th century, Folk and traditional, with ids
`classical:baroque`, `classical:classical-era`, `classical:romantic`,
`classical:early-20th-century`, `classical:folk-traditional`. The Canon moves to Baroque;
there is no combined Baroque and classical period in this collection. Named carols,
hymns and folk songs use Folk and traditional; other pieces follow their recorded
composer period (filled explicitly when the source list lacks it). The five labels
have independent dictionary keys in all 21 interface languages. Original styles keep their ids and
names; a classical piece never belongs to Background, Genres, Games or World.
`collection: "classical"` remains available to agent searches. Mood, tempo, instrument,
Author and the other cross-cutting filters apply to every category.

### Video scores

A second collection (owner decision, 2026-11-25): the soundtracks composed for the video
templates, `collection: "video-score"` on their catalogue entries. Unlike the Classical
masterpieces they keep ordinary genre styles (`cinematic`, `corporate`, …) for the facets and
the near-duplicate check, and they are served in a shard of their own (Served files, `video/`)
so the main catalogue stays within its budget. In the view, **Video scores** is a top-level
entry of its own after Classical masterpieces (its label `collection_video-score`); browsing
(no search) All music, a group, a region or a style lists the main library only, so a genre's
list and count do not change when the shard loads. A search covers both; there a video score's
style cell reads `{category} › {style}` with Video scores as the category, so it is told apart
from the genre's own pieces. The agent search and the background music picker cover both and
return `collection: "video-score"` for these pieces; `collection` takes `video-score` to find
only them; without a query or filter the agent search lists them after the main library.
Home's piece count is the main catalogue's, the count of All music; the view's title counts
the whole library (`1,506 of 1,707 pieces` in All music).

Styles with the same name share their translated label, but remain distinct values.
Outside the nested desktop navigation, style labels include the parent category when
both styles share a label (`{category} › {style}`). This includes All music, search results
and the phone's category chips. Desktop style paths wrap so both category and style
remain visible in LTR and RTL. The full path is also available in the style tooltip.

Computed at import into the catalogue, or from catalogue fields with the same functions
the browser uses:

| Facet            | Values                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| style            | the style id (the five classical periods plus original styles)                                                                                                                       |
| group            | `classical`, `background`, `other`, `game`, `world` (from the style)                                                                                                                 |
| author           | a classical piece's composer id (`bach`), plus `other-classical` for a composer with fewer than 20 pieces; otherwise the catalogue author's model without its effort (Author filter) |
| region           | the style's region as a slug (`east-asia`, `europe`, …), world and game styles only                                                                                                  |
| place            | countries and cultures of a style (`src/places.ts`), for world styles and a few others                                                                                               |
| mood             | the meta's moods through the mood vocabulary (Moods): old words become their mood, words of a tag that tag                                                                           |
| use              | the meta's uses as slugs; `social` → `social-media`, `product` and `demo` → `product-demo`, `work` → `study`                                                                         |
| instrument       | the presets of the score's tracks; `kick`, `snare` and `hat` are one value, `drums`                                                                                                  |
| loop             | the meta's `loopable`                                                                                                                                                                |
| tempo            | `slow` below 80 BPM, `medium` 80–119, `fast` from 120                                                                                                                                |
| length           | `short` below 30 s, `medium` 30–60 s, `long` over 60 s up to 3 min, `extended` over 3 min                                                                                            |
| key, mode, meter | from the score: "C minor", `minor`, "4/4"                                                                                                                                            |
| bpm              | the main tempo: the BPM (a whole number) that holds for the most beats of the form                                                                                                   |
| seconds          | the form's length through the tempo map (bar tempos, ramps, mid-bar changes, fermatas; no reverb tail), to 0.1 s                                                                     |
| collection       | `classical` for the Classical masterpieces, `video-score` for the Video scores, else none                                                                                            |

The tempo and length chips write their bands with symbols (owner decision, 2026-12-12):
"Slow (<80 BPM)", "Medium (80–119 BPM)", "Fast (≥120 BPM)", "<30 s", "30 s – 1 min",
"1 – 3 min", ">3 min"; every language the same way with its own words and units. Acceptance
(`tests/view.test.ts`): `the tempo and length chips are labelled with symbols`.

**Places.** Searches like "Chinese", "Japanese", "Korean", "Irish" or "Brazilian" must find
music (owner). Every world style names its places, each with a name and the word for its
people or culture (`place_china` "China", `people_china` "Chinese"): `chinese-jiangnan`
→ China; `celtic` → Ireland, Scotland, Celtic; `flamenco` → Spain, Andalusia; `mariachi`
→ Mexico. Granularity follows what people search for: countries where a style belongs to
one (Brazil, Japan), a well-known region or culture where it does not (Andes, Balkans,
Celtic, Caribbean, West Africa, Sahara, Hawaii). A few styles outside the world group
name places too (bossa nova → Brazil, reggae → Jamaica, east-asian → China, Japan,
Korea).

## Served files

`library/` holds what the browser reads; no build turns any of it into a module. Once packs.json
pins the group `music`, it comes from that pack and the scripts that write it need
`bun run assets:edit music` first (architecture.md, Large files outside git):

- `pieces/<id>.gladmusic`, one per piece;
- `catalog.json`: for the list and the filters, every piece's id, name, style, author
  (an index into `authors`), moods, uses, instruments, loop,
  BPM, seconds, key, meter and file size, optional popularity (absent means 0), and the styles (id, English name,
  group, region, places, optional `labelId`
  sharing another style's dictionary label) in display order.
  Pieces follow the category display order: Classical masterpieces first, then
  Background, Genres, Games and World; within each category, style display order,
  then English name (id breaks ties). This is the Default sort without a query;
  sorting never changes the stored catalogue order;
- `search.json`: what only a search, the Games filter and a tag filter need: the
  descriptions, and the pieces' tags (Tags; a piece without tags has no entry). Tags
  stay out of the catalogue to keep it within its budget (owner, 2026-11-19); a style's
  tags need no file (`STYLE_TAGS`), so a game style's pieces are found by their scene
  before `search.json` loads. A description that states a tempo ("at 104 BPM", "80 beats
  per minute") states the piece's catalogue `bpm` (the main tempo of its tempo map, not the
  score's opening `global.bpm`) (owner decision, 2026-12-17);
- `terms/<lang>.json`: the search words of the values and the tags' labels in English and
  every interface language (Tags and search words);
- `i18n/<lang>.json`: names and descriptions in `fr`, `zh`, `zh-TW`, `es`, `ja` and `ko`
  (the template text languages, template-semantics.md, Translations); zh-TW is generated
  from zh with `tools/zh-tw.mjs`'s converter, never translated;
- `video/`: the Video scores shard (Collections, Video scores): `video/catalog.json`,
  `video/search.json` and `video/i18n/<lang>.json`, shaped as the main files and holding the
  collection's pieces alone. The shard's catalogue has its own `authors` and `nameLangs` and an
  empty `styles` (every style, also one only the shard uses, is in the main catalogue). Its
  names and descriptions are in its own names files, not the main ones, so the main names files
  keep their budget for the main library. The main catalogue names each shard,
  `"shards":[{"collection":"video-score","path":"video/","pieces":204}]` (absent when there is
  none), so the view shows the entry and its count before the shard loads and every reader
  finds the shard's files from the catalogue alone.

A build with `GLADOFFICE_MUSIC_URL` (the library's own origin, an R2 bucket with a custom
domain; not used in Alpha, whose deploy keeps the library on the template site (owner, 2026-11-12); architecture.md, Build and hosting, Hosting) serves the library
from that origin, at its root (`<url>catalog.json`, `<url>pieces/<id>.gladmusic`), and
writes `library/` as it is to `dist-music/` beside `dist/`, the folder uploaded to the
bucket. Without it every build writes `library/` beside the template files, in their
`music/` folder, as before: `dist-tmpl/music/` on the template site
(`https://tmpl0.gladoffice.com/music/`) with `GLADOFFICE_TEMPLATES_URL`, else
`dist/templates/music/`, under the template site's headers and file limit. Either way the
service worker keeps the files in its template cache (stale-while-revalidate, so a piece
played once plays again offline; architecture.md, Templates). The CSP needs no change: the
library is read with `fetch`, and `connect-src` already allows `https:`. Dev servers and
unit tests read the package's own `library/` (a `/@fs/` URL under a dev server).
`musicLibraryUrl(path)` (`src/files.ts`) is the one place a build turns a library file into
a URL (`library URLs follow the template files in a build and the package otherwise`,
`tests/catalog.test.ts`); `musicLibraryOut` (`apps/web/config/music-library.ts`) is the
one place it picks the output folder (`writes the music library for its own origin into
dist-music, else beside the template files`, `apps/web/tests/template-site.test.ts`).

- **The bucket (owner step; no code can set it).** R2 has no `_headers` file: the bucket's
  custom domain and its CORS policy give the headers. The page fetches across origins
  under `Cross-Origin-Embedder-Policy: require-corp`, so every response needs
  `Access-Control-Allow-Origin: https://gladoffice.com` (the CORS policy: that origin,
  methods `GET` and `HEAD`, and `Range` among the allowed request headers for later media),
  `Cross-Origin-Resource-Policy: cross-origin` (a Transform Rule on the custom domain), and
  `Cache-Control: no-cache` as the template site sends now (the file names are not named
  by their content, so they are revalidated by ETag; a catalogue that lists a new piece must
  not be served stale). R2 answers Range requests by itself. The deploy uploads
  `dist-music/` with its folders kept (`pieces/`, `i18n/`), `.gladmusic` as
  `text/plain; charset=utf-8` or `application/json`, and the JSON files as
  `application/json`.

- The catalogue and the terms files of English and the interface language (a few KiB) load
  when the library opens; `search.json` loads with the first non-empty search, when the
  Games filter opens or when a tag is chosen (an address with `tag=`), and the reader's
  names file with the first non-empty search (also when the interface language has one,
  for the list); the agent search always reads both; a piece loads when it is previewed or opened.
- The shard's catalogue loads only when the view needs it: Video scores is chosen (also from
  an address, `style=video-score`), a search is typed, or a filter is chosen (the entry's count
  then follows them); until then the entry shows the main catalogue's `pieces` count. Once it
  is in, its search data and names load with the main ones, when they are needed (while it
  loads, the main ones wait for it rather than load twice). A shard that cannot be read leaves
  the view on the main library, which still loads its search data and names. The agent
  search (and so the background music picker) reads the main files and the shard's.
- **Classical shard (2026-12-11).** The main catalogue was at 58.5 of its 64 KiB with 1,520
  pieces, and the classical collection was then planned at about 1,000 (Cross-checked bulk import), so the
  Classical masterpieces move to a shard of their own (its folders: Classical shards, below; `collection: "classical"`,
  shaped as the Video scores shard; budgets unchanged, each file alone). Because the Default
  order lists them first, the view loads this shard together with the main catalogue when it
  opens, and its search data and names with the main ones; nothing a reader sees changes.
  Acceptance: `the classical pieces are served from their own shard and listed first as before`
  (`tests/catalog.test.ts`).
- **Classical shards (coordinator, 2026-12-12).** With bulk10 (2,017 classical pieces)
  `classical/catalog.json` reached 71.3 KiB, past its 64 KiB, and budgets are split, never
  raised. A listed collection (`LISTED_SHARDS`) therefore has as many folders as its pieces
  need: in catalogue order they fill them in turn, `SHARD_PIECES` (1,200) each, and each folder
  is named `classical-<n>-<generation>/`, the generation the first 8 hex digits of a SHA-256 of
  what it holds. The service worker refreshes each file on its own, so an older shard file can
  still answer beside a newer main catalogue; with the name changing with the content, the
  main catalogue never names a folder of another generation, and the import removes the older
  folders. A shard listed under its own entry (`SHARDS`, `video/`) keeps one folder, and an
  import that would put more than `SHARD_PIECES` pieces in it is refused before anything is
  written. The main catalogue names every folder written (one `shards` entry each, the
  same collection twice), and every reader already reads every folder it names: the view
  (`LibraryFiles`), `readIndex`, the CLI and MCP `music` library search and open, and the
  template tools. Acceptance: `the classical pieces fill their shards in turn, SHARD_PIECES each`,
  `a new generation of the classical shards never reads an older one cached beside it` and
  `library files stay within their Brotli budgets` (each shard's files alone;
  `tests/catalog.test.ts`), `writeIndex makes as many classical shards as SHARD_PIECES need and
refuses a full video shard` (`tests/import.test.ts`).
- **Lookup by id.** `LibraryFiles.find(id)` (`src/files.ts`) is the one way a piece id becomes
  its catalogue entry: the main catalogue first, the shard's only when the id is not there.
  The library view, Home's piece links, the workspace control tool, the video editor's template
  music and agent audio, a clip's tempo and the CLI's `music` commands and template renders
  use it. `catalog({ shards: true })`, `search({ shards: true })` and `names(…, { shards: true
})` give the main files joined with the shard's (`withShards`, `src/catalog.ts`). A Node
  reader of the files on disk (the CLI's tempo lookup, the template validator) reads the
  shards the main catalogue names (`shards[].path`) beside it.
- Budgets (Brotli quality 11, each file alone, `LIBRARY_BUDGETS` in
  `scripts/budgets.mjs`): `catalog.json` below 64 KiB, `search.json` below 96 KiB, each
  `i18n/<lang>.json` below 128 KiB, each `terms/<lang>.json` below 16 KiB. Sized for about 2,000 pieces; never raised to fit
  growth. A shard's files have the same ceilings, each file alone (`video/catalog.json` below
  64 KiB, `video/search.json` below 96 KiB, each `video/i18n/<lang>.json` below 128 KiB).
- `check-web-build` fails when a chunk of either build holds library content (anything
  under `packages/music-library/library/` or `translations/`), when the built library
  (`dist-music/`, or the template files' `music/`) has no `catalog.json`, or when a
  catalogue piece's file is missing (a shard's pieces included), or a file, a shard's too, is
  over its budget, and prints the sizes.

## Library view

A modal view over the page, at the address `#/music-lib` (Back closes it). It opens
from the Home Music card's piece-count button (the card itself still makes a new
score) and from the music editor's **File › Music library…**. The view's code is a chunk
of its own, loaded on first open; nothing of it is in the initial shell.

- **Top:** the title with the number of pieces shown, a search box (`the search placeholder uses the short label at phone width`, up to 720 px), and under it the
  filters: Mood, Use, Games, Instrument, Country and Author buttons, each opening a list of chips with
  counts (multi-select), and inline chips for Tempo (slow, medium, fast), Length (four
  bands) and Loops. Chosen values show as chips with ✕, and **Clear filters**.
- **Author filter (owner request, 2026-12-10).** The Author list names each model once, without
  its effort: "Claude Fable 5.2 medium" and "Claude Fable 5.2 high" are one entry,
  "Claude Fable 5.2", counted over both, and choosing it shows every piece of that model at any
  effort (`modelOf`, `@gladoffice/platform/author-model`, the template gallery's rule; the
  efforts are `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` and `unknown`, each part
  of a two-model author losing its own). Each piece still stores its author with the effort, and
  the Author column and the piece's details show it so; the column's link opens the model's
  filter. An address or an agent search (`music_library_search`'s `author`) that names an
  author with its effort reads as its model, so old links keep their filter. Acceptance:
  `the author facet groups a model's efforts into one value`, `an address naming an author with
its effort keeps the model's filter`, `an agent search by an author with or without its effort
finds every effort's pieces`.
- **Author groups (owner, 2026-12-12).** The classical pieces are no longer one "Not AI" value.
  Every classical composer with at least `COMPOSER_MIN_PIECES` (20) pieces in the library is a
  value of its own, counted from the catalogue (20 composers in December 2026, Bach to Kinkel),
  shown by its short name in the interface language and listed by piece count; all other
  classical composers share **Other classical composers** (`other-classical`); the models stay
  as they are. A composer's value is its id in `composers/composers.json` (`bach`), which the
  catalogue holds per author (`composerIds`, written by `writeIndex`). A composer outside the
  list keeps its own value too, though the list does not show it: a row's composer is a link to
  that composer's filter (`author=pachelbel`), as a model's is. Above the values, the group
  buttons **Classical** (every listed composer and Other classical composers) and **AI** (every
  model) choose all their values, or, when all are chosen, none; a button is pressed
  (`aria-pressed`) exactly while every value of its group is chosen, however they were chosen.
  A group is the whole catalogue's, whatever the left column or the other filters show, so a
  group chosen in Baroque stays whole in All music. A composer outside the list that is chosen
  (from a row's link) stays in the list with its count.
  An address or an agent search names the groups as `author=human` and `author=ai`; the old
  `not-ai` is not read any more (owner, 2026-12-12). The view's address writes a whole group as
  its word and a partial one as its values (`author=bach,handel`). The CLI's `music search --author` and MCP
  `music_library_search`'s `author` take the same values. Acceptance: (`tests/facets.test.ts`)
  `the Author filter lists composers with at least 20 pieces and groups the rest as
other-classical`, `the served catalogue lists every classical composer with at least 20
pieces`; (`tests/url.test.ts`) `author=human and author=ai choose every classical value and
every model`, `a whole author group is written as human or ai and a partial one as its
values`; (`tests/view.test.ts`) `the Classical and AI buttons choose their groups and
light up only while all their values are chosen`, `a group chosen under one style stays whole
under All music`, `an address with author=human or author=ai
opens with its group lit and every value chosen`, `a row's composer links to that composer's
own filter` (with its count in the Author list); (`tests/catalog.test.ts`) `the agent search's author takes composer ids,
other-classical and the groups human and ai`.
- **Sort:** a single-choice dropdown using the filter buttons and popover style, with
  Default, Popularity, Name, Composer / author, Length and Tempo. A new viewer starts
  on Popularity, so All music opens with the best-known pieces first (owner, 2026-10-26).
  The choice stays while searching, filtering or changing categories in this viewer;
  the library has no persisted search/filter preferences beyond its address (Links),
  so reopening from Home or the File menu starts fresh.
  Default keeps category display order without a query and search relevance with one.
  Popularity is high to low; Name collates the displayed localized name with
  `Intl.Collator` for the interface language; Composer / author collates the displayed
  short composer name for that language (Composer names), ties by the full name, and a
  model author as written; Length is short to long by seconds; Tempo is slow to fast
  by BPM. Every non-default tie keeps category display order, even during search.
  Sorting follows search and filters and precedes pagination; it changes no counts.
  Changing the sort resets scrolling and the visible page. Keyboard users can Tab to
  the dropdown and choices, Enter/Space selects, and Escape closes it and returns focus.
- **Left:** All music, then **Classical masterpieces** (when the catalogue has any),
  with its own period subcategories, then **Video scores** (when the catalogue names the
  shard; Collections, Video scores), then the styles grouped by group (Background, Genres, Games, World) and, inside
  World, by region, each with its count. Choosing the collection, a group, a region
  or a style limits the list to it. On phones (below 720 px) the column becomes a
  horizontal row of chips above the list.
- **Rows:** ▶ preview, the name (a loop badge on loopable pieces), the style, up to three
  mood tags, the length (m:ss), BPM, the author and **Open**. A piece of the Classical
  masterpieces names its composer in the author column only, in the short form of the
  interface language, with the full name as the cell's native tooltip and accessible
  name (owner, 2026-10-31). The name's native tooltip
  is the full name, so a name cut off by the column can be read on hover; it adds
  nothing else (owner, 2026-10-27). Rows are added 60 at a
  time as the list scrolls. Header and rows share one desktop column template: the
  author's width is fixed, and length, BPM and Open grow with their words. A mood tag that
  does not fit whole is left out and counted in a "+1" whose tooltip names it;
  where not even one tag fits beside the "+1", the first stands alone and its tooltip names
  them all (2026-12-25; `the music library shows whole mood tags and counts the others`,
  `e2e/web/music-library.spec.ts`). Numbers align to the inline end with
  tabular numerals; RTL mirrors the columns. The phone's `ml-phone-meta` layout stays.
- **Author:** the localized title; the group buttons **Classical** and **AI**; then the
  classical composers with at least 20 pieces (their short names in the interface language),
  **Other classical composers**, and one untranslated option per model name found among piece
  authors, each with its count (Author groups, below). No model or composer allowlist: a newly
  imported author appears automatically. Counts follow search and the other filters; multiple
  authors combine with OR, and this facet combines with others with AND.
- **Filters** combine with AND across facets and OR within one; the style column is one
  more facet. A value's count is the number of pieces it would show with the other
  facets as they are.
- **Games** (the button reuses the Games group's label) lists the game tags (Tags): the game
  scenes first, then the game genres and looks, in the vocabulary's order, each with its
  count, over every piece (a chiptune or suspense piece tagged for a boss fight is there
  too). The other tags have no button: a search finds them, and an address or an agent
  filters by them (`tag`); a chosen one shows as a chip like any other.
- **Search** runs over the names, descriptions, style names and ids, places (names and
  people), regions, moods, uses, tags, instruments, mode, meter and author, in English and
  in the interface language (its labels, the search words of its terms file, the piece
  names and descriptions of its names file, and a composer's full and short names and
  aliases). Every word must match: a Latin word matches the start of a word, a word in a
  script without spaces (Chinese, Japanese, Thai) matches anywhere. A run of such a script
  is first split into the words of the library's styles and tags, longest first (Chinese
  "game battle" written as one run is "game" and "battle"; "boss" followed by the Chinese
  for "battle" is "boss" and "battle"); what no word covers stays together. Filler words
  ("music", "for", "the", and their Chinese counterparts, …) are dropped while another
  word is left.
  Results are ranked: name before style and place, before tags, before description, and a
  query of several words that a field says together, as whole words, ranks first ("game
  over" before "game overworld"); ties keep the catalogue order.
  A word of any lexicon language finds pieces too (libraries.md, 9, Search in any
  language): `searchPieces(index, query, positions?)` takes the query's positions; a piece
  the words above do not find is found when each position (filler positions dropped while
  another is left) matches a field through its typed words or English concepts, as a word
  above matches. Those pieces come after the others, ranked the same way among themselves.
  The view asks for the positions on its first search (`watchQueryPositions`), and so does
  `queryLibrary` (the agents' music search) where the host provides the lexicon (the CLI does
  not). Covered: the
  English labels and search words of the moods, uses, instruments and tags that are
  lexicon concepts (177 distinct, 58 % of them; every piece has one; libraries.md, 9).
  Acceptance (`tests/search.test.ts`):
  `with a French interface the music library finds pieces for a Chinese word`,
  `a cross-language hit comes after the hits of the query's own words`.
- **Preview** plays in the browser with the music editor's synthesizer (`MusicRenderer`),
  in one Worker that lives as long as the view: its data files and loaded instrument
  models stay in memory from piece to piece, and a switch cancels the old render inside it
  between chunks. A piece renders progressively from its start, as the editor does
  (`MusicRenderer.progressive`): a first chunk of 1 s, each next one twice as long up to 8
  s, and no more than 12 s ahead of the sound, so a switch is taken up at once. Sound
  starts with the first chunk, about a second after the click; each next chunk is
  scheduled right after the one before, on the same sample (the audio runs at the render's
  sample rate), and the chunks together equal the full render sample for sample. A chunk
  that comes too late waits, and the piece goes on from where it stopped. Pointing at or
  focusing a row's ▶ gets that piece ready without sound, as the editor renders a score on
  opening: it fetches the piece, and the Worker loads its data files, arranges it and
  renders its first chunk; the click then starts from there. A spinner shows until sound
  starts. ▶ becomes ■ on the playing row; another row's ▶ switches to it; closing the view
  stops it. When the Worker cannot load (offline before its code came) or dies, the piece
  stops with "“{name}” could not play", a whole render is refused, and the next request
  starts a new Worker. When no sound output opens within 5 s (music/editor.md, Transport), the
  preview stops and the view says to connect speakers or headphones (`a preview without a sound
output stops after 5 s and says so`, `a preview without a sound output says what to connect`);
  Home's Music strip says it too (shell.md, Home › Music).
- **Whole renders** (background music, editors.md):
  `PreviewPlayer.render(doc, onProgress?, seconds?, onChunk?)` renders a piece whole (or
  its first `seconds`) in the same Worker, in time order (`MusicRenderer.progressive` from the start, equal to the full render sample
  for sample), in chunks that grow as the preview's do (1 s, then twice as long up to 8 s,
  never resting), and reports the share done after each chunk (`render-progress`, 0 to 1)
  to `onProgress`, with the chunk's samples (`from`, `left`, `right`) and the render's
  `length` and `sampleRate` to `onChunk`, so a video plays a template's music from its
  first second while the rest renders (docs/spec/video.md, 1, Templates with sound and
  captions). Acceptance: `a whole render hands each chunk on as it renders`.
- **Open** fetches the piece and opens a copy in a new music tab, named after the
  piece, not yet saved anywhere (its first save asks where, as a template does).
- **Look:** theme tokens only, the music kind colour for accents; no movement on hover;
  every button has the pointer cursor; all of it works with the keyboard (Tab order:
  search, sort, filters, styles, rows; Escape closes a filter list, then the view); usable at
  390 px. Escape closes an open filter or sort list first also when the focus is on nothing
  (Safari focuses no button on a click, so after a press on a chip the key reaches the
  dialog's own cancel). Acceptance: `Escape after a press in a filter list closes the list,
not the view`.
- **Strings:** every interface string and every facet value (style, group, region,
  place, mood, use, instrument, tempo, length) is a key of the package's dictionary
  (`src/strings.ts`, 21 languages, `tools/i18n-untranslated.mjs` set
  `packages/music-library/src/i18n`). Piece names and descriptions come from
  `i18n/<lang>.json` when the interface language has one, else English. Authors (model
  names), keys and meters are not translated.

### Links

Every view of the library has its own address (owner, 2026-10-29), so a view can be
bookmarked, shared or opened in a new tab: `#/music-lib?<parameters>`. The
parameters use the agent tool's names (Agent tools) and stable ids, never localized
labels:

| parameter                                             | value                                                                              |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `q`                                                   | the search text (`+` for a space)                                                  |
| `style`                                               | the left column's choice: a style id, a group (`world`), a region or `video-score` |
| `mood`, `use`, `tag`, `instrument`, `place`, `author` | the chosen values, comma-separated (`mood=calm,dark`)                              |
| `tempo`, `length`                                     | the chosen bands, comma-separated                                                  |
| `loop`                                                | `1` for Loops only                                                                 |
| `sort`                                                | `default`, `name`, `author`, `length` or `tempo`                                   |

- Defaults are omitted: no search, All music, no filters and the viewer's starting sort,
  Popularity, give the bare `#/music-lib`. Parameters come in the table's order and
  list values in code-point order, so one view has one address. Example:
  `#/music-lib?q=rain&style=world&mood=calm,dark&tempo=slow&loop=1&sort=name`.
- Opening an address restores its view; an unknown parameter, an unknown value (a style,
  mood or author the catalogue does not have, a sort or band that does not exist) is
  ignored, and the address is rewritten without it once the catalogue has loaded. A view
  changed while the catalogue loads (a sort chosen at once) is kept when it arrives and
  becomes the address; the arrival never puts back the view the address had.
- Every change (typing, a filter, a style, the sort) replaces the address
  (`history.replaceState`), so Back still closes the library in one step. An edited
  address while the view is open restores that view.
- `src/url.ts` alone encodes and decodes the parameters (pure, no DOM).

Links (owner, 2026-10-29; the template library follows the same rule, shell.md):

- What navigates to a view is a real `<a href>` to that view's address: the left
  column's entries and the sort choices. Middle-, Ctrl-, Cmd- or Shift-click opens the
  link as the browser does; an unmodified primary click stays in the view. A single
  choice is marked with `aria-current="page"` (never `aria-pressed`), with the same look.
  The links keep the other active parameters. Space activates a sort choice as Enter
  does.
- A row's metadata that is a filter value links to the library on that value alone
  (keeping only the sort): the style (`style=<id>`), each mood tag (`mood=<value>`) and
  the author: a model's (`author=<model name>`) or a Classical masterpiece's composer
  (`author=<composer id>`, `author=pachelbel`, also for a composer outside the Author list).
- Multi-select chips (the filter lists, Tempo, Length, Loops), the chosen chips' ✕ and
  Clear filters change the view in place and stay buttons. Rows do not navigate (a piece
  has no address of its own; Open makes a tab), so a row is not a link.

Acceptance (unit tests, `tests/url.test.ts` and `tests/view.test.ts`):

- `the view parameters round-trip through the address`
- `the default view encodes to no parameters`
- `unknown parameters and values are ignored`
- `opening the library at an address restores its view`
- `changing the view replaces the address with its parameters`
- `a sort chosen before the catalogue has loaded is kept when it loads`
- `the left column and the sort choices are links that keep the other parameters`
- `a modified click on a library link is left to the browser`
- `a row's style, moods and author link to the library filtered by that value`
- `the shell opens the library at an address with parameters and keeps them current`

## Shell

- Home's Music card has a top-edge piece-count button, separate from the card's
  new-song button. It opens the Music library and has the native title "Open the music
  library", keyboard activation, a pointer cursor and the same hover/focus treatment as
  the template count buttons (shell.md, Home). Its label shows the catalogue's total
  number of pieces with locale-formatted numbers. The catalogue loads in Home's idle
  task after its first paint; neither the catalogue nor the library view enters the
  initial bundle. Until it loads, or if it fails, the button shows "Music library"
  instead of a count and remains usable.
- Home's Music section (shell.md, Home › Music) is a strip of ten classical pieces drawn
  by popularity, each with Play (this library's preview player, loaded on first Play) and
  a link to `#/new/music?piece=<id>`, which opens a copy as Open does. The player is its own
  entry, `@gladoffice/music-library/preview`, so Home never loads the view to play; the
  composer names come from `@gladoffice/music-library/composers` (`loadComposerNames`,
  `composerName`) alone.
- Home's Music heading has a search box and See all {n} pieces (shell.md, Home › Music):
  the search opens `#/music-lib?q=<words>`, the view with those words in its search;
  See all opens `#/music-lib`. Acceptance: `a search opens the library with its words in
the address and the view` (`apps/web/tests/components/music-library.test.ts`).
- `#/music-lib` (with or without view parameters, Links) opens the view over
  whatever is shown; closing it returns to the address before. A page loaded at that address opens Home with the view.
- The music editor's File menu has **Music library…**, which asks the shell
  (`context.request('music-library')`). It, the toolbar's Library control and the
  new-song card's Music library… are links to `#/music-lib` (quality.md, Links
  to addresses): a plain click asks the shell, a middle, Ctrl or ⌘ click opens the library
  in a new tab. Acceptance: `music library controls are links to the library route that
handle only a plain click` (`apps/music/tests/ui2.test.ts`).
- Open uses the shell's `createTab('music', file)` with a fresh file id; the tab is
  marked to save as a new file first.

- Opened from the music editor (File › Music library…, the Library control), the address
  carries `new=<tabId>` (the former `from=` is read as it) and Open follows the libraries'
  rule (libraries.md, 3): a copy replaces an empty score in its tab and opens in a new tab
  beside a score with content, without asking (2026-12-03).

## Agent tools

Two workspace control tools (agent-rpc.md, Workspace control), so the in-app dock and
outside harnesses (MCP `live_music_library_search`, `live_music_library_open`) use the
same library:

- `music_library_search { query?, style?, collection?, author?, mood?, use?, tag?, instrument?, place?, tempo?,
length?, loop?, sort?, limit? }` (read): the view's search and filters (each facet a list of
  values, OR within it; `tag` takes tag ids, Tags); results `{ total, pieces: [{ id, name, description, style,
styleName, places, moods, uses, tags, instruments, loop, bpm, seconds, key, meter, author, popularity }] }`,
  names and descriptions in the interface language where translated. Without a query and
  filters, the first pieces in category display order, starting with Classical
  masterpieces. Optional `sort` uses `default`, `popularity`, `name`, `author`,
  `length` or `tempo`, with the same comparisons and tie rules as the view. Omitted
  `sort` keeps Default (category order or search relevance); the viewer explicitly
  starts on Popularity. CLI `music search --sort <value>`, MCP and live workspace tools
  all accept it. Sorting runs before `limit`; results always include numeric popularity.
  When nothing matches (CLI and MCP; 2026-10-28, MCP test pass: `place: ireland, mood:
happy` found nothing while those pieces are tagged playful and light), `detail.instead`
  lists for each `mood`, `use`, `tag`, `instrument` and `place` filter given the values that the
  pieces matching the rest of the search have, most frequent first (up to 10), and the
  summary names them. Without `--json`, `music search` prints its list of pieces once (the
  summary's lines; `detail` with the same pieces only with `--json`; video trial,
  2026-12-11) (`packages/cli/tests/music.test.ts`: `music search without --json prints each
piece once`).
- `music_library_open { id, activate? }` (edit): opens a copy of the piece in a new music
  tab and waits until the editor has started, `{ tabId, kind, title }`; then
  `tab_inspect`/`tab_execute` with `music_read` and `music_apply` edit it.
- Both read the Video scores shard as well (Served files, Lookup by id): `collection:
["video-score"]` finds only them, and their results carry `collection: "video-score"`.

## Tags and search words

Owner request, 2026-11-19: every piece, existing and new, is tagged so that people find it
in the view and agents through the search, in every context where it works.

- **Tags** (`src/tags.ts`, Apache-2.0): one controlled vocabulary of ids, each of a kind that only
  decides where the view lists it:
  - **game scenes** (the Games filter, first): `game-menu` (title and menu),
    `game-overworld` (field, world map), `game-town` (town, village, shop, inn),
    `game-dungeon` (dungeon, cave), `game-battle`, `game-boss`, `game-stealth`,
    `game-puzzle`, `game-life-sim` (cozy life sim), `game-romance`, `game-festival`,
    `game-victory` (victory, results, level up), `game-over`, `game-cutscene` (story,
    credits), `game-stinger` (jingles, stingers, sound-effect-like cues);
  - **game genres and looks** (the Games filter, after the scenes): `rpg`, `platformer`,
    `pixel` (8-bit, 16-bit, chiptune), `arcade`, `racing`, `farming`, `visual-novel`,
    `fantasy`, `sci-fi`, `horror`, `cute` (kawaii);
  - **occasions**: `christmas`, `halloween`, `new-year`, `lunar-new-year`, `valentines`,
    `easter`, `thanksgiving`, `wedding`, `birthday`, `graduation`, `party`;
  - **topics**: `technology`, `business`, `sports`, `workout`, `travel`, `nature`, `ocean`,
    `city`, `night`, `rain`, `space`, `food`, `fashion`, `summer`, `winter`, `spring`,
    `autumn`, `morning`, `sleep`, `documentary`, `tutorial`, `news`;
  - **feelings** the moods lack: `romantic`, `sad`, `funny`, `inspiring`.

  A piece carries any number (in practice 3 to 10): every scene, genre, occasion, topic and
  feeling it suits, **game and general alike** (owner, 2026-11-19): a cozy or festive game
  theme is also tagged for kids' videos and celebrations, a dungeon or stealth loop for
  suspense, an overworld theme for travel; a general piece that fits a game scene (a
  driving synthwave track for `game-boss` or `racing`, a calm lo-fi loop for `game-menu`)
  carries that scene. A game style is named after its scene, so its pieces carry the
  style's tags (`STYLE_TAGS`: `game-battle` → `game-battle`, `game-adventure` →
  `game-overworld` and `fantasy`, `game-jingles` → `game-stinger`, `chiptune` → `pixel`,
  `chinese-festive` → `lunar-new-year`, `corporate` → `business`, an occasion's style → the occasion
  (`wedding` → `wedding`), and the next game styles
  already listed); `writeIndex` writes them into `search.json` (Served files) and the search
  and the filters add them for a style not yet written. The loop flag stays its own filter (Loops), shown beside the
  Games filter.

- **Labelling.** `scripts/tags.ts extract --out <dir>` writes batches of pieces (name,
  style, description, moods, uses, instruments, loop, tempo, key, length, author) and the
  vocabulary; the labeller (bulk, low judgement: Codex, AGENTS.md) answers each batch with
  `{ id, tags, addUses? }` lines; `scripts/tags.ts apply <dir>` refuses an unknown tag or
  use, and writes the tags (replacing the piece's own) and the added uses (never removing
  one) into the library files. New pieces carry `tags` in their meta (`PieceMeta.tags`), which
  the import keeps.
- **Search words** (`terms/en.json`, the English source, and
  `translations/terms/<lang>.json`): per dictionary key (`style_corporate`, `mood_relaxed`,
  `use_slides`, `group_game`) or tag (`tag_wedding`), the words people type for that value or
  a kind of it ("presentation" for Slides, "relaxing" for Relaxed, "xmas" for Christmas,
  "8-bit" for chiptune); never a broader or merely related word (template-semantics.md,
  Synonym groups). A tag's first word is its label, shown on the Games filter's chips and on
  a chosen tag's chip; a tag without a label in the interface language shows the English
  one. `scripts/terms.ts` (also run by `writeIndex`) checks the keys and writes
  `library/terms/<lang>.json`, zh-TW generated from zh with `tools/zh-tw.mjs`.
  The first translations of the tags were copied from the template lexicon's words of the same
  concepts (`packages/templates/lexicon/<lang>.json`, owner-reviewed 2026-11-10), not
  translated; the rest come from the translators (Translations).

Acceptance (`packages/music-library/tests/tags.test.ts`):

- `a style's tags come with every piece of the style`
- `every catalogue tag is in the vocabulary`
- `every terms key names a tag or a dictionary value, and every tag has an English label`
- `a labelled batch is checked before it is applied, and adds uses without removing any`
- `the Games filter is a tag facet that combines with the others and has its own address`
- `a style's search words and id find its pieces`
- `a tag's words find the pieces with the tag, in English and in the interface language`
- `a query said together in a field ranks first`
- `filler words are dropped while another word is left`
- `a run of Chinese is split into the words the library knows`
- `the agent search filters by tag and answers with the tags`

## Moods

Owner decision, 2026-11-19 (Alpha): the generator wrote 98 mood words, half of them used
by one to five pieces (`cozy relaxed warm` alone on 67), so the Mood filter was a long list
of near-synonyms. The library keeps 35 moods (`src/moods.ts`, Apache-2.0), by family:

- calm: `calm`, `relaxed`, `gentle`, `dreamy`, `reflective`, `focused`, `steady`, `flowing`;
- warm: `warm`, `cozy`, `tender`, `nostalgic`, `wistful`, `elegant`;
- light and happy: `light`, `bright`, `happy`, `playful`, `quirky`, `lively`, `curious`,
  `hopeful`, `uplifting`, `festive`, `groovy`, `cool`, `retro`;
- energetic: `energetic`, `driving`, `confident`, `determined`, `epic`;
- dark: `mysterious`, `tense`, `dark`.

Sadness, romance, humour and inspiration are tags (`sad`, `romantic`, `funny`,
`inspiring`), not moods. Every old word has a fixed place (`MOOD_ALIASES`), a synonym or
the nearest kind of it: peaceful, serene, settled, patient, unhurried → calm; mellow,
easygoing → relaxed; soft, delicate, quiet → gentle; floating, spacious, enchanted,
wonder → dreamy; thoughtful → reflective; clear, ordered → focused; grounded → steady;
lyrical → flowing; welcoming, friendly, content, contented, soulful → warm; intimate →
tender; bittersweet → wistful; graceful, poised, polished → elegant; airy, breezy → light;
luminous, radiant, sunny → bright; cheerful, joyful → happy; fun, jaunty, charming →
playful; cheeky → quirky; buoyant, nimble, bouncy, spirited, sociable → lively; open →
hopeful; soaring → uplifting; smooth, sleek → cool; exciting → energetic; bold, assertive
→ confident; resolute → determined; heroic, triumphant, adventurous → epic; intriguing →
mysterious; alert, restless, dramatic → tense; brooding → dark. Two old words name a tag
(`MOOD_TAGS`): wintry → `winter`, nocturnal → `night`.

- The import (`pieceEntry`) and `writeIndex` pass a piece's moods through the vocabulary,
  so a re-import or a new job's old words land on the same 35; a word of a tag adds the
  tag. The classical meta files use the 35 directly.
- Old words keep working: each is a search word of its mood or tag in `terms/en.json`; in
  the other languages the old mood's interface label moved to
  `translations/terms/<lang>.json` under its new mood (a word another value or tag of that
  language already has is left out). An address or an agent filter with an old word
  (`mood=peaceful`, `mood: ["wintry"]`) filters by its mood (or tag).
- The 35 labels are the existing `mood_<id>` dictionary keys, so no label is new; the 63
  removed keys left every dictionary.

Acceptance (`packages/music-library/tests/moods.test.ts`):

- `every old mood word has a place and the catalogue uses only the vocabulary`
- `a piece's moods map to the vocabulary in order, each once, and old words of a tag become the tag`
- `every mood has a dictionary label and no other mood key is left`
- `an old mood word finds the pieces of its mood`
- `an old mood in the address or the agent filter names its mood or tag`

## Translations

Nobody translates in the coordinating session (AGENTS.md). Prepared for the translators:

- the interface and facet strings: `node tools/i18n-untranslated.mjs --batches <dir>`
  lists them per language; `--apply` one language at a time, then `tools/zh-tw.mjs`;
- search words and tag labels: the translator gets `terms/en.json` and the language's
  `translations/terms/<lang>.json` and returns that file (a label first for every tag,
  then the words people type in that language; words, not translations of each English
  word); then `bun packages/music-library/scripts/terms.ts`;
- names and descriptions: `bun packages/music-library/scripts/translations.ts extract
--lang <fr|zh|es|ja|ko> --out <dir>` writes batches (each piece's English name,
  description, style and moods for context, and the rules); `apply <dir>` writes
  `translations/<lang>.json`, rebuilds `library/i18n/` and generates zh-TW. A
  translation keeps the English source's hash, so a renamed piece is offered again.
  A piece whose English description is empty (a classical piece with a name only) is
  translated with its name alone: `apply` accepts an empty description for it, and still
  refuses one for a piece whose English has a description.

Classical names use the established title in each language's recordings, concert
programmes and score editions (owner, 2026-10-27). Keep the original-language title
when that is the usual local form; carols, hymns and folk songs use established local
titles where available. Keys and opus labels follow local conventions, while catalogue
numbers stay unchanged. Put the name listeners in that language know best first,
then the formal title with the language's usual punctuation. Do not include a composer in the name.
Descriptions preserve the English content in the existing translations' register.
The generated originals' title-length and unchanged-English checks do not apply to
classical titles: an established original title may match the English and catalogue
or movement information may make it longer. Names remain short, without surrounding
quotation marks; internal quotes around a nickname or subtitle are allowed. The 231
ready-encoded additions have names and descriptions in
zh, fr, es, ja and ko; zh-TW is generated from zh.

### Lyrics in the interface language

Owner, 2026-12-03 (Happy Birthday to You; lyric versions replace the per-language lyrics files
of the same day): a library song opens with its words in the interface language. The song
keeps all its words in its own file as lyric versions (docs/format/gladmusic.md, Lyric
versions); the library serves no other lyrics file and its catalogue lists no languages.

- **The songs.** The seven library songs with words have a version per language: Happy
  Birthday to You `en` (the default in the file) and the twelve owner-approved languages
  (`zh`, `de`, `fr`, `es`, `it`, `ru`, `cs`, `ms`, `vi`, `ko`, `ar`, `pt`; source
  `../tmp/birthday-lyrics/final.json`, 6, 6, 7 and 6 notes a phrase, `_` a held note) and
  `zh-hant` (`zh-Hant`) made from `zh` with `tools/zh-tw.mjs` (the Traditional Chinese words), never
  translated; Aloha ʻOe `haw` (the default) and `en` (its English words); the Schubert and
  Schumann Lieder `de`; Zadok the Priest and Dido's Lament `en`. Words in more languages are
  added to the song's own file, as a version (from the translators, AGENTS.md).
- **Songs printed in two languages** (2027-01-01). 90 imported songs had their second language
  as verse 2 of the first. Each language is now a version, the one printed first the default: 80
  German and English, the other ten French and German (2), French and Italian (2), French and
  English, French and Swedish, German and Danish, German and French, Norwegian and German,
  English and German. A song whose text itself changes language (a Latin refrain) stays one
  version.
- **Opening.** `LibraryFiles.piece(id, lang)` gives the piece with its version in `lang`
  (`lyricVersionFor`: that language, else its language alone, Traditional Chinese for `zh-TW`
  and never Simplified for it) as the default; otherwise, and for previews (no `lang`), the
  piece as stored. Only a song with lyric versions loads the score reader for it
  (`src/lyrics.ts`, `withLyricsIn`); a file of a newer minor version (which this version would
  rewrite without what it cannot read) stays as stored. Every way a library piece opens passes
  the interface language: the library view and Home's music strip and links
  (`openMusicPiece`), the agent's `music_library_open` (control host; its `lang` names another
  language), and the command line's `music open` / `music_library_open` with `--lang`.
- Acceptance (`tests/lyrics.test.ts`): `a song opens with its version in the interface language
as the default`, `Happy Birthday keeps fourteen versions, each with a syllable or a hold on all
25 notes`, `a song without versions and a newer file open as stored`, `a song that keeps its
sounds opens in the interface language too` (it loads their check first, `openMusicFile`),
  `no library piece keeps its instrument sounds (the previews render the served text)`: the
  library serves its first-party pieces without kept sounds, so its previews (hover and Play)
  render the served text without the check of kept voices.

## Re-orchestration

The owner-approved plan replaces the original eleven stand-in voices using the real
`music-core` registry. `scripts/reorchestrate.ts` selects instruments by style and track
role, with a stable piece-id seed for variation. Regional palettes belong to their
named cultures, with occasional use in East Asian, cinematic and world fusion styles.
Electronic styles retain synths; jazz, soul and funk retain electric piano and organ.
Only existing presets are used: gamelan uses tuned mallets and gong, brush kits use
the existing snare parameters, and the registry has no separate pipe-organ preset.

Each registry preset declares `monophonic`. The mapper checks complete arranged events,
including ties, chords, multiple notation voices and auto-pattern overrides. Any chord
or overlapping held notes exclude monophonic presets. Auto `pad` is always polyphonic;
`arp` plays one pitch per step, but actual overlap still excludes single-line voices.
Release tails are not held-note overlap. Winds and bowed strings require at least a
32nd-note held duration at the local tempo (one eighth of a quarter-note beat). Winds
also require holds of at most 12 seconds, using the tempo map. For either family, leaps
greater than an octave with less than a quarter-note beat between onsets fall back to
style-fitting polyphonic, plucked or keyboard voices. Named instruments never override
these checks; no notes are shortened, separated, dropped or rewritten to force a swap.

Chinese Jiangnan uses a soft cajon when the registry lacks a Chinese low drum, woodblock
and shaker; Chinese festive uses gong, woodblock and crash cymbals, never Japanese taiko
or triangle. Mariachi rotates trumpet/violin leads and nylon/steel guitar approximations
for guitar/vihuela; guitarron uses upright double bass, with a low nylon-guitar
approximation when the original figure cannot fit bowed-bass playing limits. Named
mariachi parts do not pin all ten pieces to one ensemble; higher seed bits avoid
correlated two-choice rotations. A named cantabile part identifies the primary melody.
Japanese traditional and Okinawan melodies prefer
koto or shakuhachi (no shamisen/sanshin preset exists); Indian classical prefers sitar
or flute, including formerly struck/keyboard leads. Its drones use sitar/string section.
Accordion is restricted to fitting folk, French, Slavic and related styles; Ethiopian
uses piano, and Greek uses mandolin as a bouzouki approximation. Game adventure uses
an acoustic fantasy palette rather than retaining every synth merely for its game tag.
These choices by style are for the automatic re-orchestration. A piece composed to its
description (author "Claude Opus 5.6 xhigh", decision 2026-12-23) has the instruments the
description names, or a stand-in for them; polyphony, idiom and range bind it as every piece.

Source-tagged public-domain/CC0 imports retain their instrumentation. Original generated
baroque-style pieces are not public-domain imports. Notes, chords, rhythms, velocities,
form and master settings stay unchanged. A track may move by whole octaves only when
its chosen instrument requires it; the smallest valid shift wins. Named and regional
instruments take precedence, followed by unshifted alternatives. Both written and
arranged pitches (including auto-pattern overrides) must fit. An impossible range is
an error, never a clamped note.

Every changed piece is rendered in full at 44,100 Hz after loading the same instrument
data as the preview worker. The post-master output must be finite and non-silent,
peak strictly below -0.5 dBFS, and stereo RMS between -20 and -13 dBFS (the generator's
existing loudness range). Only track gain may fix levels. Transient-heavy scores first
balance stem peaks, then search constant per-track gains using the score's seed. The
linear dry/reverb buses are reused while choosing gains; the unchanged master is applied
and every final sample is checked. At most three render workers
run concurrently. Failures are listed and prevent completion. The catalogue's instruments
and byte sizes are regenerated; descriptions and translated text are untouched.
`packages/music-library/REORCHESTRATION.md` records rules, counts, per-piece octave
and gain changes, and a reason naming the primary lead and retention policy for every
unchanged original-synth piece. It separately
lists every piece whose largest track boost exceeds +12 dB against the original synth
score, with that piece's passing full-render peak and RMS. Eight new 20-second MP3
excerpts cover Jiangnan, festive, two distinct mariachi ensembles, Japanese traditional,
Okinawan, Indian classical and a former violin-pad piece, outside the repository with
`index.txt` for listening.

With `--baseline <previously-validated-library>`, the runner reuses a previous mix only
when the complete proposed score equals that fixed baseline after resetting track gain.
Every score that differs is rendered again; unchanged scores with any boost over +12 dB
against the original synth score are also rendered again with their existing gains.
The original source and optional baseline are explicit immutable inputs, never the
mutable output directory. Reports distinguish new renders from reused validated scores.

Acceptance (`packages/music-library/tests/reorchestrate.test.ts`):

- `re-orchestration is deterministic and rotates instruments within a style`
- `re-orchestration uses only registry presets and culturally fitting regional instruments`
- `re-orchestration preserves notes and arrangement except recorded necessary octaves`
- `re-orchestration fits written chords and auto-pattern overrides in the instrument range`
- `re-orchestration leaves source-tagged classical imports untouched`
- `re-orchestration rejects a range that no whole-octave shift can fit`
- `re-orchestration rejects monophonic presets for chords and overlapping held notes`
- `re-orchestration checks auto pads, arpeggios and pattern overrides for polyphony`
- `re-orchestration rejects unplayable wind and bowed figures without changing notes`
- `traditional leads and regional percussion remain idiomatic across original synth voices`
- `mariachi rotates fitting ensembles despite named parts`
- `unchanged synth pieces have individual reasons and acoustic adventure is remapped`
- `a validated mix is reused only when the whole mapped score is unchanged apart from gain`
- `every re-orchestrated library track satisfies polyphony and idiom rules`
- `re-orchestration renders a library piece with real data and adjusts only mix gain`
- `re-orchestration balances transient-heavy solo piano using only track gains`
- `the catalogue matches every score and re-orchestrated tracks fit their ranges`

The two library-wide tests cover the main library and the video scores' shard.

### Track names after re-orchestration

Owner decision, 2026-11-02: the generator named its tracks for the eleven synth
stand-ins, and re-orchestration gave many of them a real instrument, so 8 tracks named
"Low strings" play finger bass and 11 named "Felt kick" a cajón. A track whose name
mentions an instrument or sound its preset is not is renamed;
`nameTracksByInstrument` (`scripts/instrument-names.ts`) decides it from the name and
the preset alone. Each instrument word ("strings", "kick", "electric piano", "bell",
"organ", "reed", "synth", a regional instrument the registry lacks such as "bouzouki"
or "bodhrán") lists the presets that play it: "strings" are bowed, plucked or struck
strings, never an electric or synth bass, a choir or a wind; "bell" is a bell, a
glockenspiel, a celesta, a music box, a vibraphone, a triangle or a gong, never a
wooden marimba; a regional instrument fits the presets that stand in for it
(re-orchestration's approximations). A word with "-like" or "-style" names an
approximation and always fits; a stand-in's track keeps its name. A name that means
more than its instrument keeps it whatever plays it (owner, 2026-11-02): a named part
of an mbira or gamelan piece ("Kushaura — warm electric tines", "Kendang pulse / kick",
"Middle bell / balungan"), a rhythm pattern ("Son clave"), a clap ("Palm clap",
"Handclap snare"); and another track named as context ("Fiddle beside the whistle",
"joining the duet") is not the track's own instrument. The new name is
short and one the editor translates (music/editor.md, Tracks in the panel): "Bass" for a bass
instrument or a part the name calls a bass, else the preset's own label ("Cajón",
"Congas", "Shaker", "Choir", "Marimba", "Electric piano", "String section"), "Guitar"
for the guitars, "Kick", "Snare" and "Hat" for the acoustic kit. Tracks renamed alike in
one piece are numbered in track order ("Piano 1", "Piano 2"), from 2 when a kept track
already has the name. Notes, instruments, mix and every other name stay; a second pass
changes nothing. The re-orchestration runner applies it to every piece it writes, so a
new run keeps the names consistent; `bun scripts/track-names.ts --write` applies it
to the library and writes `packages/music-library/TRACK-NAMES.md`, every rename with its
old and new name and the words its preset does not play. The 2026-11-02 pass renamed
1,088 tracks in 657 pieces; each renamed piece's score and arranged output are
identical apart from the names.

Acceptance (`packages/music-library/tests/instrument-names.test.ts`):

- `a track is renamed when its name mentions an instrument its preset is not`
- `every re-orchestrated library track name fits its instrument, and only names changed (owner, 2026-11-02)`

## Bells in tune

Every `bell` track has `ratio` 3.5, the only value at which the bell is in tune
([music-classic-keys.md](music-classic-keys.md)). On 2026-12-22, 203 tracks in 201 pieces had
another value, written as if it were the ratio of an FM bell. They were set to 3.5 with the
corrected top tube, and each track's `gainDb` was moved so that its notes are, on average, as
loud as before; notes and every other setting are unchanged. Eight pieces already at 3.5 with
bell notes above D5 had their gain moved the same way, for the corrected top tube.

Acceptance (`packages/music-library/tests/catalog.test.ts`):

- `every bell in the library is in tune`

## Re-balance for the compressed master

Owner decision, 2026-10-25: the master's gentle compressor ([music/score-model.md](music/score-model.md) → Master
compression) is on by default, so the library pieces, balanced with the old chain to
−16.5 dBFS RMS, are balanced again with it. `bun scripts/rebalance.ts [--write]
[--workers 1..3]` renders every library piece except the source-tagged classical imports
(those keep their own preview gain, [Classical pieces](#classical-pieces)) in full with the
compressor, as Re-orchestration does, and moves every track's gain by one common amount so
the piece's stereo RMS is −16.5 dBFS again, with the same gate: peak below −0.5 dBFS, RMS
−20 to −13 dBFS. A peak that would pass −0.65 dBFS caps the gain, so a transient-heavy
piece may end below −16.5. When the common gain cannot pass the gate, the piece keeps
its gains if they pass; otherwise the stem steps of Re-orchestration apply. Only track
`gainDb` changes; notes, instruments and the master stay. The catalogue's byte sizes are
regenerated. `packages/music-library/REBALANCE.md` records the RMS and peak spread before
(the stored gains with the compressor) and after, and every piece's gain change.

Acceptance (`packages/music-library/tests/reorchestrate.test.ts`):

- `re-balancing brings a piece to the library level under the compressed master using only track gains`
- `re-balancing keeps a piece's gains when the common gain cannot pass the gate`

## Acceptance (test names)

Import (`packages/music-library/tests/import.test.ts`):

- `import takes only pieces whose report is ok, clean and unclipped, and that parse and check`
- `an outside score in the development layout with the old meta reads as the current file`
- `import names the author from the model and effort as templates do`
- `import keeps one piece of each near-duplicate pair within a style`
- `the track marked as the tune is compared, and a guess at the tune drops no piece`
- `import renames a later duplicate name to a distinct title, the same on every run`
- `import computes instruments from the score and normalises uses`
- `import writes files that parse and serialize to the same bytes`
- `import --add takes new pieces into the library as it stands and keeps every other piece`
- `import reads Duet's report, names a piece's author from its MODEL and replaces a piece of the same id`
- `import writes a video score into the shard and checks it against the main library and the shard`
- `a full import keeps the shard's pieces its jobs do not have`

Classical pieces (`packages/music-library/tests/classical.test.ts`):

- `the Canon parses, names its sources and licences, and has no unexplained deviation`
- `a classical piece with an unexplained deviation or a non-free source is refused`
- `classical pieces are in the catalogue with their composer as author`
- `a classical piece added again keeps the language the library gave its words`
- `a classical piece added again keeps its two languages as two lyric versions`
- `a classical piece added again keeps the tags and uses its labels gave it`
- `a classical description is the listener's, with the source note kept beside it`
- `import measures length through the tempo map and names the main tempo`
- `music search with no match lists the values the other filters allow`
- `classical key corrections are listed in the record and change no notes`
- `ready encoding selection excludes OMR, deferred, unusable and already imported pieces`
- `ready encodings keep their recorded issues pending without weakening other classical imports`
- `the two ready encoding batches ship 231 scores with work, period and source credits`
- `the Canon is a strict canon over the ground except its final cadence`
- `the Canon's harpsichord bass is the ground except its muted bars and the final cadence`
- `the Canon is Canon in D, its section Canon and its piano track keeps Violin I in its name`
- `a deliberate trackNames override survives the part-name rules`
- `classical tracks are named by their parts, never by the instrument that plays them`
- `every classical track name is a part name, and only names changed (owner, 2026-11-02)`
- `owner overrides are corrected deviations that name the owner decision`
- `the owner's percussion overrides of 2026-11-10 play on the print's instruments`

Composer names (`packages/music-library/tests/composers.test.ts`):

- `every classical composer has a name in every interface language`
- `the library shows the composer in the interface language and short form where space is tight`
- `search finds a piece by its composer's localized name`
- `sorting by composer collates the shown short name in the interface language`

Facets and search (`packages/music-library/tests/facets.test.ts`, `search.test.ts`):

- `tempo bands: slow below 80, medium 80 to 119, fast from 120 BPM`
- `length bands: below 30 s, 30 to 60 s, up to 3 min, longer`
- `filters combine with AND across facets and OR within one`
- `a value's count follows the other facets`
- `every world style names its places`
- `every facet value in the catalogue has an English label`
- `Classical masterpieces have exclusive styles and never appear in original-music categories`
- `Author discovers model names and groups human composers with counts following other filters`
- `search matches names, descriptions, tags and places`
- `search finds Chinese, Japanese, Korean, Irish and Brazilian music`
- `search needs every word and ranks names first`
- `search in the interface language matches its labels and names`

Sorting (`packages/music-library/tests/sort.test.ts`):

- `sort orders popularity, author, length and tempo with category-order ties`
- `Name sorts displayed names with the interface language collation`
- `Default preserves search relevance while explicit sorts use category-order ties`
- `agent sorting follows search and filters before applying the limit`

Files (`packages/music-library/tests/catalog.test.ts`):

- `Default and agent searches without an explicit sort follow the category display order`
- `every classical piece has a reviewed popularity score and originals have zero popularity`
- `the catalogue lists every piece file and nothing else`
- `library scores carry the full CC0 dedication and the code is Apache-2.0`
- `library files stay within their Brotli budgets`
- `the catalogue leaves the tags to search.json, and the agent search reads them from there`
- `a description that states a tempo states the catalogue BPM`
- `library URLs follow the template files in a build and the package otherwise`

Video scores shard (`packages/music-library/tests/shard.test.ts`):

- `a shard piece is found by id, the shard loaded only then`
- `the agent search covers the shard and tells video scores apart by collection`
- `Video scores is a category of its own, its shard loaded when chosen`
- `browsing leaves video scores to their category; a search finds them with the category in the style`
- `a shard that cannot be read leaves the main library searchable`

Pieces composed again (`packages/music-library/tests/recompose.test.ts`):

- `a new score replaces the old one and keeps every catalogue field but the author`
- `a near-duplicate is refused, the others of the folder go on`
- `a piece of another author, or none of the library, is refused`
- `an unplayable piece is refused, and so is one without a clean report`
- `a new bar grid, length, key, title, author, outside meta or lyrics is refused`

Translations (`packages/music-library/tests/translations.test.ts`):

- `a translation is served only for the English it was made from, and zh-TW is generated`
- `a translated name is still served when only its description changed`
- `a finished batch entry is checked before it is applied`
- `a classical piece with no English description is translated with its name alone`
- `classical translations accept established original titles with movement and catalogue information`
- `every classical piece has current names and descriptions in all six served languages`

Report titles (`tools/tests/check-english-comments.test.mjs`):

- `the English guard permits original music titles but checks report prose`

Preview (`packages/music-library/tests/preview.test.ts`):

- `the preview's chunks join into the full render sample for sample`
- `the preview's first chunk is one second and the next ones double up to eight`
- `switching pieces reuses the preview worker and drops the old render`
- `the preview plays the first chunk at once and the next ones back to back`
- `a late chunk waits and the preview goes on from where it stopped`
- `pointing at ▶ prepares the piece without sound and the click reuses it`
- `a prepared piece plays from the render begun while pointing at it`
- `a whole render reports rising progress`
- `a player whose worker cannot load says so and tries a new worker next time`
  (`tests/preview-worker-error.test.ts`)
- `a piece still downloading when the view closes starts no worker` (the same file)

View (`packages/music-library/tests/view.test.ts`, jsdom):

- `searching a famous classical name opens a score with that name first`
- `All music starts by popularity and Default restores category order`
- `the sort control reorders filtered search results and keeps its choice across categories`
- `Name sorting updates when the displayed language changes`
- `translated classical names can be searched and opened after a live language switch`
- `the library lists pieces with style, moods, length, BPM and author`
- `a search narrows the list and a chip filters it`
- `the Games filter lists game scenes and genres and filters every style by them`
- `an address with a tag loads the tags and filters by them`
- `a style on the left limits the list`
- `choosing a classical period and opening its piece gives the host the real score`
- `Classical masterpieces lists the Canon without a source line and keeps its source tooltip`
- `classical and original styles have separate navigation and unambiguous paths`
- `Author filters human and model pieces together with search and other filters`
- `▶ previews a row and another row switches the preview`
- `Open hands a copy of the piece to the host`

Build (`tools/tests/check-web-build.test.mjs`, `apps/web/tests/template-site.test.ts`):

- `music library content in a chunk fails the build check`
- `a build without the music library files fails the build check`
- `writes the music library beside the template files in either build mode`

Shell and agent (`apps/web/tests/routes.test.ts`, `apps/web/tests/components/music-library.test.ts`,
`apps/web/tests/control.test.ts`):

- `the music library has its own address`
- `opening the library adds its address, and closing it returns to where it was opened`
- `Open makes a new music tab from a copy, in place of the library in the history`
- `music_library_search finds pieces by words and facets` (also by tag)
- `music_library_open opens a copy in a new music tab`

Home (`apps/web/tests/components/home.test.ts`):

- `Home lazily shows the catalogue piece count, switches its language and opens the music library`
- `leaving Home cancels its pending music catalogue load`
- `a failed music count request leaves the library button working without a false count`

End to end (`e2e/web/music-library.spec.ts`, Chromium):

- `the music library sorts by popularity and keyboard choices on desktop and phone`
- `the music library searches, filters, previews and opens a piece`
- `the music library opens from the music editor's File menu`
- `the music library filters, previews and opens re-orchestrated regional instruments`
- `the music library aligns every duration, BPM and author cell with its header in LTR and RTL`

Classical browser acceptance (`e2e/web/music-library.spec.ts`, Chromium):

- `Classical masterpieces filters every period and opens a ready-encoded score`

Sorting tools (`packages/cli/tests/music.test.ts`, `mcp.test.ts`, `apps/web/tests/control.test.ts`):

- `music search sorts the real catalogue and rejects an unknown sort`
- `music_library_search sorts the real catalogue through MCP`
- `music_library_search forwards sort and rejects an unknown sort`
