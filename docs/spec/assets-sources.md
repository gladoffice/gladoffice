<!-- SPDX-License-Identifier: Apache-2.0 -->

# Approved content sources

Every score, recording-derived sound parameter and picture GladOffice ships comes from a
source on this list, under the condition named here. This file is the list; the guard
`bun run check:asset-sources` reads its tables, so a record that names a source not listed
here fails it. The rule behind it (owner, 2026-10-24): CC0, public domain or no-restriction
material only. **CC-BY and CC-BY-SA sources are never allowed**, not even with credit, and
neither are non-commercial, no-derivatives, "free with credit" or a publisher's own licence.

A new source needs the owner's approval first; the change that adds its first piece adds its
row here, with the condition the owner set. Fonts, code dependencies and the corpora of the
test suite are outside this list (`ASSET-MODIFICATIONS.md`, `THIRD-PARTY-NOTICES.txt`).

## Reading the tables

Each table row is one source: its `id`, its name, the licences a record may name for it
(`cc0`, `public-domain`, `unrestricted`), its condition, and **Recorded as**, the strings by
which a provenance record names it. The guard matches them case-insensitively:

- music: against the `url` of `meta.source` (and of each entry of `meta.source.others`) of
  every classical piece in `packages/music-library/library/pieces/`; a whole `https://` URL
  matches only that exact URL, and `piece:<id>` limits the row to that piece (a one-item
  approval);
- sounds: against the text of every `source` field of the instruments and sound effects in
  `packages/music-core/src/`;
- pictures: against the `method` of every record of `packages/templates/assets/manifest.json`.

## Music scores

Owner policy (2026-10-24) and `docs/spec/music/interchange.md`, Classical and public-domain
imports: notes come only from programmatic conversion of a machine-readable score, or OMR
of a public-domain scan. A score's `meta.source.license` is `CC0` or `public-domain`.

| Id                     | Source                                                                              | Licence                | Condition                                                                                                                                                                                                                              | Recorded as                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openscore`            | OpenScore (Lieder, String Quartets, Orchestra)                                      | `cc0`                  | CC0. The Hauptstimme (OpenScore Orchestra) score layer only, never its textual annotation layers.                                                                                                                                      | `github.com/OpenScore/`, `github.com/MarkGotham/Hauptstimme`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `mutopia`              | Mutopia Project                                                                     | `public-domain`        | Only entries marked Public Domain.                                                                                                                                                                                                     | `mutopiaproject.org`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `imslp`                | IMSLP                                                                               | `public-domain`, `cc0` | Public-domain scans read by OMR with automated checks, or a file IMSLP hosts that is itself marked CC0 or Public Domain (an encoding or engraving), never a CC-BY file.                                                                | `imslp.org`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pdmx`                 | PDMX (MuseScore uploads)                                                            | `cc0`, `public-domain` | Only scores individually marked CC0 by their uploader, with the MuseScore score id recorded. See the PDMX rights review in `ASSET-MODIFICATIONS.md`.                                                                                   | `musescore.com/score/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `noctave`              | Noctave                                                                             | `cc0`                  | Only encodings Noctave marks CC0. Taken in with the owner's ready-encoding batches (2026-10-26).                                                                                                                                       | `noctavepiano.com`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `sightreader`          | SightReader PianoXML anthology                                                      | `public-domain`        | Only scores whose own rights field reads Public Domain (the repository's MIT licence covers its code). Taken in with the owner's ready-encoding batches (2026-10-26).                                                                  | `github.com/sightreader/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `archive-song-stories` | Internet Archive: Song Stories for the Kindergarten (Hill, Summy 1896)              | `public-domain`        | This one item, marked public domain, for Happy Birthday to You only: transcribed by eye from p. 3 by the owner's decision (2026-12-03; music-library.md, Classical pieces).                                                            | `https://archive.org/details/SongStoriesForTheKindergarten`, `piece:classical-hill-happy-birthday`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `archive-pd-scans`     | Internet Archive (archive.org): public-domain scans                                 | `public-domain`        | These eight scans only (the imslp-op7 item is IMSLP's mirror there). AI score reading has been banned since 2026-12-11; these pieces were transcribed before the ban and carry the AI transcription label. Owner decision, 2026-12-12. | `https://archive.org/details/burgmullerop100t00unse`, `piece:classical-burgmuller-chevaleresque`, `https://archive.org/details/imslp-op7-chopin-frdric`, `piece:classical-chopin-mazurka-7-1`, `https://archive.org/details/b10277377`, `piece:classical-cottrau-santa-lucia`, `https://archive.org/details/gml-foster-early-01-foste-beaut`, `piece:classical-foster-beautiful-dreamer`, `https://archive.org/details/rinaldo1711lasci00hand`, `piece:classical-handel-lascia`, `https://archive.org/details/christ00bram`, `piece:classical-stainer-three-ships`, `https://archive.org/details/adaoperainfourac1897verd`, `piece:classical-verdi-aida-march`, `https://archive.org/details/iltrovatoredramm00verd`, `piece:classical-verdi-anvil` |
| `loc-pd-scans`         | Library of Congress (loc.gov): public-domain scan                                   | `public-domain`        | This one item only. AI score reading has been banned since 2026-12-11; these pieces were transcribed before the ban and carry the AI transcription label. Owner decision, 2026-12-12.                                                  | `https://www.loc.gov/item/2023825170/`, `piece:classical-work-clock`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `hiroshima-u-pd-scans` | Hiroshima University digital archive (dc.lib.hiroshima-u.ac.jp): public-domain scan | `public-domain`        | This one item only. AI score reading has been banned since 2026-12-11; these pieces were transcribed before the ban and carry the AI transcription label. Owner decision, 2026-12-12.                                                  | `https://dc.lib.hiroshima-u.ac.jp/da/4080`, `piece:classical-okano-haru-ogawa`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

