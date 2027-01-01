# GladOffice notices

This is GladOffice's NOTICE file (Apache License 2.0, section 4(d)). It says which licence
covers which part of GladOffice, and it carries the attribution notices that must go with
every copy, changed or not.

## Licences at a glance

| What                             | Licence      | Full text                                        |
| -------------------------------- | ------------ | ------------------------------------------------ |
| Code, and text in the app or CLI | Apache-2.0   | [LICENSE](LICENSE)                               |
| Templates                        | MIT          | `packages/templates/LICENSE`                     |
| Pictures                         | CC0-1.0      | [CC0 1.0][cc0]                                   |
| Music library scores             | CC0-1.0      | `packages/music-library/library/LICENSE-CONTENT` |
| Website-only text                | CC BY-SA 4.0 | [CC BY-SA 4.0][by-sa]                            |
| Prompts to copy                  | CC0-1.0      | [CC0 1.0][cc0]                                   |
| Fonts and third-party components | their own    | the third-party notices (below)                  |

[cc0]: https://creativecommons.org/publicdomain/zero/1.0/legalcode
[by-sa]: https://creativecommons.org/licenses/by-sa/4.0/legalcode

- **Code** is GladOffice's code, including the code derived from GenOffice. **Text in the
  app or CLI** is text that ships inside the app or the command-line tool, such as the AI
  guides and the in-app help.
- **Templates** are `packages/templates`: the template library, its validator and search
  index.
- **Pictures** are the template picture library, the SVG library artwork and the pixel
  assets; per-picture credits are in `packages/templates/assets/manifest.json`. Data that
  `packs.json` pins, that file and the music library among it, comes from the
  releases of `gladoffice/assets` (`bun run assets:fetch`) under the same licences.
- **Website-only text** is the prose that appears only on GladOffice's websites: the style
  descriptions on the Styles site and the articles on the Help site.
- **Prompts to copy** are the prompts that the Styles site and the app give you to copy,
  such as the style prompts. Check what AI makes from a prompt before you use it, including
  whether it infringes anyone's rights.
- Changes to copied fonts and assets are recorded in
  [ASSET-MODIFICATIONS.md](ASSET-MODIFICATIONS.md).

Per-file SPDX notices identify the applicable licence where the format supports comments;
JSON package metadata uses licence fields. GenOffice files that GladOffice changed say
`Modified by GladOffice.` after their SPDX line.

**The third-party notices.** Every web build generates `licenses/THIRD-PARTY-NOTICES.txt`
from the modules, assets and WebAssembly it ships (`tools/gen-web-notices.mjs`, from the
bundle graph at build time), with the full licence text of every bundled component. The live
site's copy is <https://gladoffice.com/licenses/THIRD-PARTY-NOTICES.txt>, and each GitHub
Release carries its build's copy. Below, "the third-party notices" means that file.

### Additional permission for your works

In addition, documents, slides, sites, videos, music and other works you make with
GladOffice's templates, pictures, icons, music and sounds may be used for any purpose,
including commercial use, without attribution and without including any licence notice.
This permission is about your works. Fonts and third-party components keep their own
licences.

## Attribution

```text
GladOffice
Copyright 2026 Tom Chen and GladOffice contributors
https://gladoffice.com
https://github.com/gladoffice/gladoffice

This product includes software developed for GladOffice.
```

```text
GenOffice
Copyright 2026 Mainfunc, Inc.

This product includes software developed at Mainfunc, Inc.
```

## GladOffice's own parts

### PDF editor

`apps/pdf` is by the author of GladOffice and is Apache-2.0, like the rest of GladOffice's
code (`apps/pdf/LICENSE`). Its in-place text editing core is derived from Stirling PDF (MIT,
Copyright (c) 2025 Stirling PDF Inc. and the Stirling PDF contributors); those files keep the
MIT licence, whose full text the third-party notices list with them. Its bundled fonts, OCR
data and libraries are listed in `apps/pdf/THIRD_PARTY_NOTICES.md`.

### Design editor and template library

`packages/artboard` (the design editor and its template gallery components) is by the author
of GladOffice and is Apache-2.0. `packages/templates` (the template library, validator and
search index) is by the same author and is MIT (`packages/templates/LICENSE`).

### byeskills

