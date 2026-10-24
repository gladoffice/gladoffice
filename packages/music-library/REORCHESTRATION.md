<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music library re-orchestration

Re-orchestrated 2026-10-24 under the owner-approved plan of 2026-10-23. Implementation: `scripts/reorchestration.ts`;
batch runner: `scripts/reorchestrate.ts`; audio gate: `scripts/reorchestrate-render.ts`.

## Rules

- Stable FNV-1a piece/role/track seeds rotate style palettes; track names identifying an available, culturally fitting instrument take precedence.
- Synth pluck, bass, leads and pads remain in electronic/game styles. Electric piano remains in lo-fi, jazz, soul, city pop, funk and related styles; organ remains in gospel, reggae, funk, baroque and jazz/soul/blues.
- Regional instruments stay in their cultures: Chinese guzheng/pipa/erhu/dizi; Japanese koto/shakuhachi; Middle Eastern oud/ney; Indian sitar; West African kora; Andean quena/charango; tango bandoneon; Celtic bagpipe. East Asian fusion may combine Chinese and Japanese voices.
- Only registry presets are used. Missing gayageum, morin khuur, mbira and gamelan instruments use acoustic approximations (harp, bowed strings, marimba/vibraphone). No separate pipe organ or brush preset exists; the current organ and noise-heavy snare parameters approximate these roles.
- Drum tracks and every stroke/velocity stay in place. Regional kits select tabla, congas/bongos, djembe, taiko, cajon, gong, woodblock and shakers; electronic kits retain kick/snare/hat with style-specific parameters.
- Notes, chords, durations, velocities, expression, structure and master settings are preserved. Both written pitches and complete arranged auto patterns are range-checked. Only necessary whole-track octave shifts are permitted, including chord/tie pitches and every auto-pattern override. Named instruments and playable regional voices take precedence, then unshifted alternatives.
- Source-tagged CC0/public-domain imports are protected. This library contains no such tagged imports; the baroque pieces are generated originals.
- Full pieces, including releases and reverb tails, are rendered at 44,100 Hz with real instrument data. Every post-master sample must be finite, sound must be non-silent, peak must be below -0.5 dBFS, and stereo RMS must be -20 to -13 dBFS. Only track gain is adjusted; the normal master is preserved. At most three workers run concurrently.
- Common track gain is tried first, then equalized stem peaks and a score-seeded search of constant stem gains. The full linear dry/reverb buses are reused during gain search; the unchanged master is applied and every sample checked. Tests compare this with normal renderScore output.
- Catalogue instrument facets and file byte sizes are regenerated. Search descriptions, names and translated content are unchanged; preview audio is synthesized on demand and has no stored index to regenerate.

Reproduce against an original library copy:

```sh
bun packages/music-library/scripts/reorchestrate.ts --source <original-library> --write --workers 3 --demos <outside-repo-dir>
```

## Instrument counts

Pieces counts each preset once per piece; tracks counts every track; lead is one primary melody track per piece. The approved targets refer to pieces, not tracks. Both versions contain 8,756 tracks; each lead column totals 1,100.
Counts use the checked-in 1,100-piece baseline, which differs from the earlier snapshot in NOTES.md; targets are approximate and selections follow style and playable range.

| Preset | Pieces before → after | Tracks before → after | Leads before → after |
| --- | ---: | ---: | ---: |
| epiano | 605 → 179 | 1190 → 552 | 206 → 40 |
| pluck | 873 → 86 | 1466 → 96 | 231 → 17 |
| pad | 332 → 136 | 360 → 163 | 1 → 1 |
| bass | 971 → 180 | 971 → 180 | 0 → 0 |
| kick | 897 → 160 | 897 → 160 | 0 → 0 |
| snare | 772 → 215 | 790 → 215 | 0 → 0 |
| hat | 739 → 158 | 750 → 159 | 0 → 0 |
| organ | 494 → 98 | 836 → 235 | 186 → 28 |
| bell | 427 → 109 | 466 → 110 | 198 → 35 |
| squareLead | 436 → 73 | 526 → 121 | 225 → 37 |
| stringPad | 357 → 149 | 504 → 213 | 53 → 18 |
| harpsichord | 0 → 22 | 0 → 32 | 0 → 8 |
| celesta | 0 → 14 | 0 → 14 | 0 → 12 |
| musicBox | 0 → 3 | 0 → 3 | 0 → 2 |
| vibraphone | 0 → 113 | 0 → 121 | 0 → 56 |
| marimba | 0 → 175 | 0 → 200 | 0 → 97 |
| glockenspiel | 0 → 38 | 0 → 38 | 0 → 8 |
| nylonGuitar | 0 → 300 | 0 → 409 | 0 → 60 |
| steelGuitar | 0 → 180 | 0 → 248 | 0 → 34 |
| cleanGuitar | 0 → 111 | 0 → 144 | 0 → 29 |
| fingerBass | 0 → 244 | 0 → 244 | 0 → 0 |
| slapBass | 0 → 76 | 0 → 76 | 0 → 0 |
| harp | 0 → 137 | 0 → 165 | 0 → 30 |
| banjo | 0 → 15 | 0 → 31 | 0 → 3 |
| mandolin | 0 → 59 | 0 → 71 | 0 → 20 |
| ukulele | 0 → 11 | 0 → 23 | 0 → 3 |
| oud | 0 → 28 | 0 → 47 | 0 → 13 |
| kora | 0 → 20 | 0 → 47 | 0 → 7 |
| charango | 0 → 10 | 0 → 37 | 0 → 2 |
| sitar | 0 → 29 | 0 → 33 | 0 → 6 |
| koto | 0 → 33 | 0 → 50 | 0 → 4 |
| guzheng | 0 → 23 | 0 → 28 | 0 → 2 |
| pipa | 0 → 24 | 0 → 26 | 0 → 5 |
| violin | 0 → 38 | 0 → 48 | 0 → 20 |
| cello | 0 → 157 | 0 → 186 | 0 → 6 |
| erhu | 0 → 5 | 0 → 5 | 0 → 3 |
| fiddle | 0 → 46 | 0 → 62 | 0 → 21 |
| flute | 0 → 103 | 0 → 106 | 0 → 75 |
| dizi | 0 → 9 | 0 → 9 | 0 → 6 |
| shakuhachi | 0 → 14 | 0 → 14 | 0 → 7 |
| quena | 0 → 7 | 0 → 7 | 0 → 2 |
| ney | 0 → 12 | 0 → 12 | 0 → 3 |
| clarinet | 0 → 68 | 0 → 69 | 0 → 31 |
| saxophone | 0 → 34 | 0 → 39 | 0 → 8 |
| harmonica | 0 → 9 | 0 → 9 | 0 → 6 |
| trumpet | 0 → 51 | 0 → 63 | 0 → 32 |
| brassSection | 0 → 5 | 0 → 5 | 0 → 3 |
| tuba | 0 → 23 | 0 → 23 | 0 → 0 |
| accordion | 0 → 162 | 0 → 297 | 0 → 51 |
| bandoneon | 0 → 10 | 0 → 11 | 0 → 3 |
| bagpipe | 0 → 4 | 0 → 4 | 0 → 0 |
| sawLead | 0 → 11 | 0 → 11 | 0 → 4 |
| supersaw | 0 → 10 | 0 → 10 | 0 → 3 |
| sub808 | 0 → 20 | 0 → 20 | 0 → 0 |
| choir | 0 → 150 | 0 → 164 | 0 → 20 |
| clap | 0 → 23 | 0 → 23 | 0 → 0 |
| shaker | 0 → 353 | 0 → 353 | 0 → 0 |
| tambourine | 0 → 90 | 0 → 90 | 0 → 0 |
| toms | 0 → 81 | 0 → 81 | 0 → 0 |
| kickDrum | 0 → 240 | 0 → 240 | 0 → 0 |
| snareDrum | 0 → 260 | 0 → 260 | 0 → 0 |
| ride | 0 → 10 | 0 → 10 | 0 → 0 |
| hiHat | 0 → 178 | 0 → 178 | 0 → 0 |
| woodblock | 0 → 41 | 0 → 49 | 0 → 0 |
| triangle | 0 → 10 | 0 → 20 | 0 → 0 |
| congas | 0 → 145 | 0 → 145 | 0 → 0 |
| bongos | 0 → 75 | 0 → 85 | 0 → 0 |
| djembe | 0 → 47 | 0 → 47 | 0 → 0 |
| cajon | 0 → 122 | 0 → 122 | 0 → 0 |
| tabla | 0 → 30 | 0 → 60 | 0 → 0 |
| taiko | 0 → 72 | 0 → 72 | 0 → 0 |
| timpani | 0 → 40 | 0 → 40 | 0 → 0 |
| gong | 0 → 28 | 0 → 28 | 0 → 0 |
| steelpan | 0 → 10 | 0 → 12 | 0 → 2 |
| piano | 0 → 470 | 0 → 733 | 0 → 197 |
| viola | 0 → 17 | 0 → 18 | 0 → 4 |
| doubleBass | 0 → 420 | 0 → 422 | 0 → 0 |
| stringSection | 0 → 186 | 0 → 203 | 0 → 16 |