The 16 PDMX scores that carry the Public Domain Mark 1.0 instead of CC0 are covered by the
`public-domain` licence of the `pdmx` row (PDMX rights review, `ASSET-MODIFICATIONS.md`).

## Sounds

GladOffice ships no recording. Instrument and sound-effect parameters are fitted to
recordings, and each preset or recipe names its reference in its `source` field. Only
CC0, public-domain or no-restriction recordings, each checked on its own page, are used
(`ASSET-MODIFICATIONS.md`, Instrument models fitted to recordings).

| Id                    | Source                                                                  | Licence                | Condition                                                                                                              | Recorded as                        |
| --------------------- | ----------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `iowa-mis`            | University of Iowa Electronic Music Studios, Musical Instrument Samples | `unrestricted`         | The site states the recordings "may be downloaded and used for any projects, without restrictions".                    | `University of Iowa MIS`           |
| `freesound`           | Freesound                                                               | `cc0`                  | Only items whose own page reads "Creative Commons 0". Never an item under CC-BY or CC-BY-NC.                           | `Freesound`, `hammondman`          |
| `wikimedia-commons`   | Wikimedia Commons                                                       | `cc0`, `public-domain` | Only files marked CC0 1.0 or public domain.                                                                            | `Wikimedia Commons`, `Commons CC0` |
| `bigsoundbank`        | BigSoundBank (Joseph Sardin)                                            | `cc0`                  | Sounds the site marks CC0.                                                                                             | `BigSoundBank`                     |
| `vcsl`                | Versilian Studios Community Sample Library                              | `cc0`                  | CC0 1.0 (the library's `LICENSE`).                                                                                     | `VCSL`, `Versilian Studios`        |
| `freepats`            | FreePats                                                                | `cc0`                  | Only instruments FreePats publishes as CC0.                                                                            | `FreePats`                         |
| `karoryfer`           | Karoryfer Samples                                                       | `cc0`                  | Only instruments marked CC0.                                                                                           | `Karoryfer`                        |
| `jsteeldrum`          | Jack Learman, jSteelDrum                                                | `cc0`, `public-domain` | CC0 / Unlicense public domain.                                                                                         | `jSteelDrum`                       |
| `internet-archive`    | Internet Archive (radio aporee: Franco Marenco, Cuarentena)             | `public-domain`        | The item's own page reads Public Domain Mark 1.0 (owner-approved fallback for the bandoneon).                          | `Franco Marenco`                   |
| `cc0-contributors`    | Individual contributors' CC0 recordings named by author                 | `cc0`                  | Each recording individually checked and marked CC0; the quoted licence is kept in the reference folder's `SOURCE.txt`. | `stamperadam`, `itsclipping`       |
| `published-acoustics` | Published acoustics research                                            | `unrestricted`         | Parameters only, taken from a paper's published results; no audio and no figure is used.                               | `published acoustics`              |

## Pictures

Pictures are made for GladOffice, so the record's source is its method
(`packages/templates/assets/manifest.json`, `method`), and its `license` is `CC0-1.0`. Each
record also names its `generator` and `author`, and a `source` field is a path inside the
package, never a URL.

| Id          | Source                                                                                                             | Licence | Condition                                                                             | Recorded as           |
| ----------- | ------------------------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------- | --------------------- |
| `generated` | Pictures generated for GladOffice with AI image tools by the owner's agents (Codex, Dot, Opus), or supplied by him | `cc0`   | Dedicated CC0-1.0 in its record; the prompt or the supplied original is kept with it. | `native`              |
| `code-art`  | Pictures drawn in code (SVG, HTML, Pillow, procedural textures)                                                    | `cc0`   | GladOffice's own drawing; nothing traced from a third-party picture.                  | `code`                |
| `derived`   | Pictures derived from another GladOffice picture (rembg cut-outs, pictures extracted from a template's own data)   | `cc0`   | The original is itself on this list and keeps its licence.                            | `cutout`, `extracted` |

SVG assets drawn for the SVG asset library (`docs/spec/svg-asset-library.md`) are original
work for GladOffice under CC0 1.0 (svg-asset-library.md, Licence), and need no row, except the set
styles' below.

## SVG asset sets

The library's four set styles (owner, 2026-11-21; `docs/spec/svg-asset-library.md`, 4. Styles,
Set styles) re-cut drawings of these CC0 sets. Their records are
`apps/svg/library-provenance.json`; `tools/svg-assets/import.mjs`, not this guard, refuses an
asset whose delivery record names another set than its style's, or a licence other than
CC0-1.0 (section 14 there).

| Id                         | Source                     | Licence | Condition                                                                                                             | Recorded as                |
| -------------------------- | -------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `humaaans`                 | Humaaans (Pablo Stanley)   | `cc0`   | The author's own release (humaaans.com, Gumroad), never Blush's copy, whose terms forbid redistribution.              | `humaaans`                 |
| `open-peeps`               | Open Peeps (Pablo Stanley) | `cc0`   | The author's own release (openpeeps.com, Gumroad), never Blush's copy; coloured only with the set's official palette. | `open-peeps`               |
| `kenney-toon-characters-1` | Kenney, Toon Characters 1  | `cc0`   | The kit's `License.txt` reads Creative Commons Zero.                                                                  | `kenney-toon-characters-1` |
| `kenney-shape-characters`  | Kenney, Shape Characters   | `cc0`   | The kit's `License.txt` reads Creative Commons Zero.                                                                  | `kenney-shape-characters`  |

## Map data

The SVG library's map outlines (owner decision, 2026-12-03; `docs/spec/svg-asset-library.md`,
14, Map outlines) are drawn by `tools/svg-assets/natural-earth.mjs` from these datasets, read
from a local download with GladOffice's own shapefile reader. Land only: no country border,
name, flag or claim is drawn. Not read by the guard (the assets name it in their `author`).