`packages/stylepick` (the style catalogue, its prompt fragments and keywords, and the design
core) comes from byeskills (https://byeskills.com), by the same author as GladOffice,
imported with its history. Its licences and the notices of the sources it adapts are in
`packages/stylepick/LICENSE` and `packages/stylepick/NOTICE`; among them, the paper and ink
colours in `packages/stylepick/data/color.json` come from yanliudesign/mono-color-skill (MIT,
Copyright (c) 2026 Yan Liu).

### Pictures and artwork

Dot created the native-alpha pictures in template library packs PX-C01 through PX-C04,
PX-D01 through PX-D28, PX-E01 through PX-E30, PX-CR1, PX-ER1, PX-RD1 and PX-RD2 for GladOffice
and dedicated them to CC0-1.0. Per-picture credits are in
`packages/templates/assets/manifest.json`.

Dot (GPT-6.2 Astra xhigh) drew the SVG-G01 through SVG-G08, SVG-H01, SVG-H02v2 through
SVG-H65v2, SVG-J01 through SVG-J103, SVG-RD1, SVG-STYLEPILOT1 and SVG-STYLES1 illustrations,
icons, decorations, backgrounds and patterns for GladOffice and supplied the SVG-GR1 and
SVG-GR2 redraws. Duet (Claude Opus 5.5) drew the SVG-H66v2 through SVG-H85v2 drawings for
Dot's briefs. The artwork is dedicated to the public domain under CC0 1.0 Universal. Dot
(GPT-6.2 Astra xhigh) also drew the 394 pixel assets of the PG1 series under CC0 1.0; the
template picture library carries them as PNG and APNG pictures made from the same sources.

The map outlines (the world, the continents and regions) and the maps of the artboard
editors (`packages/geo`, the geo pack), which draw countries, states and provinces and look
places up, are made with Natural Earth (naturalearthdata.com) data, free vector map data in
the public domain.

### pxl and loom

The design editor's Shades (`packages/artboard/src/utils/ramp.ts`) follow the idea of
`shades()` in pxl (https://github.com/uilianks/pxl, MIT, by uilianks; pxl is itself a fork
of https://github.com/crsolver/claude-pxl): a hue-shifted ramp made from one colour, with
cooler, more saturated shadows and warmer, paler lights. Its procedural textures
(`packages/artboard/src/textures/procedural.ts`) follow the approach of loom
(https://github.com/uilianks/loom, MIT, by uilianks): materials built from periodic fields
(value noise, cells, ridged noise, strokes) that are seamless by construction. Both were
written for GladOffice in TypeScript (OKLCH for the ramps; 4-bit indexed PNG tiles for the
textures); no source file of either project is included.

### WOFF2 decoder

`packages/fonts` turns the self-hosted WOFF2 fonts into TrueType/OpenType bytes for PDF
output with its own decoder (`packages/fonts/src/woff2.ts`, Apache-2.0), written from the W3C
WOFF2 specification. It reads the Brotli-compressed tables with the WOFF2 reader and Brotli
decoder bundled in @pdf-lib/fontkit, which the third-party notices list. Its tests compare
the result with woff2-encoder 2.0.0 (https://github.com/itskyedo/woff2-encoder, MIT,
Copyright (c) 2023-PRESENT Kyedo), a build of Google's woff2 library that is a test-only
dependency and is not shipped.

## Music

### Music library scores and synthesized sound

The music library ships note data (`.gladmusic`), not recordings. The original library
pieces and classical score files are CC0 1.0 Universal; the dedication and full legal text
are in `packages/music-library/library/LICENSE-CONTENT`. The library code, browser
synthesizer, instrument parameter files and the sound-effect recipes are GladOffice
software under the Apache License 2.0. No recordings ship. Five sound-effect recipes were
analysed from reference recordings kept outside the repository; ASSET-MODIFICATIONS.md,
"Sound effects analysed from recordings", credits those sources.

Thank you to the contributors of OpenScore (https://github.com/OpenScore), PDMX
(https://github.com/pnlong/PDMX) and Mutopia (https://www.mutopiaproject.org/) for CC0 and
public-domain score encodings, and to the libraries and contributors who preserve
public-domain prints. Each classical score names its own sources in `meta.source`.
Pachelbel's Canon credits the CC0 Bonds encoding and the public-domain Seiffert edition and
Berlin manuscript available through IMSLP (https://imslp.org/). Happy Birthday to You is
transcribed from Mildred J. Hill's Good-Morning to All in Song Stories for the Kindergarten
(Chicago: Clayton F. Summy Co., 1896, p. 3), from the public-domain scan at the Internet
Archive (https://archive.org/details/SongStoriesForTheKindergarten), with the traditional
birthday words. Only CC0 or public-domain score material ships.

### Music editor: VexFlow, Bravura and tonal

The music editor (`apps/music`) draws notation with VexFlow 5.12.0
(https://github.com/vexflow/vexflow, MIT, Copyright (c) 2010 Mohit Muthanna Cheppudira and
the VexFlow authors), imported from its `vexflow/core` entry, which bundles no fonts. Its
music font is Bravura 1.392 (https://github.com/steinbergmedia/bravura), Copyright (c)
2019-2021 Steinberg Media Technologies GmbH, under SIL OFL 1.1 with the Reserved Font Name
"Bravura", taken unmodified from @vexflow-fonts/bravura 1.0.2 and served from GladOffice's
own origin, never from VexFlow's default font host. Music theory (chord symbols, keys, note
names) comes from tonal's @tonaljs/chord, key and note packages
(https://github.com/tonaljs/tonal, MIT, Copyright (c) 2015 danigb). The full licences are in
the third-party notices.

### Music MP3 export

The MP3 encoder uses rusty_mp3 1.0.5 (Apache License 2.0), unmodified, from
https://github.com/Remade-With-Rust/remade_ffmpeg_rs. GladOffice's Apache-2.0 wrapper only
sanitizes PCM; upstream flushes the tail and writes gapless metadata. The LAME-style tag
describes the metadata format; LAME is not included. Full dependency and Rust runtime
licences are in the third-party notices. The desktop app links the same wrapper and crate
natively.

### AAC encoder (fdk-aac-free)

Where the browser cannot encode AAC, the sound of MP4 videos and M4A files is encoded with
fdk-aac-free 2.0.3, the "Third-Party Modified Version of the Fraunhofer FDK AAC Codec Library
for Android" that Fedora distributes, from which the HE-AAC parts were removed
(https://src.fedoraproject.org/rpms/fdk-aac-free). GladOffice uses its AAC-LC encoder only,
compiled unmodified to WebAssembly (`packages/audio-core/src/encoders/fdk_aac.wasm`) with
GladOffice's own Apache-2.0 C interface and build script (`tools/aac-wasm`). It is Copyright
1995 - 2018 Fraunhofer-Gesellschaft zur Förderung der angewandten Forschung e.V., under the
Software License for The Fraunhofer FDK AAC Codec Library for Android, whose complete text is
in `tools/aac-wasm/LICENSE-FDK-AAC.txt` and in the third-party notices. That licence grants
no patent licence. GladOffice charges no fee for it, and Fraunhofer does not endorse
GladOffice.

Source offer: the complete source code of the encoder is available free of charge as the
unmodified release archive fdk-aac-free-2.0.3.tar.gz (SHA-512
d5dcb11d95acd3671fe0d92f5a4954b3f25faf0937d7f94a02bec9d7e556b321f4e3205b91fe40b3475f04ee9f879609c6419a6c699f5d854658c9a6f8b524f1),
from GladOffice at
https://github.com/gladoffice/gladoffice/releases/download/source-fdk-aac-free-2.0.3/fdk-aac-free-2.0.3.tar.gz
and from Fedora at
https://src.fedoraproject.org/repo/pkgs/fdk-aac-free/fdk-aac-free-2.0.3.tar.gz/sha512/d5dcb11d95acd3671fe0d92f5a4954b3f25faf0937d7f94a02bec9d7e556b321f4e3205b91fe40b3475f04ee9f879609c6419a6c699f5d854658c9a6f8b524f1/fdk-aac-free-2.0.3.tar.gz.
The interface and the build that make the WebAssembly file from it are in `tools/aac-wasm` in
GladOffice's source (https://github.com/gladoffice/gladoffice/tree/main/tools/aac-wasm).

### Music instrument references

No recording ships with GladOffice: every instrument is synthesized by code from small
parameter sets. Those parameters were fitted to the public-domain or CC0 recordings, or
derived from the published acoustics, listed here with thanks (by preset):

- accordion: FreePats Button Accordion HN, Jeff Stauffer, Hohner button accordion (CC0)
- bagpipe: IowaSpaceWizard, Great Highland bagpipe chanter and drones (Freesound CC0)
- bandoneon: Franco Marenco, Cuarentena balcony bandoneon (Public Domain Mark 1.0)
- banjo: itsclipping, SX six-string banjo / ganjo (CC0)
- bell: Versilian Studios VCSL, Tubular Bells 1 (CC0)
- bongos: Wikimedia Commons CC0 recording: "Bongo sound" by MarleneAyni
- brassSection: University of Iowa MIS, Bb trumpet and tenor trombone; independent synthesized players
- cajon: Wikimedia Commons CC0 recording: bulerías with palmas and cajón by Santiago Sánchez Cifuentes (bass stroke only)
- celesta: stamperadam, Celeste Samples (CC0)
- cello: University of Iowa MIS, cello (Charles Quenoil 1923, Yoo-Jung Chang, 2012)
- charango: Freesound CC0, Bmangelo: Charango_improv.wav (HQ MP3 preview, short monophonic cuts)
- clap: Wikimedia Commons CC0: Palmas sevillanas (flamenco clapping), 160 BPM, by Santiago Sánchez Cifuentes
- clarinet: University of Iowa MIS, Bb clarinet (Christine Bellomy)
- cleanGuitar: FreePats CC0, FSBS Fender electric guitar, clean bridge pickup
- congas: FreePats World Percussion (2020-09-05), Versilian Studios conga recordings (CC0); slap modeled from open/muted strokes
- cowbell: Wikimedia Commons public domain: Cowbell, by Freddythehat
- crash: University of Iowa MIS, Cymbals: 13", 17", 18" and 20" crash, stick
- distortionGuitar: FreePats CC0, FSBS Fender electric guitar, distorted bridge pickup
- dizi: Hypnotriod, Freesound CC0 dizi natural notes G4–D6 (five notes)
- djembe: Wikimedia Commons recordings: "Djembe accompaniment" by Michi Henning (CC0), "Djembe" by Freddythehat (public domain)
- doubleBass: University of Iowa MIS, double bass (Wurlitzer upright, Alison Mann, 2001)
- epiano: published acoustics: Florian Pfeifle; Shear and Wright
- erhu: Freesound CC0: Hybridkin #748144, irzirgpznj #477169, tarane468 #569838–#569841
- fingerBass: Karoryfer Samples CC0, Black And Blue Basses, Darkblack finger plucks
- flute: University of Iowa MIS, Sonja Feig, concert flute
- frenchHorn: University of Iowa MIS, French horn (Jessica Wiskus)
- glockenspiel: University of Iowa MIS, bells plastic mallets (sounding pitch)
- gong: University of Iowa MIS, Gongs/Tamtams: 20" wind gong, 22", 28" and 40" tam-tams
- guzheng: Freesound CC0: Pufermufin, LOVELY CHINESE GUZHENG PLUCKED (#396868, microphone recording)
- harmonica: VCSL CC0, Hohner Special 20 C harmonica (Versilian Studios LLC)
- harp: FreePats Concert Harp, K. Smith / Versilian Studios (CC0)
- harpsichord: VCSL, Italian harpsichord stop 1 (Versilian Studios LLC, CC0)
- hiHat: University of Iowa MIS, Cymbals: hi-hat, stick and foot close
- kickDrum: Freesound CC0: Sonor kick drum, three heads, six pressures (gerudobombshell)
- kora: Freesound CC0, nome_diva: Kora.wav with Ronan Mallejac (HQ MP3 preview)
- koto: Freesound CC0: zacate, The Koto (#714936, provenance unspecified); Mondschein90, Koto Hit (#175672, DSK Asian DreamZ)
- mandolin: Taku19810729, mandolin-CDEFGABC.wav, Freesound 255837 (CC0)
- marimba: University of Iowa MIS, marimba yarn mallets
- musicBox: Joseph Sardin, BigSoundBank music box (CC0)
- ney: avnonsen, Freesound CC0 #440817, Ney Melody_09 (stable single-note cuts)
- nylonGuitar: University of Iowa MIS, Guitar (Raimundo 118 classical guitar, nylon strings)
- organ: hammondman, real tonewheel organ with slow rotary speaker (CC0)
- oud: Freesound CC0, hammondman: real oud G2, A2 and C3 (HQ MP3 previews)
- piano: University of Iowa MIS, Steinway & Sons model B
- pipa: Freesound CC0: selfdestructbutton, lil pipa riff (#569572, GarageBand); register extrapolation after Chen and Huang (2011)
- quena: MarleneAyni, Freesound CC0 #569392, unprocessed reed quena G scale
- ride: University of Iowa MIS, Cymbals: 21" ride, stick
- saxophone: University of Iowa MIS, alto saxophone with and without vibrato (Michael Giles)
- shaker: Wikimedia Commons public domain: Caxixi, by Freddythehat
- shakuhachi: --DeletedUser--, Commons CC0 Shakuhachi-flute-440Hz; synthtodd CC0 phrase (pitch motion only)
- sitar: Freesound CC0 recordings: "Raw Sitar Hits" by jonsept (#418063) and a sitar string by #42192
- slapBass: published acoustics: Issanchou, Le Carrou, Touzé, Fabre and Doaré (2018)
- snareDrum: Freesound CC0: Premier Artist Maple tight and loose (bigjoedrummer), acoustic snares (johnnydekk, KEVOY)
- steelGuitar: University of Iowa MIS, Guitar (Raimundo 118 classical guitar), with steel strings: brighter and longer
- steelpan: Jack Learman jSteelDrum v2, hand-made Trinidad steelpan, CC0 / Unlicense public domain
- stringSection: University of Iowa MIS, violin, viola, cello and double bass (as for the solo strings)
- tabla: Freesound CC0 recordings: tabla bols by mmiron (pack 8162), dha strokes by subodh3012, na by Ninad_P
- taiko: Wikimedia Commons CC0, Scott Harding's Taiko, Singapore Wind Symphony Percussion Ensemble
- tambourine: University of Iowa MIS, Tambourines: three tambourines, normal stroke
- timpani: Wikimedia Commons CC0, spt3125, 64 cm timpani, yarn mallet, centre strike
- toms: Freesound CC0: Gretsch Catalina Maple 8", 12", 14" floor (bigjoedrummer), Pearl MLX 16" floor (stuntstudio), floor tom (kiddinla), high and low tom (johnnydekk)
- triangle: University of Iowa MIS, Hand Percussion: 6" and 8" triangles
- trombone: University of Iowa MIS, tenor trombone (1997)
- trumpet: University of Iowa MIS, Bb trumpet (Aren Van Houzen), vibrato and non-vibrato
- tuba: University of Iowa MIS, Mirafone 1865U CC tuba, David Spies (2003)
- ukulele: FreePats Flight Fireball tenor ukulele, Mateusz Dąbrowski (CC0)
- vibraphone: University of Iowa MIS, vibraphone sustain
- viola: University of Iowa MIS, viola (Charletta Taylor, anechoic, 1996)
- violin, fiddle: University of Iowa MIS, violin (Josue Jean-Francois, anechoic, pre-2012)
- woodblock: University of Iowa MIS, Hand Percussion: 5.5", 6.5", 7", 8.5" and 10" woodblocks
- xylophone: University of Iowa MIS, xylophone hard rubber mallets

## Fonts

The fonts the app bundles and their licences are documented in
`apps/docs/src/renderer/fonts/README.md`.

### Fonts in the npm package

The gladoffice npm package (`packages/cli`) ships the metric-compatible faces Carlito GO and
Liberation Sans, Serif and Mono (SIL OFL 1.1, text in `office-fonts-LICENSE.txt`) and Caladea
(Apache License 2.0, copyright Huerta Tipografica, `LICENSE`) as WOFF2 for its Word and Excel
to PDF pages. Its `THIRD-PARTY-LICENSES.txt` lists every bundled npm package with its licence
and the reviewed texts some do not ship, such as HarfBuzz's for `harfbuzz-subset.wasm`.

It also ships, in `pdf-fonts/`, the WOFF2 slices of Heebo (copyright 2014 The Heebo Project
Authors), Noto Sans, Noto Sans Arabic, Noto Naskh Arabic, Noto Sans Devanagari and Noto Sans
Thai (copyright 2022 The Noto Project Authors), Noto Sans SC and Noto Sans KR (copyright
2014-2021 Adobe, with Reserved Font Name 'Source') and Source Serif 4 (copyright 2014-2023
Adobe, with Reserved Font Name 'Source'), each under the SIL Open Font License 1.1 with its
`OFL.txt` beside it, for its PDF fallback text, the music score PDF's shaped words and the
image text drawn without the app.

### GladOffice Rare Han

The PDF editor's rare-character fallback font, GladOffice Rare Han, is derived from HanaMinB
of the Hanazono font 2017 (Copyright (c) 2013, GlyphWiki Project, with Reserved Font Name
"Hanazono Font", "HanaMinA", "HanaMinB", "花園フォント", "花園明朝A" and "花園明朝B"; glyphs
created by GlyphWiki, http://glyphwiki.org/), used under the SIL Open Font License 1.1 and
renamed as it requires. The full Hanazono licence
(`apps/pdf/assets/fonts/Hanazono-LICENSE.txt`) is in the third-party notices.

### Xiaolai SC and Xiaolai Mono SC

Xiaolai SC and Xiaolai Mono SC are derived from lxgw/kose-font v3.126
(https://github.com/lxgw/kose-font/releases/tag/v3.126), copyright 2020-2024 LXGW and 2014
Nozomi Seto, under SIL OFL 1.1, with no Reserved Font Name declared. GladOffice slices the
upstream TrueType files into unicode-range WOFF2 files; upstream internal names, layout
features and hinting are retained. Source hashes and reproduction are in
ASSET-MODIFICATIONS.md. The complete `OFL.txt` is beside each family in
`packages/fonts/hosted/xiaolaisc` and `xiaolaimonosc`, and is in the third-party notices.

### STIX Two Math

STIX Two Math, the font equations draw in where the device has no Cambria Math, is STIX Two
Math 2.13 b171 from stipub/stixfonts
(https://github.com/stipub/stixfonts/releases/tag/v2.13b171), copyright 2001-2021 The STIX
Fonts Project Authors, under SIL OFL 1.1 with the Reserved Font Name "TM Math"; STIX Fonts
is a trademark of The Institute of Electrical and Electronics Engineers, Inc. Its WOFF2 file
is served unchanged; the complete `OFL.txt` is beside it in
`packages/fonts/hosted/stixtwomath` and in the third-party notices, and its hash is in
ASSET-MODIFICATIONS.md.

### The GladOffice wordmark

The GladOffice wordmark in the sites' running text uses two subsets of Outfit 1.100
(https://github.com/Outfitio/Outfit-Fonts), copyright 2021 The Outfit Project Authors, under
SIL OFL 1.1 with no Reserved Font Name: `packages/ui/src/fonts/wordmark-glad.woff2` and
`wordmark-office.woff2`, static instances with only the letters of the name, made by
`tools/build-wordmark-font.py`. The complete `OFL.txt` is beside the source font in
`packages/fonts/hosted/outfit`, and the subsets are recorded in ASSET-MODIFICATIONS.md.

### The interface fonts

The app's interface draws in Inter 4.001 (https://github.com/rsms/inter), copyright 2016 The
Inter Project Authors, and its code and paths in JetBrains Mono 2.211
(https://github.com/JetBrains/JetBrainsMono), copyright 2020 The JetBrains Mono Project
Authors, both under SIL OFL 1.1 with no Reserved Font Name. The app ships unchanged upright
slices of each (`packages/ui/src/fonts/Inter-*.woff2` and `JetBrainsMono-latin.woff2`) with
their complete licences beside them (`Inter-OFL.txt`, `JetBrainsMono-OFL.txt`); the files are
recorded in ASSET-MODIFICATIONS.md.

### Simplified Chinese authoring fonts

GladOffice WenKai GB derives from lxgw/LxgwWenkaiGB v1.530
(https://github.com/lxgw/LxgwWenkaiGB/releases/tag/v1.530), copyright 2022-2026 LXGW and
2020 The Klee Project Authors. OFL-1.1 reserves LXGW and the author's Chinese names. The
locally sliced regular/medium fonts use GladOffice WenKai GB in displayed and internal names;
the additional webfont naming permission is not assumed.

GladOffice Joy Sans derives from atelier-anchor/smiley-sans v2.0.1
(https://github.com/atelier-anchor/smiley-sans/releases/tag/v2.0.1), copyright 2022-2024
atelierAnchor. OFL-1.1 reserves Smiley and the Chinese family name. The sliced single
oblique face uses GladOffice Joy Sans in displayed and internal names, retaining the
original outlines.

Zhuque Fangsong derives from TrionesType/zhuque v0.212, the latest technical preview
(https://github.com/TrionesType/zhuque/releases/tag/v0.212), copyright 2023 Zhejiang JadeFoci
Techonology Co. LTD. Its `LICENSE.txt` is OFL-1.1 with no Reserved Font Name. The sliced
regular face retains its upstream internal names.

Resource Han Rounded CN derives from CyanoHao/Resource-Han-Rounded v0.990, the latest stable
release (https://github.com/CyanoHao/Resource-Han-Rounded/releases/tag/v0.990), copyright
2018-2019 Cyano Hao and 2014, 2015, 2018 Adobe. Its `LICENSE.txt` is OFL-1.1 and reserves
Source, not Resource Han Rounded. The sliced CN regular/bold faces retain their upstream
names.

Fusion Pixel 12px derives from TakWolf/fusion-pixel-font 2026.11.10
(https://github.com/TakWolf/fusion-pixel-font/releases/tag/2026.11.10), copyright 2022
TakWolf, under SIL OFL 1.1 with no Reserved Font Name; only its 12px proportional Simplified
Chinese build is used, with its upstream internal names. It is built from Ark Pixel
(copyright 2021 TakWolf), Cubic 11 (with the notices of JF Dot M+H 12, copyright 2005 M+ FONTS
PROJECT, and M+ BITMAP FONTS, copyright 2002-2004 COZ) and Galmuri (copyright 2019-2025 Lee
Minseo), each under SIL OFL 1.1; their licence texts follow its own in
`packages/fonts/hosted/font1-fusionpixel12px/LICENSE-OFL`.

These modified fonts are unicode-range WOFF2 slices made with FontTools 4.63.0 and Brotli
1.2.0; all source characters, layout features and hinting are retained. Copyright and licence
records remain intact. The original full licence texts are beside the families in
`packages/fonts/hosted/{gladofficewenkaigb,gladofficejoysans,zhuquefangsong,resourcehanroundedcn,font1-fusionpixel12px}/`
and in the third-party notices. Pinned source hashes, naming decisions and reproduction are
recorded in ASSET-MODIFICATIONS.md and `packages/fonts/tools/*.json`.

### Allo, Geist Serif and Maple Mono

Unicode-range WOFF2 slices of three fonts under SIL OFL 1.1 with no Reserved Font Name, made
with FontTools 4.63.0 and keeping their names:

- Allo v1.2.5 (https://github.com/joshpuckett/allo), copyright 2026 Josh Puckett and 2016 The
  Inter Project Authors; its optical size is fixed at the default.
- Geist Serif of Geist v1.10.0 (https://github.com/vercel/geist-font), copyright 2026 The Geist
  Project Authors.
- Maple Mono v8.1 (https://github.com/subframe7536/maple-font), copyright 2022 The Maple Mono
  Project Authors, without its Chinese characters.

Their licences are beside them in `packages/fonts/hosted/{font1-allo,font1-geistserif,font1-maplemono}/`
and in the third-party notices; the source hashes are in ASSET-MODIFICATIONS.md.

### Google Sans and TikTok Sans

Google Sans, Google Sans Flex, Google Sans Code and TikTok Sans are open fonts under SIL OFL
1.1, used unchanged under their own names. Google and TikTok are trademarks of their owners;
GladOffice is not affiliated with or endorsed by them.

### BIZ UDGothic

BIZ UDGothic (https://github.com/googlefonts/morisawa-biz-ud-gothic), copyright 2022 The BIZ
UDGothic Project Authors, designed by Type Bank for Morisawa and distributed through Google
Fonts, is under SIL OFL 1.1. Its WOFF2 files are served unchanged from
`packages/fonts/hosted/font1-bizudgothic`, with the complete `OFL.txt` beside them.

## Icons

### Lucide icons

The app's icons drawn from Lucide (https://lucide.dev, ISC License, Copyright (c) Lucide Icons
and Contributors; some derived from Feather, MIT, Copyright (c) 2013-present Cole Bemis),
among them the agent dock's key-round, bot and square-pen, are vendored with their licence
beside them (`apps/web/src/vendor/lucide/LICENSE` and the other `vendor/lucide` folders);
ASSET-MODIFICATIONS.md lists each set.

### Phosphor Icons

The design editor's Phosphor icons (`packages/artboard/src/icons`) are the SVG files of
@phosphor-icons/core 2.1.1 (https://github.com/phosphor-icons/core, MIT, Copyright (c) 2023
Phosphor Icons), bundled unchanged as one lazily loaded chunk per weight. The editor wraps
each icon's paths in its own fill and marks the duotone layer (`opacity="0.2"`) with
`data-accent` when it reads them. The full licence is in the third-party notices.

## Libraries by feature

Unless a section says otherwise, the libraries below are used unmodified, and the third-party
notices list each one the web app bundles with its full licence.

### Rich text editing

Docs (`apps/docs`, `packages/docs-core`), its Markdown conversion (`packages/markdown-docx`)
and the command-line tool edit rich text with Tiptap (https://github.com/ueberdosis/tiptap,
MIT) and ProseMirror (https://prosemirror.net, MIT).

### Mediabunny

The video export of Slides and Design (`packages/artboard`) and the Video viewer
(`packages/viewer-video`) write MP4 and WebM files, Music (`apps/music`) and the audio core
(`packages/audio-core`) write M4A files, and Subtitles (`apps/subtitles`) reads a video's sound,
with Mediabunny 1.61.6 (https://github.com/Vanilagy/mediabunny), Copyright (c) 2026-present
Vanilagy and contributors, under the Mozilla Public License 2.0 (MPL-2.0). All use the
same copy, unmodified; its Source Code Form is available at that address and from the npm
package mediabunny@1.61.6. Its separately licensed encoder packages (LGPL MP3 and AAC) are
not used. Animated GIFs are written with gifenc 1.0.3 (https://github.com/mattdesl/gifenc,
MIT).

### resvg

The command line and MCP server (`packages/cli`) draw the image editor's text op with
resvg-js's WebAssembly build, @resvg/resvg-wasm 2.6.2 (https://github.com/thx/resvg-js),
Copyright (c) yisibl and contributors, under the Mozilla Public License 2.0 (MPL-2.0). The
package carries its JavaScript bundled and its `index_bg.wasm` as `dist/resvg.wasm`, both
unmodified. Their Source Code Form is resvg-js commit
9ca058462ac529120c8cc84ddcd6fef644cc5406 (tag v2.6.2) at that address, which takes resvg and
usvg 0.34 from https://github.com/zimond/resvg at 3495d8705b302d6d266748516973606ca9657906 (a
fork of https://github.com/RazrFalcon/resvg, MPL-2.0 at that version) and woff2 from
https://github.com/yisibl/woff2-rs at 88cce4cd07da2c3f35839068c6f73672700cfc8b, with their
Rust dependencies, among them rustybuzz, tiny-skia (BSD-3-Clause), fontdb and ttf-parser.
resvg-js keeps no Cargo.lock, so the crate graph is reconstructed in
`tools/web-notices/resvg-js-2.6.2-Cargo.lock` and checked against the crate paths inside the
shipped module. The package's `THIRD-PARTY-LICENSES.txt` holds the MPL-2.0 text and the full
licence of every one of those crates and of the Rust standard library that built it.

### 3D models

The 3D model viewer (`packages/viewer-model`) reads and writes glTF, GLB, OBJ and STL with
three.js 0.187.0 (https://github.com/mrdoob/three.js, MIT, Copyright © 2010-2026 three.js
authors): the core, its GLTF, OBJ and STL loaders, OrbitControls and its GLTF, OBJ and STL
exporters, loaded only when a model opens or is saved. A compressed glTF is read with the
decoders three.js ships, each loaded only for a file that needs it and served unmodified from
our own origin: the Draco decoder (https://github.com/google/draco, Apache License 2.0,
Copyright The Draco Authors), the Basis Universal transcoder for KTX2 textures
(https://github.com/BinomialLLC/basis_universal, Apache License 2.0, Copyright 2019-2026
Binomial LLC) and the meshopt decoder of meshoptimizer (https://github.com/zeux/meshoptimizer,
MIT, Copyright (c) 2016-2026 Arseny Kapoulkine). The video viewer (`packages/viewer-video`)
writes WebM and MP4 with Mediabunny and GIFs with gifenc (both above).

### Data formats

Code & Text (`apps/code`) converts between JSON, YAML, TOML, XML and CSV on Save As. YAML is
read and written with yaml 2.9.1 (https://github.com/eemeli/yaml, ISC, Copyright Eemeli Aro)
and TOML with smol-toml 1.9.1 (https://github.com/squirrelchat/smol-toml, BSD-3-Clause,
Copyright (c) Squirrel Chat et al.), both loaded only when such a conversion runs. The content
manager for websites (`packages/site-content`) reads front matter with the same two.

### Picture formats

The Image editor (`packages/image-editor`) loads its extra formats only when a file of that
format is opened or saved, each served from our own origin: TIFF with UTIF.js (utif2 4.1.0,
https://github.com/photopea/UTIF.js, MIT, Copyright (c) 2017 Photopea, with pako, MIT AND
Zlib), PSD with ag-psd 34.4.6 (https://github.com/Agamnentzar/ag-psd, MIT, Copyright (c) 2016
Agamnentzar, with pako (MIT AND Zlib) and base64-js (MIT)), animated GIF with gifenc 1.0.3,
the frames of an animated GIF with gifuct-js 2.1.2 (https://github.com/matt-way/gifuct-js,
MIT, Copyright (c) 2015 Matt Way, with js-binary-schema-parser 2.0.3, MIT, by the same
author), and AVIF with the encoder of jSquash 3.0.0 (https://github.com/jamsinclair/jSquash,
Apache License 2.0), a WebAssembly build of libavif 1.0.1 (BSD-2-Clause) and libaom 3.7.0
(BSD-2-Clause, with the Alliance for Open Media Patent License 1.0). A page of a PDF is drawn
by the PDF editor's PDFium build (@embedpdf/pdfium 2.15.1,
https://github.com/embedpdf/embed-pdf-viewer, MIT, with PDFium's own licence). HEIC is read
by GladOffice's own HEIF reader (Apache-2.0) and decoded by the browser's own HEVC decoder; no
HEVC decoder is shipped.

The desktop app (`apps/desktop`) encodes AVIF natively with ravif 0.13.0
(https://github.com/kornelski/cavif-rs, BSD-3-Clause, Copyright (c) 2020 Kornel) and rav1e
0.8.1 (https://github.com/xiph/rav1e, BSD-2-Clause, Copyright (c) 2017-2023 the rav1e
contributors, with the Alliance for Open Media Patent License 1.0), unmodified Cargo crates
listed with their full licences in the desktop's native notices
(`docs/spec/desktop-native-notices.md`).

### QR codes

The QR code tool and the Design editor make QR codes (`packages/tools-core`) with
qrcode-generator 2.0.4 (https://github.com/kazuhikoarase/qrcode-generator, MIT, Copyright (c)
2009 Kazuhiko Arase). The tool reads them with zxing-wasm 3.1.9
(https://github.com/Sec-ant/zxing-wasm, MIT, Copyright (c) 2023 Ze-Zheng Wu), a WebAssembly
build of ZXing-C++ 3.2.2 (https://github.com/zxing-cpp/zxing-cpp, Apache License 2.0) with
stb_image (https://github.com/nothings/stb, MIT or public domain), unmodified, served from our
own origin and loaded only when a code is read. The command line and MCP server (`everyday`) use
both, with the WebAssembly file in their package.

### SVG editor boolean operations

The SVG editor (`apps/svg`) combines shapes (union, subtract, intersect, exclude) with
polygon-clipping 0.15.7 (https://github.com/mfogel/polygon-clipping, MIT, Copyright (c) 2018
Mike Fogel and (c) 2016 Alexander Milevski) and its dependencies splaytree 3.2.3
(https://github.com/w8r/splay-tree, MIT, Copyright (c) 2019 Alexander Milevski) and
robust-predicates 3.0.3 (https://github.com/mourner/robust-predicates, the Unlicense, public
domain), loaded only when a boolean operation runs.

### SVG editor Optimized SVG

The SVG editor's Optimized SVG export (`apps/svg`, and the CLI's `svg export --format
optimized`) runs SVGO 4.1.0 (https://github.com/svg/svgo, MIT, Copyright (c) Kir Belevich),
its browser build with css-tree, csso (MIT), css-select, css-what (BSD-2-Clause) and sax
(BlueOak-1.0.0) inside, and the packages they depend on (boolbase, ISC; nth-check, domutils,
domhandler, dom-serializer, domelementtype and entities, BSD-2-Clause; mdn-data, CC0-1.0;
source-map-js, BSD-3-Clause), loaded only when that export runs.

### Lottie preview

The SVG Vector editor's Preview original animation plays an imported Lottie file with
lottie-web 5.13.0 (https://github.com/airbnb/lottie-web, MIT, Copyright (c) 2015 Bodymovin),
its full build, unmodified, inlined into one page of the content origin
(usercontent.gladoffice.com, or the desktop app's gladoffice-content scheme) and loaded only
there, on that button.

### MicroType Express decoder

`packages/pptx-engine/src/vendor/mtx` is a TypeScript port of the decompression half of
libeot (https://github.com/umanwizard/libeot, by Brennan T. Vincent, Mozilla Public License
2.0), used to read embedded EOT fonts in .pptx files. Its licence is in that folder's
`LICENSE` and in the third-party notices. The Source Code Form of the port is in the
GladOffice repository at that path (https://github.com/gladoffice/gladoffice).

### Spreadsheet formula engine

The Sheets engine (`packages/xlsx-wasm`, used by the browser, the desktop app and the CLI)
includes IronCalc 0.7.1 (https://github.com/ironcalc/IronCalc, MIT OR Apache-2.0, Copyright
(c) 2023 EqualTo GmbH, 2023 Nicolás Hatcher), its crates `ironcalc` and `ironcalc_base`
vendored in `packages/xlsx-wasm/vendor` with both licence texts. GladOffice modified them: a
smaller ZIP configuration, a fix for LibreOffice relationship files, and formula functions
IronCalc lacks; each changed file says so, and `packages/xlsx-wasm/vendor/README.md` lists
every change. The full licences are also in the third-party notices; the gladoffice npm
package (`packages/cli`) ships the same WebAssembly, and its `THIRD-PARTY-LICENSES.txt`
carries both IronCalc licence texts and those of every other crate in it and the Rust
standard library.

### Optional LibreOffice converter

The optional WebAssembly converter uses LibreOffice under the Mozilla Public License 2.0. Its
source is the pinned LibreOffice core revision 6dd1d8df23886f8459ffbf08d662b1516b7f86a3:
https://git.libreoffice.org/core/+/6dd1d8df23886f8459ffbf08d662b1516b7f86a3. GladOffice's
patches and build scripts are in `tools/lo-wasm`:
https://github.com/gladoffice/gladoffice/tree/main/tools/lo-wasm. The Linux desktop app may instead
run a LibreOffice the user installed (MPL-2.0); it is found on the user's system and never
bundled, downloaded or redistributed.

## AI models and text recognition

The models below run in the browser (and, where said, the CLI) with onnxruntime-web 1.31.1
(https://github.com/microsoft/onnxruntime, MIT, Copyright (c) Microsoft Corporation). The
runtime and every model are downloaded from our own origin on first use, and the third-party
notices list each with its full licence. GladOffice's conversions are recorded in
ASSET-MODIFICATIONS.md.

### Remove Background model and runtime

Remove Background's One-click remove (`packages/cutout`) runs U²-Net small (u2netp). The
weights are from U-2-Net by Xuebin Qin et al. (https://github.com/xuebinqin/U-2-Net, Apache
License 2.0); the ONNX export is the one published with rembg
(https://github.com/danielgatis/rembg, MIT, Copyright (c) 2020 Daniel Gatis), converted by
GladOffice to fp16 weights. Both licences are in `packages/cutout/assets`.

### Smart Upscale & Enhance model

Smart Upscale & Enhance (`packages/cutout`) runs Real-ESRGAN's small
general model (realesr-general-x4v3). The weights are from Real-ESRGAN by Xintao Wang
(https://github.com/xinntao/Real-ESRGAN, BSD 3-Clause License, Copyright (c) 2021, Xintao
Wang), converted by GladOffice to ONNX with fp16 weights. The licence is in
`packages/cutout/assets/LICENSE-Real-ESRGAN`. Training data: its authors trained the model on
DF2K (DIV2K and Flickr2K) and OST. DIV2K's terms say it is "made available for academic
research purpose only"; Flickr2K and OST state no licence.

### Image editor AI fill model

The AI mode of the image editor's Content-aware fill and Spot healing brush (removing an
object or blemish) runs MI-GAN 512 (Places2 weights) by Picsart AI Research
(https://github.com/Picsart-AI-Research/MI-GAN, MIT, Copyright (c) 2024 Picsart AI Research
(PAIR)), in its ONNX pipeline export converted by GladOffice to fp16 weights. Its licence is
in `packages/cutout/assets/inpaint`. The model was trained on Places2, offered by its authors
for academic research and education purposes; GladOffice's owner accepted those terms.

### Image editor Smart Denoise model

The image editor's Smart Denoise runs NAFNet-SIDD-width32 by Megvii Research
(https://github.com/megvii-research/NAFNet, MIT, Copyright (c) 2022 megvii-model, with
BasicSR's Apache-2.0 notice), converted by GladOffice to ONNX with fp16 weights. Its licence
is in `packages/cutout/assets/denoise`. The model was trained on SIDD (Smartphone Image
Denoising Dataset), which its authors publish under the MIT License.

### Text recognition's larger models (desktop app)

The desktop app's Recognize text can read with PP-OCRv6 small (detection and recognition), the
PP-OCRv5 mobile recognisers for Korean, Devanagari and Thai, and PP-LCNet's page
orientation model, all by the PaddlePaddle authors (https://github.com/PaddlePaddle/PaddleOCR,
Apache-2.0, code and weights; the ONNX files of https://huggingface.co/PaddlePaddle). Modified by
GladOffice: the first and last steps are in the graphs, the weights unchanged. The licence is in
`packages/cutout/assets/ppocr`. Their authors trained them on collected, partly unnamed pictures and
synthetic text. The reading of the detector's map follows PaddleOCR's.

### Offline speech model and data

Offline text to speech (`packages/tts`) runs Kokoro-82M v1.1-zh by hexgrad
(https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh, Apache License 2.0) in the browser and
the CLI, from the ONNX export by onnx-community
(https://huggingface.co/onnx-community/Kokoro-82M-v1.1-zh-ONNX, Apache License 2.0), its
weights quantised to 4 bits by GladOffice, with one English voice from Kokoro-82M v1.0
(https://huggingface.co/hexgrad/Kokoro-82M, Apache License 2.0). Its model card states that
the Chinese speakers' data was licensed to its authors by LongMaoData
(https://www.longmaosoft.com/). The pronunciation data is built from the CMU Pronouncing
Dictionary (https://github.com/cmusphinx/cmudict, BSD-style licence, Copyright (c) Carnegie
Mellon University), the jieba dictionary (https://github.com/fxsjy/jieba, MIT) and pypinyin's
phrase and character readings (https://github.com/mozillazg/python-pinyin, MIT); Traditional
Chinese is looked up with a character table from OpenCC (https://github.com/BYVoid/OpenCC,
Apache License 2.0). The music
editor's robot singer reads words with parts of the CMU Pronouncing Dictionary and of
pypinyin's readings (`packages/music-core/src/sing/lexicon-en.json`, `models/sing-zh.txt`).

### Offline speech to text models

Speech to text (`packages/stt`) runs Whisper base and small, and in the desktop app large-v3-turbo, by OpenAI
(https://github.com/openai/whisper, MIT, Copyright (c) 2022 OpenAI) on the device, exported to ONNX and quantised to 8 bits by GladOffice (`ASSET-MODIFICATIONS.md`), with
Silero VAD v6 (https://github.com/snakers4/silero-vad, MIT, Copyright (c) 2020-present Silero
Team) to find the speech. OpenAI trained Whisper on 680,000 hours of audio and transcripts
collected from the internet, and large-v3 and its turbo version on about 5 million hours, partly with
transcripts made by an earlier Whisper; the data is not published. Chinese results are put into one script
with character tables from OpenCC (https://github.com/BYVoid/OpenCC, Apache License 2.0). The
models are downloaded from our own site on first use.

### Offline translation engine and models

Translate document on the device and `gladoffice translate` (`packages/translate`) run the Bergamot
translation engine and the Firefox Translations models by Mozilla
(https://github.com/mozilla/translations, Mozilla Public License 2.0, where the source is),
unmodified but for the packing (`ASSET-MODIFICATIONS.md`), with the engine's script from Firefox
(https://github.com/mozilla-firefox/firefox, MPL-2.0), of which two lines are changed; the changed
file is in our repository (`packages/translate/src/vendor/bergamot`). The engine builds on Marian
(https://github.com/marian-nmt/marian-dev, MIT) and Google's SentencePiece (Apache License 2.0).
The models are downloaded from our own site on first use.

Mozilla trained the models on public collections of translated text, most of them from OPUS
(https://opus.nlpl.eu), which it names in its training configurations: NLLB, ParaCrawl,
MultiUN, WikiMatrix, Wikimedia, XLEnt, TED talks and others for all of them, UNPC for all but
German, and CCAligned, OpenSubtitles, Europarl, EuroPat, DGT and others for French, German and
Spanish; and on monolingual texts of HPLT and of news crawls. Each collection
has its own terms, and many gather text from the web. The model from English to Chinese was also
tuned on English sentences translated by a language model: Qwen3-235B-A22B (Apache License 2.0) by
what Mozilla's public data store holds for this pair; Mozilla does not say so of the released file.

### Desktop AI inference

The desktop app (`apps/desktop`) runs the same models natively with ONNX Runtime 1.28.3
(https://github.com/microsoft/onnxruntime, MIT, Copyright (c) Microsoft Corporation; on
Windows x64 its DirectML build 1.24.4 from the NuGet package
Microsoft.ML.OnnxRuntime.DirectML, also MIT), Microsoft's official shared library shipped
unmodified beside the app with its `LICENSE` and `ThirdPartyNotices.txt`, through the Rust
binding ort 2.0.0-rc.13 (https://github.com/pykeio/ort, MIT OR Apache-2.0, Copyright (c)
2023-2026 pyke.io and (c) 2020 Nicolas Bigaouette). NVIDIA's CUDA libraries and DirectML.dll
are not shipped; the app uses them only when they are on the user's system. ort is listed
with its full licences in the desktop's native notices (`docs/spec/desktop-native-notices.md`).

### Text recognition in the web app and the npm package

The web app and the gladoffice npm package (`packages/cli`, in `ocr/`) ship tesseract.js
7.0.0 (https://github.com/naptha/tesseract.js, Apache-2.0) and the SIMD LSTM WebAssembly core
of tesseract.js-core 7.0.0 (https://github.com/naptha/tesseract.js-core, Apache-2.0). The core
is unmodified; the npm package's `ocr/worker.cjs` is tesseract.js's Node worker bundled by
`packages/cli/build.mjs`, modified by GladOffice to load the one core shipped beside it
instead of choosing one at run time. The core is built with Emscripten 4.0.15 from a modified
Tesseract 5.1.0 (the fork https://github.com/Balearica/tesseract, Apache-2.0, Copyright the
Tesseract OCR authors) and contains Leptonica (BSD-2-Clause, Copyright (C) 2001-2020
Leptonica), the Independent JPEG Group's libjpeg 9a (this software is based in part on the
work of the Independent JPEG Group), libpng 1.6.38, zlib 1.2.12, libtiff, libwebp, giflib and
OpenLibm. Their full licences are in the third-party notices and in the npm package's
`THIRD-PARTY-LICENSES.txt` (texts reviewed in `tools/web-notices/provenance.json`). The npm
package does not ship language data: it downloads it from gladoffice.com, or reads a local
folder. tesseract.js's browser worker (`worker.min.js`) carries regenerator-runtime, zlibjs,
bmp-js, is-url (MIT), wasm-feature-detect, idb-keyval (Apache-2.0) and the browser buffer,
base64-js (MIT) and ieee754 (BSD-3-Clause) packages; the third-party notices list each with
its licence, and the worker's own `worker.min.js.LICENSE.txt`.

### Desktop text recognition

The desktop app (`apps/desktop`) recognises text natively with Tesseract 5.5.1
(https://github.com/tesseract-ocr/tesseract, Apache-2.0, Copyright the Tesseract OCR
authors), which contains Leptonica 1.85.0 (http://www.leptonica.org/, BSD-2-Clause, Copyright
(C) 2001-2020 Leptonica), both built from their unmodified release sources by
`apps/desktop/scripts/tesseract.mjs` into one library shipped beside the app with both
licences (`tesseract-LICENSE`, `leptonica-LICENSE`). Without it the app may use a Tesseract 5
already installed on the user's system. The language data are the same tessdata_fast files
the web app serves (Apache-2.0).

## Desktop app

### Desktop app updates

The desktop app's main process (`apps/desktop/electron`) bundles electron-updater 6.8.11
(https://github.com/electron-userland/electron-builder, MIT, Copyright (c) 2015 Loopline
Systems) and the packages it uses, unmodified. Every desktop package lists them with their
full licences in `resources/licenses/THIRD-PARTY-JS-NOTICES.txt`, generated from the bundle's
inputs (`docs/spec/desktop-native-notices.md`).

### Desktop AppImage

The Linux AppImage starts with the AppImage project's runtime (type2-runtime 20251108,
https://github.com/AppImage/type2-runtime, MIT, Copyright (c) 2004-23 probonopd), which contains
libfuse 3.15.0 (LGPL-2.1), squashfuse, musl, zstd, zlib and mimalloc, and carries libnotify
(LGPL-2.1) from Ubuntu 18.04, all as electron-builder's AppImage toolset ships them. Their full licences and the places of their source code are in
`resources/licenses/APPIMAGE-NOTICES.txt` in every Linux package
(`apps/desktop/licenses/APPIMAGE-NOTICES.txt`).

### Spelling dictionaries

The desktop app's spelling dictionaries are Chromium's Hunspell dictionaries
(https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries, commit
cee14e319bb7603a1157bb4d1e216be64ee82b77), served unchanged from the font site's `dict/`
(`packages/fonts/dict`, made by `tools/spell-dicts.mjs`). Each keeps its own licence, as
Chromium's README.chromium records it:

- under the GPL/LGPL/MPL tri-licence of Chromium's COPYING: af-ZA, bg-BG, ca-ES, cs-CZ,
  cy-GB, da-DK, de-DE, en-AU, en-CA, en-GB, en-US, es-ES, et-EE, fa-IR, fo-FO, fr-FR, gl,
  he-IL, hi-IN, hr-HR, hu-HU, hy, id-ID, it-IT, ko, lt-LT, lv-LV, nb-NO, nl-NL, pl-PL, pt-BR,
  pt-PT, ro-RO, sh, sk-SK, sl-SI, sq, sr, sv-SE, ta-IN, tr-TR, uk-UA and vi-VN;
- under a BSD-like licence: ru-RU (README_ru_RU.txt);
- under the Apache License 2.0: tg-TG (COPYING.Apache);
- under SCOWL's licence: en-GB-oxendict (README_en_GB_oxendict.txt).

Several READMEs also name the upstream project's own licence (hy MIT, ta-IN MPL 1.1, gl GPL).
Each dictionary's README (its authors and licence), the licence texts and its `.dic`, `.aff`
and `.dic_delta` sources are served beside the dictionaries in `dict/source/`, and are listed
in the third-party notices.

## Data

### Public holidays

The Dates tool's public holidays (`packages/tools-core/src/holidays/data`) are made from
python-holidays 0.111 (https://github.com/vacanza/holidays), Copyright (c) Vacanza Team and
individual contributors, dr-prodigy and ryanss, under the MIT License, by the generator of AHCal,
Copyright (c) 2026 AHCal contributors, also under the MIT License. Mainland China's days off and
make-up working days are those of the notices of the General Office of the State Council. English
names of states and provinces are from Unicode CLDR 47, under the Unicode License V3. The full
texts are in the third-party notices. What was changed: ASSET-MODIFICATIONS.md.

### Windows time zone names

The Calendar viewer (`packages/viewer-calendar/src/windows-zones.json`) maps Windows time zone
names to IANA time zones with data taken from Unicode CLDR 48
(https://github.com/unicode-org/cldr, `common/supplemental/windowsZones.xml`, the "001" rows),
Copyright © 1991-2013 Unicode, Inc., under the Unicode License V3, whose full text is in the
third-party notices. `tools/windows-zones.mjs` extracts the rows; the names are unchanged.
Other components under the Unicode License, such as the Unicode Character Database tables
inside HarfBuzz, are listed with it in the third-party notices.

### Time zones and their cities

Tools › Time zones (`packages/tools-core/src/zones/places.json` and `cities/*.json`) names the time
zones, their countries and their cities in the interface languages with data taken from Unicode
CLDR 49.1 (https://github.com/unicode-org/cldr-json, the packages `cldr-bcp47`, `cldr-core` and
`cldr-dates-full`), Copyright © 2001–2026 Unicode, Inc., under the Unicode License V3, whose full
text is in the third-party notices. `packages/tools-core/tools/zone-places.mjs` extracts them; the
names are unchanged.

### Microsoft PowerPoint built-in table style XML

Copyright Microsoft Corporation, used under its Open Specifications implementation
permission. The full notice is in
`packages/pptx-artboard/data/table-styles/MICROSOFT-LICENSE.txt`. Independent comparison
metadata and hashes: PPTX Studio C8, Copyright 2026 Dewiride Technologies, Apache-2.0, source
commit ed8b40a975535eed77f7f89040a805271d821e02. No third-party executable code was copied.

### OpenCC

Traditional Chinese (zh-TW) UI text and the zh-Hant template search terms are generated at
build time from the Simplified Chinese text by `tools/zh-tw.mjs` with opencc-js 1.4.2
(https://github.com/nk2028/opencc-js, MIT AND Apache-2.0, Copyright (c) 2020-2021 The nk2028
Project). Its conversion dictionaries come from opencc-data
(https://github.com/nk2028/opencc-data), Apache License 2.0, derived from OpenCC
(https://github.com/BYVoid/OpenCC, Apache License 2.0). opencc-js is a build-time dependency
and is not shipped; the generated text is.

### Office Open XML schemas

`tools/ooxml-validate/schemas` contains the ISO/IEC 29500-4:2016 (ECMA-376 Part 4,
Transitional) XML Schema files for PresentationML and DrawingML, as distributed in the
python-docx repository (ref/xsd), with one marked local amendment (see
`tools/ooxml-validate/README.md`). `am3d.xsd` there is the 3D model schema of Microsoft's
[MS-ODRAWXML], used under Microsoft's Open Specifications terms. They are used only by tests
and development tooling and are not shipped in the application.