## Rendering

1100 pieces; 1085 changed; 1085 full renders passed; 0 failures.
124 pieces have necessary octave shifts (157 tracks); 934 pieces have mix-gain adjustments.
Peak range -7.721 to -0.653 dBFS; RMS -19.984 to -13.048 dBFS.

Failures: none.

Resolved level failures (constant track gains only; both also checked with normal renderScore):

| Piece | RMS after basic balancing | Final peak | Final RMS |
| --- | ---: | ---: | ---: |
| solo-keys-18 | -22.977 | -0.661 | -18.566 |
| solo-keys-19 | -21.327 | -0.666 | -19.929 |

## Listening previews

Twelve 20-second, 44,100 Hz stereo MP3 excerpts (192 kb/s) and `index.txt` are in
`../music-library/reorch-demos/`. Seven contain
regional instrument events within their first 20 seconds. Styles: Chinese Jiangnan,
Chinese festive, Japanese traditional, Arabic, Indian classical, West African kora,
tango, Andean, lo-fi, warm acoustic, synthwave and solo keys. The last excerpt is
`solo-keys-18`, one of the resolved piano mixes. All twelve real MP3 files were checked
for codec, sample rate, stereo channels and 20-second duration.

## Per-piece octave and mix changes

Octaves are semitones applied to the whole named track. Gain lists each adjusted track; “all” means the same delta on every track. A dash means no adjustment. A common gain is tried first; if a transient-heavy stem prevents both limits, track peaks are balanced. Instruments are determined by the style rules above and stored in each score.