| Id              | Source                                                                                                                                                                                                 | Licence         | Condition                                                                                                                                                                                                                                                                                       | Recorded as                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `natural-earth` | Natural Earth (naturalearthdata.com), version 4.1.0 of 1:50m Land (`ne_50m_land.zip`) and 5.0.0 of 1:110m Geography Regions (`ne_110m_geography_regions_polys.zip`), from `naciscdn.org/naturalearth/` | `public-domain` | Natural Earth is in the public domain ("No permission is needed to use Natural Earth"). Used: the land polygons (coastlines) and, to assign land to a continent, the continent and island-group areas' `REGION` field. The admin-0 country layer is not used. The derived outlines are CC0-1.0. | `GladOffice (Natural Earth data)` |

## 3D models

Not read by the guard yet (`packages/model-library/SOURCES.md` records them).

| Id          | Source     | Licence | Condition                                             | Recorded as  |
| ----------- | ---------- | ------- | ----------------------------------------------------- | ------------ |
| `kenney`    | Kenney     | `cc0`   | Each kit's `License.txt` reads Creative Commons Zero. | `Kenney`     |
| `polyhaven` | Poly Haven | `cc0`   | Every Poly Haven asset is CC0.                        | `Poly Haven` |

## Not approved

Left out on purpose; each stays out until the owner decides otherwise.

- Any CC-BY, CC-BY-SA, CC-BY-NC or other licence that needs credit, share-alike or a
  non-commercial limit. A rejected alternative may appear in an evidence log of a repair
  record; it is never the source.
- Quaternius packs (its licence forbids redistribution as a model library).
- jRhodes samples, whose upstream licence conflicts with a downstream CC0 statement.
- KernScores / Humdrum repositories (CC-BY-NC-SA and unstated encoding licences).

## The guard

`bun run check:asset-sources` (`tools/check-asset-sources.mjs`) reads the tables above and
fails, naming the record, when:

- a record names a source none of the tables of its kind lists, or its licence is not one
  the row allows;
- a record's source text names a CC-BY, share-alike, non-commercial or no-derivatives licence;
- a classical piece has no `meta.source`, or a PDMX score's `url` does not name its MuseScore
  score id;
- a picture record lacks `generator`, `author` or the `CC0-1.0` licence, or its `source` is a URL;
- it cannot read a record file, or finds no records of a kind (a moved file must not turn the
  guard into a pass).

It matches the names it finds, not what is behind them: a source on the list still needs its
own licence checked on its own page, and a record that names two sources passes when it names
one listed source.

## Acceptance (test names)

`tools/tests/check-asset-sources.test.mjs`:

- `the repository's music, sound and picture records all name approved sources`
- `the tables of this file parse into sources of four kinds`
- `a music record from a source not on the list fails`
- `a music record with a licence its source does not allow fails`
- `a PDMX score without its MuseScore id fails`
- `a source text naming CC-BY or share-alike fails`
- `a sound source is found in single, double, template and multi-line string literals`
- `a picture record without CC0-1.0, a generator or a local source fails`
- `a classical piece without meta.source fails`
- `no music record cites the PDMX licence file that is not in the repository`
- `the PDMX rights review states the facts the records rely on`