| Piece | Octave shifts (track: semitones) | Track gain delta (dB) |
| --- | --- | ---: |
| ambient-20 | — | all: 5.822 |
| ambient-10 | — | all: 5.179 |
| ambient-13 | — | — |
| ambient-14 | — | — |
| ambient-05 | — | — |
| ambient-19 | — | all: 5.027 |
| ambient-18 | — | all: 8.113 |
| ambient-02 | — | — |
| ambient-01 | — | all: 3.997 |
| ambient-07 | — | all: 4.843 |
| ambient-16 | — | all: 4.303 |
| ambient-03 | — | all: 4.572 |
| ambient-04 | — | all: 6.814 |
| ambient-12 | — | all: 4.712 |
| ambient-17 | — | — |
| baroque-10 | — | all: 12.965 |
| baroque-03 | — | all: 12.237 |
| baroque-01 | — | lead: 14.945; counter: 12.601; bass: 18.4; continuo: 18.997 |
| baroque-14 | — | all: 18.196 |
| baroque-15 | — | all: 14.408 |
| baroque-17 | — | all: 18.478 |
| baroque-13 | — | all: 14.696 |
| baroque-11 | — | all: 17.594 |
| baroque-19 | — | all: 15.287 |
| baroque-02 | — | all: 12.008 |
| baroque-07 | — | all: 9.843 |
| baroque-16 | — | all: 14.601 |
| baroque-05 | — | all: 14.434 |
| baroque-04 | — | all: 14.286 |
| baroque-12 | — | all: 14.715 |
| baroque-18 | — | all: 9.648 |
| baroque-06 | — | all: 19.204 |
| baroque-20 | — | all: 18.069 |
| baroque-08 | — | all: 14.327 |
| baroque-09 | — | all: 5.546 |
| bossa-nova-03 | — | all: 7.398 |
| bossa-nova-16 | — | all: 10.742 |
| bossa-nova-13 | — | all: 12.102 |
| bossa-nova-10 | — | all: 8.506 |
| bossa-nova-11 | — | all: 7.966 |
| bossa-nova-17 | — | all: 10.561 |
| bossa-nova-04 | — | all: 11.112 |
| bossa-nova-01 | — | all: 11.952 |
| bossa-nova-14 | — | all: 9.116 |
| bossa-nova-08 | — | all: 10.437 |
| bossa-nova-15 | — | all: 11.21 |
| bossa-nova-20 | — | all: 10.293 |
| bossa-nova-09 | — | all: 11.655 |
| bossa-nova-07 | — | all: 7.183 |
| bossa-nova-05 | — | all: 12.094 |
| bossa-nova-02 | — | all: 9.311 |
| bossa-nova-19 | — | all: 11.067 |
| bossa-nova-18 | — | all: 9.087 |
| bossa-nova-06 | — | all: 7.666 |
| bossa-nova-12 | — | all: 9.048 |
| chillout-08 | — | all: 4.237 |
| chillout-10 | — | all: 3.891 |
| chillout-06 | — | all: 3.79 |
| chillout-03 | — | all: 3.742 |
| chillout-15 | — | all: 3.896 |
| chillout-09 | — | all: 4.167 |
| chillout-01 | — | — |
| chillout-20 | — | all: 3.681 |
| chillout-14 | — | all: 4.851 |
| chillout-02 | — | all: 4.512 |
| chillout-18 | — | all: 5.871 |
| chillout-07 | — | — |
| chillout-04 | — | — |
| chillout-12 | — | all: 4.686 |
| chillout-13 | — | all: 4.238 |
| chillout-05 | — | — |
| chillout-11 | arp: -12 | — |
| chillout-16 | — | — |
| chillout-17 | — | — |
| chillout-19 | — | all: 4.669 |
| cinematic-10 | — | all: 13.434 |
| cinematic-11 | — | all: 3.937 |
| cinematic-06 | — | all: 6.04 |
| cinematic-05 | — | all: 10.056 |
| cinematic-20 | answer: +12 | all: 11.572 |
| cinematic-13 | — | all: 11.471 |
| cinematic-17 | — | all: 8.331 |
| cinematic-01 | — | all: 7.388 |
| cinematic-09 | — | all: 8.891 |
| cinematic-04 | — | — |
| cinematic-07 | — | — |
| cinematic-18 | — | all: 10.546 |
| cinematic-08 | — | all: 8.221 |
| cinematic-02 | — | all: 9.49 |
| cinematic-03 | — | all: 7.378 |
| cinematic-16 | — | — |
| cinematic-14 | — | all: 8.631 |
| cinematic-15 | — | all: 8.778 |
| cinematic-12 | — | all: 8.645 |
| cinematic-19 | — | all: 5.706 |
| east-asian-04 | — | all: 15.555 |
| east-asian-18 | threads: +12 | all: 12.204 |
| east-asian-12 | weave: +12 | all: 11.531 |
| east-asian-11 | — | all: 12.385 |
| east-asian-08 | — | all: 9.065 |
| east-asian-14 | — | all: 12.782 |
| east-asian-10 | — | all: 11.762 |
| east-asian-15 | — | all: 6.835 |
| east-asian-16 | — | all: 14.647 |
| east-asian-19 | — | all: 16.839 |
| east-asian-20 | — | all: 13.022 |
| east-asian-01 | — | all: 15.494 |
| east-asian-07 | — | all: 16.072 |
| east-asian-17 | — | all: 16.109 |
| east-asian-06 | — | all: 13.745 |
| east-asian-05 | — | all: 14.456 |
| east-asian-09 | — | all: 14.292 |
| east-asian-13 | — | all: 11.435 |
| east-asian-02 | — | all: 14.644 |
| east-asian-03 | — | all: 12.592 |
| jazz-lounge-08 | — | all: 6.689 |
| jazz-lounge-02 | — | all: 8.978 |
| jazz-lounge-14 | — | all: 16.235 |
| jazz-lounge-17 | — | all: 16.165 |
| jazz-lounge-18 | — | all: 8.103 |
| jazz-lounge-15 | — | all: 8.121 |
| jazz-lounge-05 | — | all: 11.372 |
| jazz-lounge-09 | — | all: 17.099 |
| jazz-lounge-13 | — | all: 10.896 |
| jazz-lounge-16 | — | all: 14.57 |
| jazz-lounge-03 | — | all: 12.162 |
| jazz-lounge-04 | — | all: 11.332 |
| jazz-lounge-06 | — | all: 9.437 |
| jazz-lounge-01 | — | all: 8.753 |
| jazz-lounge-20 | — | all: 9.585 |
| jazz-lounge-12 | — | all: 12.681 |
| jazz-lounge-07 | — | lead: 8.52; p0: 18.155; p1: 18.816; p2: 19.642; bass: 15.22; answer: 20.399; kick: 16.912; snare: 14.984; hat: 17.892 |
| jazz-lounge-19 | — | all: 16.014 |
| jazz-lounge-11 | — | all: 8.757 |
| jazz-lounge-10 | — | all: 12.093 |
| light-electronic-01 | — | — |
| light-electronic-16 | — | — |
| light-electronic-09 | — | — |
| light-electronic-18 | — | all: 4.601 |
| light-electronic-19 | — | — |
| light-electronic-13 | — | all: 5.632 |
| light-electronic-06 | — | all: 4.198 |
| light-electronic-04 | — | — |
| light-electronic-17 | — | — |
| light-electronic-10 | — | all: 3.9 |
| light-electronic-12 | arp: -12 | all: 5.881 |
| light-electronic-02 | — | — |
| light-electronic-08 | — | — |
| light-electronic-11 | arp: -12 | — |
| light-electronic-14 | — | all: 5.499 |
| light-electronic-20 | — | — |
| light-electronic-15 | — | all: 6.201 |
| light-electronic-03 | — | — |
| light-electronic-07 | — | — |
| light-electronic-05 | — | all: 3.706 |
| lofi-09 | — | all: 10.781 |
| lofi-12 | — | all: 12.81 |
| lofi-19 | — | all: 11.225 |
| lofi-11 | — | all: 11.932 |
| lofi-14 | — | all: 12.105 |
| lofi-10 | — | all: 10.507 |
| lofi-06 | — | all: 8.6 |
| lofi-04 | — | all: 11.491 |
| lofi-20 | — | all: 9.86 |
| lofi-02 | — | all: 9.655 |
| lofi-05 | — | all: 11.293 |
| lofi-03 | — | all: 11.21 |
| lofi-01 | — | all: 9.412 |
| lofi-08 | — | all: 11.618 |
| lofi-15 | — | all: 13.482 |
| lofi-18 | — | all: 11.668 |
| lofi-16 | — | all: 10.047 |
| lofi-17 | — | all: 10.61 |
| lofi-13 | — | all: 9.946 |
| lofi-07 | — | all: 11.453 |
| meditation-03 | — | all: 7.334 |
| meditation-09 | — | — |
| meditation-16 | — | all: 5.587 |
| meditation-18 | — | all: 4.648 |
| meditation-13 | — | all: 3.99 |
| meditation-04 | — | — |
| meditation-05 | — | — |
| meditation-15 | — | — |
| meditation-02 | — | all: 4.481 |
| meditation-06 | — | all: 7.117 |
| meditation-17 | — | all: 6.234 |
| meditation-08 | — | all: 7.542 |
| meditation-10 | — | all: 5.672 |
| meditation-20 | — | — |
| meditation-14 | — | — |
| meditation-01 | — | all: 4.873 |
| meditation-11 | — | all: 6.643 |
| meditation-19 | — | all: 9.44 |
| meditation-12 | — | — |
| meditation-07 | — | all: 10.806 |
| music-box-05 | — | all: 9.043 |
| music-box-16 | — | all: 7.293 |
| music-box-20 | — | all: 8.58 |
| music-box-13 | — | all: 7.838 |
| music-box-14 | — | all: 8.518 |
| music-box-15 | — | all: 8.257 |
| music-box-17 | — | all: 7.997 |
| music-box-01 | — | all: 9.354 |
| music-box-02 | — | all: 8.557 |
| music-box-06 | — | all: 11.279 |
| music-box-04 | answer: +12 | all: 12.434 |
| music-box-11 | — | all: 7.843 |
| music-box-12 | — | all: 8.069 |
| music-box-18 | — | all: 12.111 |
| music-box-08 | — | all: 11.88 |
| music-box-03 | — | all: 8.666 |
| music-box-07 | — | all: 11.78 |
| music-box-09 | — | all: 12.369 |
| music-box-10 | — | all: 12.404 |
| music-box-19 | — | all: 8.232 |
| neo-soul-02 | — | all: 9.519 |
| neo-soul-08 | — | all: 7.209 |
| neo-soul-01 | — | all: 13.219 |
| neo-soul-15 | — | all: 7.127 |
| neo-soul-18 | — | all: 10.838 |
| neo-soul-06 | — | all: 11.371 |
| neo-soul-05 | — | all: 12.675 |
| neo-soul-19 | — | all: 6.2 |
| neo-soul-10 | — | all: 12.987 |
| neo-soul-17 | — | all: 11.002 |
| neo-soul-04 | — | all: 10.354 |
| neo-soul-14 | — | all: 5.709 |
| neo-soul-20 | — | all: 10.093 |
| neo-soul-07 | — | all: 13.708 |
| neo-soul-11 | — | all: 8.879 |
| neo-soul-13 | — | all: 9.723 |
| neo-soul-03 | — | all: 7.436 |
| neo-soul-09 | — | all: 10.096 |
| neo-soul-12 | — | all: 12.647 |
| neo-soul-16 | — | all: 11.362 |
| pastoral-13 | — | all: 11.175 |
| pastoral-12 | — | all: 13.607 |
| pastoral-11 | — | all: 10.57 |
| pastoral-15 | — | all: 11.404 |
| pastoral-02 | strings: +12 | all: 6.636 |
| pastoral-06 | — | all: 14.224 |
| pastoral-18 | — | all: 10.505 |
| pastoral-17 | — | all: 10.591 |
| pastoral-01 | — | all: 9.316 |
| pastoral-07 | — | all: 15.297 |
| pastoral-14 | — | all: 13.875 |
| pastoral-09 | — | all: 8.47 |
| pastoral-19 | — | all: 10.353 |
| pastoral-08 | — | all: 14.178 |
| pastoral-20 | — | all: 11.027 |
| pastoral-03 | — | all: 10.193 |
| pastoral-10 | — | all: 11.464 |
| pastoral-05 | — | all: 10.229 |
| pastoral-16 | — | lead: 8.461; answer: 12.614; drone: 13.309; strings: 17.252; arp: 13.207; bass: 15.945; step: 18.345 |
| pastoral-04 | — | all: 9.066 |
| solo-keys-18 | — | rh: 1.078; bass: 17.921; inner: 22.612; upper: -3.127; answer: 12.993 |
| solo-keys-06 | — | all: 14.605 |
| solo-keys-04 | — | all: 13.1 |
| solo-keys-12 | — | all: 14.413 |
| solo-keys-19 | — | rh: 8.243; bass: 17.98; inner: 26.324; upper: 25.143; answer: 28.147 |
| solo-keys-10 | — | all: 15.832 |
| solo-keys-13 | — | all: 10.455 |
| solo-keys-17 | — | all: 12.349 |
| solo-keys-05 | — | melody: 8.198; bass: 14.582; lower: 17.41; middle: 18.551; inner: 15.686 |
| solo-keys-02 | — | melody: 6.658; bass: 14.574; lower: 17.871; middle: 18.596; inner: 17.619 |
| solo-keys-16 | — | rh: 5.512; bass: 19.429; inner: 21.821; upper: 23.324 |
| solo-keys-01 | — | melody: 6.145; bass: 14.008; lower: 22.354; middle: 25.337; inner: 21.618 |
| solo-keys-07 | — | all: 11.864 |
| solo-keys-11 | — | all: 15.896 |
| solo-keys-14 | — | all: 10.497 |
| solo-keys-09 | — | all: 15.019 |
| solo-keys-15 | — | all: 11.124 |
| solo-keys-03 | — | melody: 2.31; bass: 17.412; lower: 23.22; middle: 21.73; inner: 21.473 |
| solo-keys-20 | — | all: 13.055 |
| solo-keys-08 | reply: +12 | all: 12.326 |
| corporate-08 | — | all: 13.923 |
| corporate-09 | — | all: 10.376 |
| corporate-06 | — | all: 14.629 |
| corporate-15 | — | all: 9.738 |
| corporate-20 | — | all: 12.437 |
| corporate-04 | — | all: 10.924 |
| corporate-19 | — | all: 11.587 |
| corporate-12 | — | all: 9.533 |
| corporate-05 | — | all: 9.717 |
| corporate-18 | — | all: 10.834 |
| corporate-03 | — | all: 7.563 |
| corporate-07 | — | all: 14.2 |
| corporate-10 | — | all: 9.841 |
| corporate-13 | — | all: 9.332 |
| corporate-01 | — | all: 10.619 |
| corporate-02 | — | all: 12.868 |
| corporate-11 | — | all: 13.67 |
| corporate-16 | — | all: 7.46 |
| corporate-14 | — | all: 8.515 |
| corporate-17 | — | all: 12.047 |
| warm-acoustic-01 | — | all: 10.712 |
| warm-acoustic-08 | — | all: 12.842 |
| warm-acoustic-11 | — | all: 11.784 |
| warm-acoustic-16 | — | all: 9.156 |
| warm-acoustic-02 | — | all: 12.556 |
| warm-acoustic-20 | — | all: 8.18 |
| warm-acoustic-06 | — | all: 11.9 |
| warm-acoustic-03 | — | all: 13.86 |
| warm-acoustic-18 | — | all: 11 |
| warm-acoustic-10 | — | all: 8.709 |
| warm-acoustic-07 | — | all: 12.935 |
| warm-acoustic-13 | — | all: 11.65 |
| warm-acoustic-19 | — | all: 12.107 |
| warm-acoustic-12 | — | all: 9.871 |
| warm-acoustic-15 | — | all: 5.571 |
| warm-acoustic-17 | — | all: 10.812 |
| warm-acoustic-14 | — | all: 10.224 |
| warm-acoustic-05 | — | all: 8.599 |
| warm-acoustic-09 | — | all: 11.084 |
| warm-acoustic-04 | — | all: 11.415 |
| chiptune-14 | — | — |
| chiptune-03 | bass: +12 | — |
| chiptune-02 | — | — |
| chiptune-09 | — | — |
| chiptune-17 | — | — |
| chiptune-13 | — | — |
| chiptune-20 | — | — |
| chiptune-08 | — | — |
| chiptune-05 | bass: +12 | — |
| chiptune-19 | — | — |
| chiptune-10 | — | — |
| funk-03 | — | all: 8.058 |
| funk-10 | — | all: 8.049 |
| funk-12 | — | all: 7.402 |
| funk-04 | — | all: 7.873 |
| funk-01 | — | all: 9.137 |
| funk-08 | — | all: 8.868 |
| funk-17 | — | all: 6.252 |
| funk-16 | — | all: 8.061 |
| funk-11 | — | all: 6.234 |
| funk-02 | — | all: 8.397 |
| funk-15 | — | all: 5.209 |
| funk-09 | — | all: 10.355 |
| funk-20 | — | all: 8.444 |
| funk-13 | — | all: 6.688 |
| funk-19 | — | all: 6.3 |
| funk-14 | — | all: 7.49 |
| funk-18 | — | all: 9.587 |
| funk-06 | — | all: 9.18 |
| funk-07 | — | all: 11.49 |
| funk-05 | — | all: 9.692 |
| gospel-organ-05 | — | all: 11.391 |
| gospel-organ-17 | — | all: 8.996 |
| gospel-organ-01 | — | all: 17.962 |
| gospel-organ-03 | — | all: 6.637 |
| gospel-organ-12 | — | all: 7.004 |
| gospel-organ-20 | — | all: 7.419 |
| gospel-organ-09 | — | all: 12.026 |
| gospel-organ-11 | — | all: 13.447 |
| gospel-organ-07 | — | all: 15.117 |
| gospel-organ-15 | — | all: 10.333 |
| gospel-organ-04 | — | all: 11.143 |
| gospel-organ-08 | — | all: 16.153 |
| gospel-organ-18 | — | all: 6.24 |
| gospel-organ-13 | — | all: 8.818 |
| gospel-organ-02 | — | all: 8.238 |
| gospel-organ-10 | — | all: 9.701 |
| gospel-organ-14 | — | all: 9.798 |
| gospel-organ-19 | — | all: 9.41 |
| gospel-organ-06 | — | all: 13.732 |
| gospel-organ-16 | — | all: 12.676 |
| holiday-20 | — | all: 7.352 |
| holiday-04 | — | all: 6.144 |
| holiday-15 | — | all: 7.541 |
| holiday-08 | — | all: 8.874 |
| holiday-16 | — | all: 12.333 |
| holiday-12 | — | all: 8.078 |
| holiday-19 | — | all: 5.565 |
| holiday-01 | — | all: 12.175 |
| holiday-10 | lace: +12 | all: 11.971 |
| holiday-18 | — | all: 11.35 |
| holiday-13 | — | all: 10.056 |
| holiday-09 | — | all: 13.768 |
| holiday-03 | — | all: 11.214 |
| holiday-07 | — | all: 13.533 |
| holiday-06 | — | all: 11.349 |
| holiday-14 | — | all: 12.867 |
| holiday-02 | — | all: 7.551 |
| holiday-05 | — | all: 10.652 |
| holiday-11 | — | all: 8.47 |
| holiday-17 | — | all: 6.971 |
| house-18 | — | all: 3.967 |
| house-01 | — | — |
| house-09 | — | — |
| house-12 | — | — |
| house-03 | — | — |
| house-08 | — | — |
| house-02 | — | — |
| house-19 | — | — |
| house-17 | — | — |
| house-07 | — | — |
| house-13 | — | — |
| house-04 | — | — |
| house-10 | — | — |
| house-06 | — | — |
| house-20 | — | all: 4.515 |
| house-16 | — | — |
| house-15 | — | — |
| house-11 | — | — |
| house-05 | — | — |
| house-14 | — | — |
| reggae-11 | — | all: 12.069 |
| reggae-20 | — | all: 11.805 |
| reggae-08 | — | all: 10.078 |
| reggae-01 | — | all: 6.385 |
| reggae-05 | — | all: 6.134 |
| reggae-13 | spark: -12 | all: 9.434 |
| reggae-16 | — | all: 11.692 |
| reggae-04 | answer: -12 | all: 7.397 |
| reggae-06 | — | all: 7.266 |
| reggae-03 | — | all: 7.368 |
| reggae-14 | — | all: 10.987 |
| reggae-10 | — | all: 7.844 |
| reggae-07 | — | all: 6.571 |
| reggae-09 | — | all: 9.281 |
| reggae-02 | — | all: 9.237 |
| reggae-18 | — | all: 10.544 |
| reggae-15 | — | all: 7.672 |
| reggae-12 | — | all: 8.682 |
| reggae-17 | — | all: 12.074 |
| reggae-19 | — | all: 14.657 |
| suspense-19 | bass: +12 | all: 9.121 |
| suspense-18 | bass: +12 | all: 13.753 |
| suspense-04 | — | all: 14.304 |
| suspense-12 | — | all: 11.41 |
| suspense-15 | — | all: 9.644 |
| suspense-02 | — | all: 9.977 |
| suspense-03 | — | all: 13.403 |
| suspense-06 | — | all: 8.479 |
| suspense-09 | — | all: 11.367 |
| suspense-01 | — | all: 13.66 |
| suspense-05 | — | all: 10.83 |
| suspense-17 | bass: +12 | all: 11.203 |
| suspense-14 | — | all: 11.629 |
| suspense-08 | — | all: 6.207 |
| suspense-07 | — | all: 12.415 |
| suspense-16 | — | all: 12.187 |
| suspense-10 | — | all: 13.376 |
| suspense-20 | bass: +12 | all: 9.734 |
| suspense-11 | — | all: 8.471 |
| suspense-13 | — | all: 8.05 |
| synthwave-02 | — | — |
| synthwave-05 | — | — |
| synthwave-01 | — | — |
| synthwave-11 | — | — |
| synthwave-19 | — | — |
| synthwave-15 | arp: -12 | — |
| synthwave-07 | — | — |
| synthwave-06 | — | — |
| synthwave-20 | — | — |
| synthwave-17 | — | — |
| synthwave-08 | — | — |
| synthwave-04 | — | — |
| synthwave-12 | — | — |
| synthwave-10 | — | — |
| synthwave-14 | arp: -12 | — |
| synthwave-09 | — | — |
| synthwave-16 | — | — |
| synthwave-03 | — | — |
| synthwave-13 | arp: -12 | — |
| synthwave-18 | — | — |
| game-battle-08 | — | — |
| game-battle-05 | — | — |
| game-battle-02 | — | — |
| game-battle-07 | — | — |
| game-battle-06 | — | — |
| game-battle-01 | — | — |
| game-battle-10 | — | — |
| game-battle-04 | — | — |
| game-battle-09 | — | — |
| game-battle-03 | — | — |
| game-puzzle-09 | — | — |
| game-puzzle-07 | — | — |
| game-puzzle-03 | — | all: 5.495 |
| game-puzzle-06 | — | all: 4.436 |
| game-puzzle-04 | — | all: 4.418 |
| game-puzzle-01 | — | — |
| game-puzzle-05 | — | all: 4.012 |
| game-puzzle-02 | — | — |
| game-puzzle-08 | — | — |
| game-puzzle-10 | — | — |
| game-cozy-06 | — | all: 9.064 |
| game-cozy-02 | — | all: 7.074 |
| game-cozy-08 | — | all: 8.788 |
| game-cozy-01 | — | all: 11.332 |
| game-cozy-07 | — | all: 13.235 |
| game-cozy-04 | — | all: 7.789 |
| game-cozy-10 | — | all: 14.113 |
| game-cozy-09 | — | all: 13.546 |
| game-cozy-05 | — | all: 7.691 |
| game-cozy-03 | — | all: 9.585 |
| game-adventure-06 | — | — |
| game-adventure-02 | — | — |
| game-adventure-08 | — | — |
| game-adventure-04 | — | all: 5.535 |
| game-adventure-07 | — | all: 6.148 |
| game-adventure-01 | — | — |
| game-adventure-09 | — | all: 5.466 |
| game-adventure-03 | — | all: 3.9 |
| game-adventure-10 | — | all: 5.153 |
| game-jingles-03 | — | all: 7.31 |
| game-jingles-09 | — | all: 8.822 |
| game-jingles-04 | — | — |
| game-jingles-07 | — | all: 7.81 |
| game-jingles-05 | — | all: 4.72 |
| game-jingles-10 | — | — |
| game-jingles-01 | — | — |
| game-jingles-08 | — | — |
| game-jingles-06 | — | all: 6.326 |
| game-jingles-02 | — | all: 7.111 |
| game-menu-04 | — | all: 5.639 |
| game-menu-02 | — | all: 4.117 |
| game-menu-09 | — | — |
| game-menu-01 | — | all: 3.643 |
| game-menu-06 | — | all: 5.045 |
| game-menu-10 | — | — |
| game-menu-05 | — | — |
| game-menu-03 | — | — |
| game-menu-08 | — | — |
| game-menu-07 | — | — |
| cantopop-03 | — | all: 16.289 |
| cantopop-08 | — | all: 11.695 |
| cantopop-06 | — | all: 7.421 |
| cantopop-10 | — | all: 4.698 |
| cantopop-02 | — | all: 12.196 |
| cantopop-07 | — | all: 13.083 |
| cantopop-05 | — | all: 12.657 |
| cantopop-09 | — | all: 13.39 |
| cantopop-04 | — | all: 4.39 |
| cantopop-01 | — | all: 11.567 |
| chinese-festive-02 | — | all: 13.675 |
| chinese-festive-05 | — | all: 10.121 |
| chinese-festive-08 | — | all: 14.268 |
| chinese-festive-06 | — | all: 16.569 |
| chinese-festive-01 | — | all: 12.74 |
| chinese-festive-04 | — | all: 9.747 |
| chinese-festive-09 | — | all: 14.156 |
| chinese-festive-10 | — | all: 15.467 |
| chinese-festive-03 | — | all: 11.044 |
| chinese-festive-07 | — | all: 13.864 |
| chinese-jiangnan-09 | — | all: 10.96 |
| chinese-jiangnan-10 | — | all: 11.253 |
| chinese-jiangnan-03 | reed: +12 | all: 12.184 |
| chinese-jiangnan-01 | — | all: 9.718 |
| chinese-jiangnan-04 | lead: +12 | all: 7.095 |
| chinese-jiangnan-07 | dizi: +12 | all: 10.842 |
| chinese-jiangnan-06 | — | all: 8.907 |
| chinese-jiangnan-05 | silk: +12 | all: 13.418 |
| chinese-jiangnan-02 | lead: -12 | all: 11.081 |
| chinese-jiangnan-08 | dizi: +12 | all: 10.525 |
| j-pop-anime-04 | — | all: 11.176 |
| j-pop-anime-07 | — | all: 7.121 |
| j-pop-anime-10 | — | all: 7.251 |
| j-pop-anime-01 | — | all: 9.315 |
| j-pop-anime-03 | — | all: 11.54 |
| j-pop-anime-02 | — | all: 8.917 |
| j-pop-anime-08 | lead: -12 | all: 5.451 |
| j-pop-anime-05 | — | all: 7.188 |
| j-pop-anime-06 | — | all: 5.706 |
| j-pop-anime-09 | — | all: 10.472 |
| japanese-city-pop-02 | — | all: 9.012 |
| japanese-city-pop-05 | — | all: 9.92 |
| japanese-city-pop-03 | — | all: 7.999 |
| japanese-city-pop-01 | — | all: 7.818 |
| japanese-city-pop-07 | — | all: 8.301 |
| japanese-city-pop-04 | — | all: 9.583 |
| japanese-city-pop-09 | — | all: 9.143 |
| japanese-city-pop-08 | — | all: 8.879 |
| japanese-city-pop-06 | — | all: 11.988 |
| japanese-city-pop-10 | — | all: 10.477 |
| japanese-traditional-06 | — | all: 11.136 |
| japanese-traditional-04 | — | all: 11.573 |
| japanese-traditional-10 | — | all: 11.748 |
| japanese-traditional-05 | — | all: 13.002 |
| japanese-traditional-07 | — | all: 10.164 |
| japanese-traditional-01 | — | all: 12.696 |
| japanese-traditional-09 | — | all: 10.456 |
| japanese-traditional-03 | — | all: 14.189 |
| japanese-traditional-02 | — | all: 5.572 |
| japanese-traditional-08 | — | all: 11.011 |
| k-pop-01 | — | — |
| k-pop-06 | — | — |
| k-pop-10 | — | all: 3.744 |
| k-pop-02 | — | all: 5.197 |
| k-pop-07 | — | all: 4.41 |
| k-pop-03 | pluck: -12 | — |
| k-pop-08 | — | — |
| k-pop-09 | — | — |
| k-pop-05 | pluck: -12 | — |
| k-pop-04 | pluck: -12 | — |
| korean-traditional-05 | — | — |
| korean-traditional-10 | — | all: 14.259 |
| korean-traditional-01 | — | all: 7.739 |
| korean-traditional-09 | — | all: 12.607 |
| korean-traditional-02 | — | all: 6.92 |
| korean-traditional-07 | — | all: 9.45 |
| korean-traditional-03 | — | all: 9.392 |
| korean-traditional-08 | — | all: 12.791 |
| korean-traditional-06 | — | all: 9.389 |
| korean-traditional-04 | — | all: 7.733 |
| c-pop-06 | — | all: 12.888 |
| c-pop-08 | — | all: 14.117 |
| c-pop-07 | — | all: 15.983 |
| c-pop-09 | — | all: 12.425 |
| c-pop-02 | — | all: 10.134 |
| c-pop-05 | fill: -12 | all: 13.656 |
| c-pop-03 | — | all: 9.541 |
| c-pop-04 | — | all: 10.234 |
| c-pop-01 | — | all: 13.266 |
| c-pop-10 | — | all: 12.278 |
| okinawan-04 | — | all: 10.34 |
| okinawan-02 | — | all: 10.607 |
| okinawan-08 | — | all: 10.784 |
| okinawan-06 | bed: +12 | all: 11.005 |
| okinawan-05 | — | all: 10.79 |
| okinawan-01 | — | all: 11.303 |
| okinawan-07 | — | all: 10.255 |
| okinawan-09 | arp: +12 | all: 7.541 |
| okinawan-03 | — | all: 9.941 |
| okinawan-10 | — | all: 7.446 |
| mongolian-steppe-05 | — | all: 14.464 |
| mongolian-steppe-04 | — | all: 6.999 |
| mongolian-steppe-08 | — | all: 14.504 |
| mongolian-steppe-06 | — | all: 12.126 |
| mongolian-steppe-01 | — | all: 10.056 |
| mongolian-steppe-03 | — | all: 13.406 |
| mongolian-steppe-09 | — | all: 12.084 |
| mongolian-steppe-10 | drone: +12 | — |
| mongolian-steppe-02 | — | all: 8.988 |
| mongolian-steppe-07 | drone: +12 | all: 14.337 |
| bhangra-04 | riff: -12 | all: 12.038 |
| bhangra-08 | call: -12 | all: 6.974 |
| bhangra-02 | riff: -12 | all: 12.374 |
| bhangra-05 | riff: -12 | all: 9.999 |
| bhangra-09 | tumbi: -12 | all: 6.442 |
| bhangra-03 | riff: -12 | all: 10.52 |
| bhangra-01 | — | all: 7.808 |
| bhangra-07 | tumbi: -12 | all: 7.159 |
| bhangra-06 | tumbi: -12 | all: 10.695 |
| bhangra-10 | tumbi: -12 | all: 8.246 |
| bollywood-09 | — | all: 5.995 |
| bollywood-10 | — | all: 8.007 |
| bollywood-01 | — | all: 8.977 |
| bollywood-08 | — | all: 12.322 |
| bollywood-02 | — | all: 13.02 |
| bollywood-07 | — | all: 12.699 |
| bollywood-03 | — | all: 8.457 |
| bollywood-04 | — | all: 13.184 |
| bollywood-06 | — | all: 11.295 |
| bollywood-05 | pluck: +12 | all: 12.953 |
| indian-classical-07 | — | all: 9.032 |
| indian-classical-01 | — | all: 8.346 |
| indian-classical-03 | — | all: 7.938 |
| indian-classical-06 | lead: -12 | — |
| indian-classical-02 | — | — |
| indian-classical-09 | — | all: 7.044 |
| indian-classical-04 | — | all: 13.163 |
| indian-classical-08 | — | all: 12.223 |
| indian-classical-05 | — | all: 14.614 |
| indian-classical-10 | — | all: 9.982 |
| gamelan-09 | — | all: 10.997 |
| gamelan-08 | — | all: 10.329 |
| gamelan-02 | — | all: 14.225 |
| gamelan-06 | — | all: 11.146 |
| gamelan-04 | — | all: 8.941 |
| gamelan-05 | — | all: 14.228 |
| gamelan-03 | — | all: 13.744 |
| gamelan-07 | — | all: 10.815 |
| gamelan-10 | — | all: 7.181 |
| gamelan-01 | — | all: 12.682 |
| thai-southeast-asian-07 | — | all: 9.606 |
| thai-southeast-asian-09 | — | all: 8.154 |
| thai-southeast-asian-02 | — | all: 7.704 |
| thai-southeast-asian-06 | — | all: 6.854 |
| thai-southeast-asian-01 | — | all: 11.027 |
| thai-southeast-asian-05 | — | all: 11.041 |
| thai-southeast-asian-10 | — | all: 9.722 |
| thai-southeast-asian-03 | — | all: 10.088 |
| thai-southeast-asian-08 | — | all: 6.255 |
| thai-southeast-asian-04 | — | all: 8.412 |
| vietnamese-07 | — | all: 9.06 |
| vietnamese-10 | — | all: 6.372 |
| vietnamese-05 | — | all: 10.44 |
| vietnamese-08 | — | all: 11.576 |
| vietnamese-04 | — | all: 9.529 |
| vietnamese-03 | — | all: 9.472 |
| vietnamese-01 | — | all: 6.472 |
| vietnamese-06 | — | all: 7.138 |
| vietnamese-09 | — | all: 8.519 |
| vietnamese-02 | — | all: 8.203 |
| arabic-07 | qanun: -12 | all: 8.773 |
| arabic-03 | — | all: 10.189 |
| arabic-10 | qanun: -12 | all: 14.313 |
| arabic-08 | oud: -12; qanun: -12 | all: 8.182 |
| arabic-01 | lead: -12; q: -12 | all: 8.837 |
| arabic-09 | qanun: -12 | all: 8.58 |
| arabic-04 | lead: -12 | all: 8.052 |
| arabic-06 | oud: -12; qanun: -12 | all: 8.439 |
| arabic-05 | reed: +12; oud: -12; q: -12 | all: 9.129 |
| arabic-02 | q: -12 | all: 9.208 |
| persian-03 | — | all: 5.895 |
| persian-01 | santur: -12 | all: 12.401 |
| persian-06 | lead: -12 | all: 9.655 |
| persian-05 | — | all: 10.231 |
| persian-04 | — | all: 15.409 |
| persian-10 | — | all: 14.869 |
| persian-09 | reply: -12 | all: 10.257 |
| persian-08 | — | all: 13.931 |
| persian-07 | — | all: 7.176 |
| persian-02 | — | all: 9.541 |
| turkish-07 | saz: -12 | all: 11.756 |
| turkish-02 | — | all: 10.468 |
| turkish-05 | — | all: 9.666 |
| turkish-04 | — | all: 11.008 |
| turkish-09 | saz: -12 | all: 10.139 |
| turkish-08 | — | all: 10.679 |
| turkish-10 | — | all: 12.087 |
| turkish-06 | saz: -12 | all: 10.484 |
| turkish-03 | saz: -24 | all: 7.235 |
| turkish-01 | saz: -12 | all: 7.541 |
| balkan-08 | — | all: 17.045 |
| balkan-10 | — | all: 13.341 |
| balkan-07 | — | all: 7.464 |
| balkan-09 | — | all: 10.182 |
| balkan-02 | — | all: 18.36 |
| balkan-04 | — | all: 15.3 |
| balkan-03 | — | all: 10.887 |
| balkan-05 | — | all: 12.888 |
| balkan-01 | — | all: 12.685 |
| balkan-06 | — | all: 10.494 |
| celtic-09 | — | all: 9.377 |
| celtic-02 | strings: +12 | all: 10.215 |
| celtic-08 | — | all: 9.984 |
| celtic-10 | drone: +24 | all: 10.171 |
| celtic-05 | lead: +12; strings: +12 | all: 8.677 |
| celtic-06 | drone: +24 | all: 7.771 |
| celtic-04 | fiddle: +12; strings: +12 | all: 8.947 |
| celtic-01 | strings: +12 | all: 12.271 |
| celtic-07 | — | all: 8.62 |
| celtic-03 | strings: +12 | all: 8.608 |
| flamenco-01 | — | all: 13.747 |
| flamenco-03 | — | all: 13.918 |
| flamenco-07 | — | all: 12.974 |
| flamenco-08 | — | all: 14.164 |
| flamenco-06 | — | all: 17.42 |
| flamenco-05 | — | all: 12.439 |
| flamenco-02 | — | all: 10.649 |
| flamenco-09 | — | all: 13.642 |
| flamenco-04 | — | all: 13.964 |
| flamenco-10 | — | all: 9.195 |
| french-musette-08 | — | all: 13.49 |
| french-musette-01 | — | all: 6.948 |
| french-musette-05 | — | all: 12.265 |
| french-musette-02 | — | all: 10.74 |
| french-musette-04 | — | all: 7.912 |
| french-musette-07 | — | all: 12.099 |
| french-musette-10 | — | all: 12.862 |
| french-musette-06 | — | all: 10.445 |
| french-musette-09 | — | all: 9.908 |
| french-musette-03 | — | all: 7.811 |
| german-oompah-08 | — | all: 10.458 |
| german-oompah-02 | — | all: 7.718 |
| german-oompah-10 | — | all: 11.253 |
| german-oompah-01 | — | all: 10.006 |
| german-oompah-06 | — | all: 10.969 |
| german-oompah-03 | — | all: 10.956 |
| german-oompah-09 | — | all: 15.111 |
| german-oompah-05 | — | all: 10.588 |
| german-oompah-04 | — | all: 8.753 |
| german-oompah-07 | — | all: 13.464 |
| greek-06 | — | lead: 10.951; answer: 22.907; bass: 19.964; chord: 16.903; arp: 18.656; kick: 17.829; snare: 22.969; hat: 23.399 |
| greek-01 | — | all: 12.626 |
| greek-08 | — | all: 12.024 |
| greek-03 | — | all: 13.626 |
| greek-07 | — | all: 11.915 |
| greek-05 | — | all: 10.183 |
| greek-02 | — | all: 11.245 |
| greek-09 | — | all: 11.541 |
| greek-04 | — | all: 12.63 |
| greek-10 | — | all: 9.965 |
| irish-folk-03 | — | all: 10.559 |
| irish-folk-10 | — | all: 7.788 |
| irish-folk-08 | — | all: 7.635 |
| irish-folk-09 | — | all: 10.556 |
| irish-folk-07 | — | all: 9.525 |
| irish-folk-01 | — | all: 12.073 |
| irish-folk-05 | — | all: 12.265 |
| irish-folk-02 | — | all: 7.156 |
| irish-folk-04 | — | all: 7.536 |
| irish-folk-06 | — | all: 8.724 |
| italian-tarantella-02 | — | all: 13.484 |
| italian-tarantella-07 | weave: +12 | all: 10.888 |
| italian-tarantella-10 | weave: +12 | all: 13.729 |
| italian-tarantella-04 | strings: +12 | all: 10.501 |
| italian-tarantella-09 | weave: +12 | all: 9.562 |
| italian-tarantella-05 | strings: +12 | all: 9.418 |
| italian-tarantella-03 | strings: +12 | all: 10.705 |
| italian-tarantella-01 | strings: +12 | all: 10.939 |
| italian-tarantella-08 | weave: +12 | all: 11.465 |
| italian-tarantella-06 | weave: +12 | all: 12.341 |
| klezmer-03 | — | all: 11.691 |
| klezmer-08 | — | all: 13.021 |
| klezmer-09 | — | all: 9.566 |
| klezmer-02 | — | all: 14.492 |
| klezmer-05 | — | all: 11.587 |
| klezmer-06 | — | all: 9.106 |
| klezmer-07 | — | all: 8.294 |
| klezmer-04 | — | all: 9.774 |
| klezmer-10 | — | all: 9.211 |
| klezmer-01 | — | all: 11.892 |
| nordic-folk-01 | — | all: 8.809 |
| nordic-folk-06 | — | all: 7.197 |
| nordic-folk-03 | — | all: 11.456 |
| nordic-folk-07 | — | all: 16.472 |
| nordic-folk-09 | — | all: 9.244 |
| nordic-folk-08 | — | all: 14.83 |
| nordic-folk-02 | — | all: 12.911 |
| nordic-folk-05 | — | all: 12.166 |
| nordic-folk-04 | — | all: 11.855 |
| nordic-folk-10 | — | all: 10.404 |
| polka-waltz-04 | — | — |
| polka-waltz-05 | — | all: 10.117 |
| polka-waltz-08 | — | all: 15.469 |
| polka-waltz-01 | — | all: 10.886 |
| polka-waltz-06 | — | all: 8.574 |
| polka-waltz-03 | — | all: 10.452 |
| polka-waltz-07 | — | all: 9.35 |
| polka-waltz-09 | — | all: 7.922 |
| polka-waltz-10 | — | all: 11.304 |
| polka-waltz-02 | — | all: 12.432 |
| fado-02 | lace: -12 | all: 13.103 |
| fado-06 | — | all: 12.416 |
| fado-04 | — | all: 13.323 |
| fado-05 | lace: -12 | all: 12.696 |
| fado-07 | — | all: 13.057 |
| fado-08 | — | all: 11.616 |
| fado-10 | — | all: 14.618 |
| fado-01 | — | all: 10.689 |
| fado-03 | — | all: 11.081 |
| fado-09 | — | all: 5.608 |
| slavic-folk-06 | — | all: 15.888 |
| slavic-folk-08 | — | all: 10.22 |
| slavic-folk-03 | — | all: 10.48 |
| slavic-folk-10 | — | all: 14.793 |
| slavic-folk-09 | — | all: 10.984 |
| slavic-folk-01 | — | lead: 10.04; answer: 15.469; chords: 15.82; lace: 16.378; bass: 17.151; step: 19.013; brush: 23.489 |
| slavic-folk-05 | — | all: 13.154 |
| slavic-folk-02 | — | all: 14.112 |
| slavic-folk-04 | — | all: 10.169 |
| slavic-folk-07 | — | all: 12.305 |
| afrobeat-05 | — | all: 8.193 |
| afrobeat-06 | — | all: 7.392 |
| afrobeat-10 | — | all: 9.703 |
| afrobeat-04 | — | all: 8.255 |
| afrobeat-01 | — | all: 9.015 |
| afrobeat-09 | — | all: 8.784 |
| afrobeat-02 | — | all: 8.991 |
| afrobeat-07 | — | all: 11.789 |
| afrobeat-08 | — | all: 6.097 |
| afrobeat-03 | — | all: 10.166 |
| desert-blues-05 | — | all: 5.119 |
| desert-blues-06 | — | all: 8.232 |
| desert-blues-01 | lead: -12 | all: 4.257 |
| desert-blues-08 | — | all: 12.299 |
| desert-blues-02 | — | all: 9.215 |
| desert-blues-10 | — | all: 7.347 |
| desert-blues-09 | — | all: 9.309 |
| desert-blues-03 | — | all: 8.011 |
| desert-blues-07 | lead: -12 | all: 7.934 |
| desert-blues-04 | — | all: 9.587 |
| ethiopian-10 | — | all: 9.534 |
| ethiopian-05 | — | all: 7.989 |
| ethiopian-02 | — | all: 8.567 |
| ethiopian-07 | — | all: 10.185 |
| ethiopian-03 | — | all: 9.634 |
| ethiopian-06 | — | all: 9.308 |
| ethiopian-01 | — | all: 9.241 |
| ethiopian-08 | — | all: 9.129 |
| ethiopian-09 | — | all: 6.337 |
| ethiopian-04 | — | all: 11.005 |
| highlife-08 | — | all: 9.868 |
| highlife-03 | — | all: 13.409 |
| highlife-10 | — | all: 11.886 |
| highlife-05 | — | all: 11.601 |
| highlife-04 | — | all: 5.544 |
| highlife-07 | — | all: 10.611 |
| highlife-02 | — | all: 12.205 |
| highlife-09 | — | all: 9.978 |
| highlife-01 | — | all: 10.396 |
| highlife-06 | — | all: 8.472 |
| mbira-01 | — | all: 10.439 |
| mbira-06 | — | all: 10.018 |
| mbira-04 | — | all: 6.325 |
| mbira-05 | — | all: 11.246 |
| mbira-02 | — | all: 10.485 |
| mbira-08 | — | all: 9.624 |
| mbira-10 | — | all: 9.898 |
| mbira-09 | — | all: 13.003 |
| mbira-03 | — | all: 7.686 |
| mbira-07 | — | all: 12.111 |
| south-african-01 | — | all: 9.831 |
| south-african-10 | — | all: 10.085 |
| south-african-03 | — | all: 9.685 |
| south-african-08 | — | all: 10.742 |
| south-african-05 | — | all: 11.856 |
| south-african-09 | — | all: 11.328 |
| south-african-04 | — | all: 7.172 |
| south-african-06 | — | all: 10.859 |
| south-african-07 | — | all: 11.625 |
| south-african-02 | — | all: 9.216 |
| kora-west-africa-04 | reply: -12 | all: 9.416 |
| kora-west-africa-10 | answer: -12 | all: 7.668 |
| kora-west-africa-03 | kora: +12 | all: 9.384 |
| kora-west-africa-09 | kora: +12 | all: 9.919 |
| kora-west-africa-08 | kora: +12 | all: 6.352 |
| kora-west-africa-05 | kora: +12 | all: 7.229 |
| kora-west-africa-01 | lead: -12; kora: +12 | all: 7.734 |
| kora-west-africa-07 | kora: +12 | all: 10.541 |
| kora-west-africa-02 | reply: -12 | all: 7.906 |
| kora-west-africa-06 | lead: -12; kora: +12 | all: 7.122 |
| andean-08 | str0: +12; str1: +12; str2: +12; arp: +12 | all: 13.561 |
| andean-03 | s1: +12; s2: +12; s3: +12 | all: 10.564 |
| andean-04 | s1: +12; s2: +12; s3: +12 | all: 13.265 |
| andean-01 | s1: +12; s2: +12 | all: 9.587 |
| andean-05 | s1: +12; s2: +12; s3: +12 | all: 11.485 |
| andean-02 | s1: +12; s2: +12; s3: +12 | all: 11.956 |
| andean-09 | str0: +12; str1: +12; str2: +12; arp: +12 | all: 10.668 |
| andean-06 | str0: +12; str1: +12; str2: +12; arp: +12 | all: 8.77 |
| andean-07 | str0: +12; str1: +12; str2: +12; arp: +12 | all: 9.82 |
| andean-10 | str0: +12; str1: +12; str2: +12; arp: +12 | all: 14.222 |
| tango-09 | bass: +12 | all: 7.754 |
| tango-05 | — | all: 5.818 |
| tango-03 | — | all: 12.544 |
| tango-02 | — | all: 12.057 |
| tango-06 | bass: +12 | all: 5.552 |
| tango-01 | — | all: 5.526 |
| tango-04 | — | all: 6.199 |
| tango-08 | — | all: 8.805 |
| tango-07 | bass: +12 | all: 11.452 |
| tango-10 | bass: +12 | all: 9.223 |
| samba-08 | — | all: 11.234 |
| samba-02 | — | all: 8.051 |
| samba-07 | — | all: 11.725 |
| samba-01 | — | all: 11.498 |
| samba-03 | — | all: 7.098 |
| samba-04 | — | all: 10.234 |
| samba-06 | — | all: 12.779 |
| samba-10 | — | all: 12.265 |
| samba-05 | — | all: 9.883 |
| samba-09 | — | all: 7.54 |
| caribbean-02 | — | all: 6.955 |
| caribbean-10 | — | all: 7.986 |
| caribbean-05 | — | all: 7.074 |
| caribbean-06 | — | all: 7.718 |
| caribbean-08 | — | all: 6.696 |
| caribbean-09 | — | all: 8.886 |
| caribbean-04 | — | all: 9.685 |
| caribbean-01 | — | all: 7.086 |
| caribbean-03 | — | all: 9.66 |
| caribbean-07 | — | all: 9.78 |
| cuban-salsa-06 | — | all: 9.276 |
| cuban-salsa-05 | — | all: 13.15 |
| cuban-salsa-03 | — | all: 12.245 |
| cuban-salsa-01 | — | all: 11.321 |
| cuban-salsa-10 | — | all: 11.857 |
| cuban-salsa-02 | — | all: 12.125 |
| cuban-salsa-09 | — | all: 12.507 |
| cuban-salsa-04 | — | all: 13.194 |
| cuban-salsa-07 | — | all: 9.067 |
| cuban-salsa-08 | — | all: 8.389 |
| cumbia-07 | — | all: 10.346 |
| cumbia-03 | — | all: 11.103 |
| cumbia-01 | — | all: 11 |
| cumbia-06 | — | all: 12.099 |
| cumbia-04 | — | all: 11.636 |
| cumbia-05 | — | all: 9.334 |
| cumbia-10 | — | all: 11.048 |
| cumbia-09 | — | all: 12.505 |
| cumbia-02 | — | all: 12.394 |
| cumbia-08 | — | all: 11.787 |
| dancehall-10 | — | — |
| dancehall-09 | — | — |
| dancehall-08 | — | — |
| dancehall-03 | — | — |
| dancehall-06 | — | — |
| dancehall-04 | — | — |
| dancehall-01 | — | — |
| dancehall-05 | — | — |
| dancehall-07 | — | — |
| dancehall-02 | — | — |
| mariachi-04 | canopy: +12 | all: 9.102 |
| mariachi-07 | strings: +12 | all: 9.108 |
| mariachi-08 | strings: +12 | all: 11.662 |
| mariachi-10 | strings: +12 | all: 11.301 |
| mariachi-05 | canopy: +12 | all: 9.872 |
| mariachi-09 | strings: +12 | all: 11.649 |
| mariachi-02 | — | all: 10.05 |
| mariachi-06 | strings: +12 | all: 12.777 |
| mariachi-03 | canopy: +12 | all: 11.715 |
| mariachi-01 | canopy: +12 | all: 10.181 |
| reggaeton-01 | — | all: 5.09 |
| reggaeton-08 | — | — |
| reggaeton-06 | — | — |
| reggaeton-05 | — | all: 4.87 |
| reggaeton-09 | — | — |
| reggaeton-07 | — | — |
| reggaeton-02 | — | all: 5.262 |
| reggaeton-03 | — | — |
| reggaeton-04 | — | all: 4.753 |
| reggaeton-10 | — | — |
| blues-07 | — | all: 11.905 |
| blues-06 | — | all: 8.866 |
| blues-02 | — | all: 12.871 |
| blues-01 | — | all: 9.614 |
| blues-04 | — | all: 17.91 |
| blues-08 | — | all: 8.278 |
| blues-03 | — | all: 9.443 |
| blues-09 | — | all: 11.523 |
| blues-10 | — | all: 9.058 |
| blues-05 | — | all: 11.793 |
| cajun-zydeco-01 | — | all: 7.535 |
| cajun-zydeco-08 | — | all: 10.847 |
| cajun-zydeco-10 | — | all: 9.946 |
| cajun-zydeco-04 | — | all: 9.809 |
| cajun-zydeco-06 | — | all: 12.81 |
| cajun-zydeco-07 | — | all: 9.576 |
| cajun-zydeco-03 | — | all: 8.599 |
| cajun-zydeco-02 | — | all: 9.708 |
| cajun-zydeco-09 | — | all: 10.33 |
| cajun-zydeco-05 | — | all: 6.745 |
| country-bluegrass-01 | — | all: 10.456 |
| country-bluegrass-02 | — | all: 8.833 |
| country-bluegrass-03 | roll: +12 | all: 12.082 |
| country-bluegrass-09 | — | all: 12.367 |
| country-bluegrass-05 | — | all: 13.269 |
| country-bluegrass-10 | — | all: 10.356 |
| country-bluegrass-06 | — | all: 10.69 |
| country-bluegrass-04 | bass: +12 | all: 10.176 |
| country-bluegrass-08 | — | all: 9.156 |
| country-bluegrass-07 | — | all: 12.207 |
| hip-hop-02 | — | all: 5.246 |
| hip-hop-09 | — | all: 6.653 |
| hip-hop-05 | — | all: 4.967 |
| hip-hop-10 | — | all: 8.467 |
| hip-hop-04 | — | all: 4.516 |
| hip-hop-07 | — | all: 6.08 |
| hip-hop-01 | — | all: 4.869 |
| hip-hop-03 | — | all: 6.08 |
| hip-hop-06 | — | all: 7.008 |
| hip-hop-08 | — | all: 4.302 |
| swing-big-band-01 | — | all: 11.166 |
| swing-big-band-10 | — | all: 13.338 |
| swing-big-band-05 | — | all: 10.803 |
| swing-big-band-08 | — | all: 12.816 |
| swing-big-band-07 | — | all: 12.278 |
| swing-big-band-09 | — | all: 12.91 |
| swing-big-band-02 | — | all: 14.068 |
| swing-big-band-06 | — | all: 8.481 |
| swing-big-band-04 | — | all: 12.694 |
| swing-big-band-03 | — | all: 12.512 |
| hawaiian-07 | — | all: 11.591 |
| hawaiian-03 | strum1: +12 | all: 12.982 |
| hawaiian-04 | strum1: +12 | all: 13.652 |
| hawaiian-01 | strum1: +12 | all: 14.81 |
| hawaiian-02 | strum1: +12 | all: 11.017 |
| hawaiian-06 | — | all: 11.578 |
| hawaiian-08 | — | all: 12.301 |
| hawaiian-09 | — | all: 12.984 |
| hawaiian-05 | strum1: +12 | all: 12.492 |
| hawaiian-10 | — | all: 10.859 |
| tropical-house-08 | — | — |
| tropical-house-03 | — | — |
| tropical-house-02 | — | — |
| tropical-house-01 | — | — |
| tropical-house-07 | — | — |
| tropical-house-06 | — | — |
| tropical-house-04 | — | — |
| tropical-house-10 | — | — |
| tropical-house-05 | — | — |
| tropical-house-09 | — | — |

## Validation

Package typecheck and scoped ESLint pass; the production web build and build check pass
(81.5 KiB Brotli initial JavaScript; catalogue 37.5 KiB Brotli). All 37 package unit cases
are verified: 36 passed in the package run; the catalogue case initially exceeded its
120-second timeout during deep byte-array comparison, then passed alone after switching
to native `Buffer.equals` (55.51 seconds). All three music-library Chromium cases pass,
including real regional-instrument preview and opening the selected preset in the editor.
