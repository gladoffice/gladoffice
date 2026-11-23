<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music library re-orchestration

> M1 (2026-11-19): the 1,100 pieces this pass re-orchestrated were replaced by new pieces by GPT 6.2 Astra max, written at their final instruments (docs/spec/music-library.md, Adding jobs). This record describes the pieces it replaced.

Re-orchestrated 2026-10-24 under the owner-approved plan of 2026-10-23. Implementation: `scripts/reorchestration.ts`;
batch runner: `scripts/reorchestrate.ts`; audio gate: `scripts/reorchestrate-render.ts`.

## Rules

- Stable FNV-1a piece/role/track seeds rotate style palettes; track names identifying an available, culturally fitting instrument take precedence.
- Every registry preset explicitly declares monophonic or polyphonic playing. Auto pads, chords and overlapping held notes exclude single-line instruments. Arpeggios are checked as rendered events; release tails do not count as held-note overlap.
- Winds and bowed strings reject notes shorter than a 32nd at the local tempo and leaps over an octave between onsets less than a quarter-note beat apart. Winds reject holds over 12 seconds. Named parts cannot override these rules; fitting plucked/polyphonic/keyboard alternatives preserve every note.
- Synth pluck, bass, leads and pads remain in electronic/game styles. Electric piano remains in lo-fi, jazz, soul, city pop, funk and related styles; organ remains in gospel, reggae, funk, baroque and jazz/soul/blues.
- Regional instruments stay in their cultures: Chinese guzheng/pipa/erhu/dizi; Japanese koto/shakuhachi; Middle Eastern oud/ney; Indian sitar; West African kora; Andean quena/charango; tango bandoneon; Celtic bagpipe. East Asian fusion may combine Chinese and Japanese voices.
- Jiangnan uses soft cajon (no Chinese low drum in the registry), woodblock and shaker; festive uses gong, woodblock and crash cymbals. Neither uses taiko or triangle. Japanese/Okinawan leads use koto or shakuhachi; Indian classical uses sitar/flute. No shamisen or sanshin preset exists.
- Mariachi rotates trumpet/violin leads, nylon/steel guitar and vihuela approximations, string-section or guitar harmony and upright double bass for guitarron (low nylon guitar when bowed-bass limits reject a figure). Higher seed bits avoid correlated two-choice rotations. Named cantabile parts identify the primary melody. Accordion stays in fitting folk/French/Slavic styles; Greek uses mandolin/guitar, Ethiopian piano. Game adventure uses an acoustic fantasy palette.
- Only registry presets are used. Missing gayageum, morin khuur, mbira and gamelan instruments use acoustic approximations (harp, bowed strings, marimba/vibraphone). No separate pipe organ or brush preset exists; the current organ and noise-heavy snare parameters approximate these roles.
- Drum tracks and every stroke/velocity stay in place. Regional kits select tabla, congas/bongos, djembe, taiko, cajon, gong, woodblock and shakers; electronic kits retain kick/snare/hat with style-specific parameters.
- Notes, chords, durations, velocities, expression, structure and master settings are preserved. Both written pitches and complete arranged auto patterns are range-checked. Only necessary whole-track octave shifts are permitted, including chord/tie pitches and every auto-pattern override. Named instruments and playable regional voices take precedence, then unshifted alternatives.
- Source-tagged CC0/public-domain imports are protected. This library contains no such tagged imports; the baroque pieces are generated originals.
- Full pieces, including releases and reverb tails, are rendered at 44,100 Hz with real instrument data. Every post-master sample must be finite, sound must be non-silent, peak must be below -0.5 dBFS, and stereo RMS must be -20 to -13 dBFS. Only track gain is adjusted; the normal master is preserved. At most three workers run concurrently.
- Common track gain is tried first, then equalized stem peaks and a score-seeded search of constant stem gains. The full linear dry/reverb buses are reused during gain search; the unchanged master is applied and every sample checked. Tests compare this with normal renderScore output.
- Catalogue instrument facets and file byte sizes are regenerated. Search descriptions, names and translated content are unchanged; preview audio is synthesized on demand and has no stored index to regenerate.
- An optional fixed, already validated baseline reuses a mix only when the entire proposed score matches apart from track gain. Every new score and every unchanged score boosted over +12 dB is rendered again; other byte-identical validated scores are reused.

Fixed inputs for this follow-up are `~/.cache/gladoffice-reorch-original/library`
(original synth scores) and `~/.cache/gladoffice-reorch-v1/library` (the previously
validated orchestration). Neither is the mutable output directory.

Reproduce against these fixed library copies:

```sh
bun packages/music-library/scripts/reorchestrate.ts --source <original-library> --baseline <previously-validated-library> --write --workers 3 --demos <outside-repo-dir>
```

## Instrument counts

Pieces counts each preset once per piece; tracks counts every track; lead is one primary melody track per piece. The approved targets refer to pieces, not tracks.
Counts use the checked-in 1,100-piece baseline, which differs from the earlier snapshot in NOTES.md; targets are approximate and selections follow style and playable range.

| Preset        | Pieces before → after | Tracks before → after | Leads before → after |
| ------------- | --------------------: | --------------------: | -------------------: |
| epiano        |             605 → 179 |            1190 → 552 |             206 → 40 |
| pluck         |              873 → 81 |             1466 → 90 |             229 → 16 |
| pad           |             332 → 136 |             360 → 163 |                1 → 1 |
| bass          |             971 → 170 |             971 → 170 |                0 → 0 |
| kick          |             897 → 150 |             897 → 150 |                0 → 0 |
| snare         |             772 → 205 |             790 → 205 |                0 → 0 |
| hat           |             739 → 149 |             750 → 150 |                0 → 0 |
| organ         |              494 → 98 |             836 → 235 |             186 → 28 |
| bell          |             427 → 109 |             466 → 110 |             198 → 35 |
| squareLead    |              436 → 66 |             526 → 114 |             229 → 35 |
| stringPad     |             357 → 139 |             504 → 203 |              51 → 19 |
| harpsichord   |                0 → 22 |                0 → 32 |                0 → 8 |
| celesta       |                0 → 14 |                0 → 14 |               0 → 12 |
| musicBox      |                 0 → 3 |                 0 → 3 |                0 → 2 |
| vibraphone    |               0 → 107 |               0 → 115 |               0 → 51 |
| marimba       |               0 → 171 |               0 → 196 |               0 → 94 |
| glockenspiel  |                0 → 36 |                0 → 36 |                0 → 8 |
| nylonGuitar   |               0 → 304 |               0 → 419 |               0 → 63 |
| steelGuitar   |               0 → 171 |               0 → 250 |               0 → 32 |
| cleanGuitar   |               0 → 110 |               0 → 144 |               0 → 30 |
| fingerBass    |               0 → 360 |               0 → 360 |                0 → 0 |
| slapBass      |                0 → 76 |                0 → 76 |                0 → 0 |
| harp          |               0 → 144 |               0 → 173 |               0 → 31 |
| banjo         |                0 → 15 |                0 → 31 |                0 → 3 |
| mandolin      |                0 → 65 |                0 → 83 |               0 → 24 |
| ukulele       |                0 → 11 |                0 → 23 |                0 → 3 |
| oud           |                0 → 28 |                0 → 48 |               0 → 13 |
| kora          |                0 → 20 |                0 → 47 |                0 → 7 |
| charango      |                0 → 10 |                0 → 37 |                0 → 2 |
| sitar         |                0 → 30 |                0 → 61 |               0 → 14 |
| koto          |                0 → 33 |                0 → 56 |               0 → 13 |
| guzheng       |                0 → 25 |                0 → 29 |                0 → 2 |
| pipa          |                0 → 26 |                0 → 28 |                0 → 6 |
| violin        |                0 → 39 |                0 → 44 |               0 → 23 |
| cello         |                0 → 76 |                0 → 94 |                0 → 6 |
| erhu          |                 0 → 3 |                 0 → 3 |                0 → 2 |
| fiddle        |                0 → 44 |                0 → 53 |               0 → 21 |
| flute         |               0 → 103 |               0 → 106 |               0 → 72 |
| dizi          |                 0 → 8 |                 0 → 8 |                0 → 6 |
| shakuhachi    |                0 → 13 |                0 → 21 |                0 → 7 |
| quena         |                 0 → 7 |                 0 → 7 |                0 → 2 |
| ney           |                0 → 12 |                0 → 12 |                0 → 3 |
| clarinet      |                0 → 68 |                0 → 69 |               0 → 31 |
| saxophone     |                0 → 34 |                0 → 39 |                0 → 8 |
| harmonica     |                 0 → 9 |                 0 → 9 |                0 → 6 |
| trumpet       |                0 → 47 |                0 → 55 |               0 → 26 |
| brassSection  |                 0 → 5 |                 0 → 5 |                0 → 3 |
| tuba          |                0 → 20 |                0 → 20 |                0 → 0 |
| accordion     |               0 → 101 |               0 → 229 |               0 → 32 |
| bandoneon     |                0 → 10 |                0 → 11 |                0 → 3 |
| bagpipe       |                 0 → 4 |                 0 → 4 |                0 → 0 |
| sawLead       |                0 → 11 |                0 → 11 |                0 → 4 |
| supersaw      |                0 → 10 |                0 → 10 |                0 → 3 |
| sub808        |                0 → 20 |                0 → 20 |                0 → 0 |
| choir         |               0 → 206 |               0 → 222 |               0 → 18 |
| clap          |                0 → 10 |                0 → 10 |                0 → 0 |
| shaker        |               0 → 354 |               0 → 354 |                0 → 0 |
| tambourine    |                0 → 90 |                0 → 90 |                0 → 0 |
| toms          |                0 → 81 |                0 → 81 |                0 → 0 |
| kickDrum      |               0 → 240 |               0 → 240 |                0 → 0 |
| snareDrum     |               0 → 272 |               0 → 272 |                0 → 0 |
| crash         |                0 → 10 |                0 → 20 |                0 → 0 |
| hiHat         |               0 → 196 |               0 → 196 |                0 → 0 |
| woodblock     |                0 → 51 |                0 → 59 |                0 → 0 |
| congas        |               0 → 146 |               0 → 146 |                0 → 0 |
| bongos        |                0 → 75 |                0 → 85 |                0 → 0 |
| djembe        |                0 → 47 |                0 → 47 |                0 → 0 |
| cajon         |               0 → 132 |               0 → 132 |                0 → 0 |
| tabla         |                0 → 30 |                0 → 60 |                0 → 0 |
| taiko         |                0 → 52 |                0 → 52 |                0 → 0 |
| timpani       |                0 → 50 |                0 → 50 |                0 → 0 |
| gong          |                0 → 38 |                0 → 38 |                0 → 0 |
| steelpan      |                0 → 10 |                0 → 12 |                0 → 2 |
| piano         |               0 → 477 |               0 → 766 |              0 → 210 |
| viola         |                0 → 20 |                0 → 21 |                0 → 4 |
| doubleBass    |               0 → 318 |               0 → 320 |                0 → 0 |
| stringSection |               0 → 230 |               0 → 250 |               0 → 16 |

## Rendering

1100 pieces; 1086 changed from the original synths; 317 changed from the fixed baseline; 479/479 full renders passed; 0 failures.
621 previously validated scores are reused unchanged. Every changed score and every track boost over +12 dB was rendered again.
120 pieces have necessary octave shifts (152 tracks); 939 pieces have mix-gain adjustments.
Peak range -5.651 to -0.653 dBFS; RMS -19.929 to -16.451 dBFS.

Failures: none.

## Original synths retained

| Piece       | Reason                                                                                                                                                                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ambient-09  | ambient: Sustained synth beds, bell colours and synth bass are intentional ambient textures; the piece seed keeps the synth pluck. Primary lead lead=stringPad. Retained tracks: lead=stringPad, warmth=pad, floor=bass, light=bell, weave=pluck.                                        |
| ambient-06  | ambient: Sustained synth beds, bell colours and synth bass are intentional ambient textures; the piece seed keeps the synth pluck. Primary lead lead=bell. Retained tracks: lead=bell, cloud=pad, floor=bass, thread=stringPad, glint=pluck.                                             |
| ambient-08  | ambient: Sustained synth beds, bell colours and synth bass are intentional ambient textures; the piece seed keeps the synth pluck. Primary lead lead=pluck. Retained tracks: lead=pluck, cloud=stringPad, floor=bass, motes=bell, halo=pad.                                              |
| ambient-15  | ambient: Sustained synth beds, bell colours and synth bass are intentional ambient textures; the piece seed keeps the synth pluck. Primary lead lead=stringPad. Retained tracks: lead=stringPad, bed=pad, floor=bass, chime=bell, drift=pluck.                                           |
| ambient-11  | ambient: Sustained synth beds, bell colours and synth bass are intentional ambient textures; the piece seed keeps the synth pluck. Primary lead lead=bell. Retained tracks: lead=bell, bed=pad, veil=stringPad, floor=bass, answer=pluck.                                                |
| chiptune-04 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, answer=squareLead, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat. |
| chiptune-12 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, reply=squareLead, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat.  |
| chiptune-01 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, answer=squareLead, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat. |
| chiptune-06 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, answer=squareLead, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat. |
| chiptune-11 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, reply=squareLead, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat.  |
| chiptune-16 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, answer=squareLead, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat. |
| chiptune-07 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, answer=pluck, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat.      |
| chiptune-18 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, pluck=pluck, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat.       |
| chiptune-15 | chiptune: Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck. Primary lead lead=squareLead. Retained tracks: lead=squareLead, pluck=pluck, arp=squareLead, bass=squareLead, kick=kick, snare=snare, hat=hat.       |

## Track boosts over +12 dB against original synths

246 pieces. Each row uses the largest individual track boost, not master gain; all full-render samples pass the finite, non-silent and no-clipping gate.

| Piece                   | Largest track boost (dB) | Peak (dBFS) | Stereo RMS (dBFS) |
| ----------------------- | -----------------------: | ----------: | ----------------: |
| baroque-10              |                  +12.965 |      -4.148 |           -16.507 |
| baroque-03              |                  +12.237 |      -0.880 |           -16.483 |
| baroque-01              |                  +18.997 |      -0.665 |           -18.583 |
| baroque-14              |                  +18.196 |      -2.049 |           -16.501 |
| baroque-15              |                  +14.408 |      -2.115 |           -16.495 |
| baroque-17              |                  +18.478 |      -1.428 |           -16.504 |
| baroque-13              |                  +14.696 |      -2.709 |           -16.505 |
| baroque-11              |                  +17.594 |      -2.795 |           -16.494 |
| baroque-19              |                  +15.287 |      -2.368 |           -16.500 |
| baroque-02              |                  +12.008 |      -0.663 |           -18.329 |
| baroque-16              |                  +14.601 |      -2.142 |           -16.501 |
| baroque-05              |                  +14.434 |      -0.664 |           -17.108 |
| baroque-04              |                  +14.286 |      -0.663 |           -19.364 |
| baroque-12              |                  +14.715 |      -2.251 |           -16.503 |
| baroque-06              |                  +19.204 |      -2.881 |           -16.495 |
| baroque-20              |                  +18.069 |      -2.731 |           -16.503 |
| baroque-08              |                  +14.327 |      -1.494 |           -16.516 |
| bossa-nova-13           |                  +12.102 |      -2.483 |           -16.499 |
| bossa-nova-05           |                  +12.094 |      -2.217 |           -16.495 |
| cinematic-10            |                  +13.434 |      -2.605 |           -16.534 |
| east-asian-04           |                  +15.555 |      -0.966 |           -16.508 |
| east-asian-18           |                  +12.204 |      -1.792 |           -16.485 |
| east-asian-16           |                  +14.647 |      -1.151 |           -16.498 |
| east-asian-19           |                  +16.867 |      -2.923 |           -16.500 |
| east-asian-20           |                  +12.550 |      -0.656 |           -16.737 |
| east-asian-01           |                  +15.494 |      -0.655 |           -18.101 |
| east-asian-07           |                  +16.072 |      -1.575 |           -16.486 |
| east-asian-17           |                  +16.109 |      -0.653 |           -16.909 |
| east-asian-06           |                  +13.745 |      -2.154 |           -16.511 |
| east-asian-05           |                  +14.456 |      -1.621 |           -16.511 |
| east-asian-09           |                  +14.292 |      -1.530 |           -16.499 |
| east-asian-02           |                  +14.644 |      -1.003 |           -16.495 |
| east-asian-03           |                  +12.592 |      -1.507 |           -16.503 |
| jazz-lounge-14          |                  +16.235 |      -2.580 |           -16.503 |
| jazz-lounge-17          |                  +16.165 |      -0.667 |           -16.492 |
| jazz-lounge-09          |                  +17.099 |      -2.683 |           -16.496 |
| jazz-lounge-16          |                  +14.570 |      -1.797 |           -16.494 |
| jazz-lounge-03          |                  +12.162 |      -4.466 |           -16.505 |
| jazz-lounge-12          |                  +12.681 |      -1.870 |           -16.490 |
| jazz-lounge-07          |                  +20.399 |      -0.657 |           -17.098 |
| jazz-lounge-19          |                  +16.014 |      -1.496 |           -16.501 |
| jazz-lounge-10          |                  +12.093 |      -5.575 |           -16.499 |
| lofi-12                 |                  +12.824 |      -1.109 |           -16.528 |
| lofi-14                 |                  +12.105 |      -0.656 |           -16.521 |
| lofi-15                 |                  +13.482 |      -0.656 |           -16.730 |
| lofi-18                 |                  +12.410 |      -1.045 |           -16.496 |
| music-box-04            |                  +12.434 |      -2.408 |           -16.487 |
| music-box-18            |                  +12.111 |      -2.727 |           -16.504 |
| music-box-09            |                  +12.369 |      -2.482 |           -16.500 |
| music-box-10            |                  +12.404 |      -3.718 |           -16.495 |
| neo-soul-01             |                  +13.219 |      -1.447 |           -16.493 |
| neo-soul-05             |                  +12.675 |      -1.455 |           -16.504 |
| neo-soul-10             |                  +12.987 |      -0.889 |           -16.493 |
| neo-soul-07             |                  +13.708 |      -1.324 |           -16.495 |
| neo-soul-12             |                  +12.647 |      -2.181 |           -16.492 |
| pastoral-12             |                  +13.529 |      -1.416 |           -16.496 |
| pastoral-06             |                  +14.224 |      -0.845 |           -16.492 |
| pastoral-07             |                  +13.337 |      -0.655 |           -17.754 |
| pastoral-14             |                  +13.669 |      -3.668 |           -16.494 |
| pastoral-08             |                  +14.178 |      -2.317 |           -16.520 |
| solo-keys-18            |                  +22.612 |      -0.661 |           -18.566 |
| solo-keys-06            |                  +14.605 |      -0.659 |           -16.908 |
| solo-keys-04            |                  +13.100 |      -0.665 |           -17.947 |
| solo-keys-12            |                  +14.413 |      -1.731 |           -16.493 |
| solo-keys-19            |                  +28.147 |      -0.666 |           -19.929 |
| solo-keys-10            |                  +15.832 |      -0.658 |           -17.848 |
| solo-keys-17            |                  +12.349 |      -0.663 |           -19.183 |
| solo-keys-05            |                  +18.551 |      -0.665 |           -17.957 |
| solo-keys-02            |                  +18.596 |      -0.666 |           -19.802 |
| solo-keys-16            |                  +23.324 |      -0.664 |           -19.278 |
| solo-keys-01            |                  +25.337 |      -0.666 |           -19.570 |
| solo-keys-11            |                  +15.896 |      -0.654 |           -17.128 |
| solo-keys-09            |                  +15.019 |      -0.659 |           -18.803 |
| solo-keys-03            |                  +23.220 |      -0.664 |           -19.288 |
| solo-keys-20            |                  +13.055 |      -0.663 |           -19.089 |
| solo-keys-08            |                  +12.326 |      -1.315 |           -16.511 |
| corporate-08            |                  +12.476 |      -1.533 |           -16.497 |
| corporate-06            |                  +14.629 |      -0.849 |           -16.503 |
| corporate-20            |                  +12.437 |      -2.370 |           -16.538 |
| corporate-07            |                  +14.200 |      -1.118 |           -16.505 |
| corporate-02            |                  +12.868 |      -2.341 |           -16.489 |
| corporate-11            |                  +13.740 |      -0.653 |           -18.335 |
| corporate-17            |                  +12.047 |      -2.241 |           -16.479 |
| warm-acoustic-08        |                  +12.842 |      -2.470 |           -16.512 |
| warm-acoustic-02        |                  +12.556 |      -0.739 |           -16.493 |
| warm-acoustic-03        |                  +13.860 |      -1.127 |           -16.510 |
| warm-acoustic-07        |                  +12.935 |      -1.291 |           -16.509 |
| warm-acoustic-19        |                  +12.107 |      -2.610 |           -16.501 |
| gospel-organ-01         |                  +17.962 |      -0.680 |           -16.499 |
| gospel-organ-09         |                  +12.026 |      -2.741 |           -16.495 |
| gospel-organ-11         |                  +13.443 |      -1.766 |           -16.494 |
| gospel-organ-07         |                  +15.117 |      -1.310 |           -16.492 |
| gospel-organ-08         |                  +16.153 |      -0.801 |           -16.497 |
| gospel-organ-06         |                  +13.732 |      -1.761 |           -16.498 |
| gospel-organ-16         |                  +12.676 |      -2.596 |           -16.494 |
| holiday-16              |                  +12.333 |      -2.035 |           -16.497 |
| holiday-01              |                  +12.175 |      -2.248 |           -16.507 |
| holiday-09              |                  +13.678 |      -1.038 |           -16.493 |
| holiday-07              |                  +13.533 |      -3.082 |           -16.523 |
| holiday-14              |                  +12.867 |      -2.277 |           -16.511 |
| reggae-11               |                  +12.069 |      -0.967 |           -16.492 |
| reggae-17               |                  +12.074 |      -0.655 |           -16.599 |
| reggae-19               |                  +14.657 |      -0.881 |           -16.509 |
| suspense-18             |                  +12.838 |      -2.857 |           -16.498 |
| suspense-07             |                  +12.415 |      -2.439 |           -16.502 |
| game-cozy-07            |                  +13.235 |      -1.285 |           -16.486 |
| game-cozy-10            |                  +14.113 |      -2.033 |           -16.498 |
| game-cozy-09            |                  +12.032 |      -0.988 |           -16.493 |
| game-adventure-07       |                  +12.249 |      -3.936 |           -16.496 |
| cantopop-03             |                  +16.289 |      -0.982 |           -16.503 |
| cantopop-07             |                  +13.083 |      -1.980 |           -16.502 |
| cantopop-05             |                  +12.392 |      -1.448 |           -16.498 |
| cantopop-09             |                  +13.390 |      -1.531 |           -16.476 |
| chinese-festive-02      |                  +12.064 |      -2.165 |           -16.516 |
| chinese-festive-08      |                  +13.226 |      -1.609 |           -16.501 |
| chinese-festive-06      |                  +13.471 |      -2.675 |           -16.509 |
| chinese-festive-10      |                  +14.636 |      -1.231 |           -16.535 |
| chinese-jiangnan-09     |                  +12.773 |      -1.278 |           -16.520 |
| chinese-jiangnan-03     |                  +12.182 |      -0.658 |           -16.752 |
| chinese-jiangnan-05     |                  +13.412 |      -2.185 |           -16.514 |
| japanese-traditional-04 |                  +16.226 |      -0.970 |           -16.529 |
| japanese-traditional-05 |                  +12.938 |      -1.106 |           -16.499 |
| japanese-traditional-01 |                  +12.451 |      -1.049 |           -16.486 |
| japanese-traditional-09 |                  +12.448 |      -1.904 |           -16.505 |
| japanese-traditional-03 |                  +14.920 |      -0.787 |           -16.501 |
| korean-traditional-10   |                  +13.763 |      -1.359 |           -16.518 |
| korean-traditional-09   |                  +12.362 |      -0.659 |           -17.303 |
| c-pop-06                |                  +12.829 |      -0.679 |           -16.503 |
| c-pop-08                |                  +14.117 |      -0.743 |           -16.479 |
| c-pop-07                |                  +15.277 |      -0.654 |           -17.125 |
| c-pop-09                |                  +12.425 |      -1.737 |           -16.512 |
| c-pop-05                |                  +13.628 |      -2.636 |           -16.511 |
| c-pop-01                |                  +13.266 |      -1.146 |           -16.484 |
| c-pop-10                |                  +12.278 |      -0.653 |           -19.273 |
| mongolian-steppe-05     |                  +14.464 |      -0.659 |           -16.598 |
| mongolian-steppe-08     |                  +14.504 |      -3.376 |           -16.495 |
| mongolian-steppe-06     |                  +12.126 |      -1.066 |           -16.489 |
| mongolian-steppe-03     |                  +13.210 |      -2.501 |           -16.499 |
| mongolian-steppe-09     |                  +12.084 |      -1.601 |           -16.506 |
| mongolian-steppe-07     |                  +14.337 |      -3.175 |           -16.500 |
| bhangra-04              |                  +12.038 |      -2.017 |           -16.513 |
| bhangra-02              |                  +12.374 |      -1.601 |           -16.513 |
| bollywood-02            |                  +12.327 |      -2.217 |           -16.487 |
| bollywood-07            |                  +12.699 |      -1.021 |           -16.509 |
| bollywood-04            |                  +12.130 |      -2.569 |           -16.498 |
| bollywood-05            |                  +12.953 |      -2.590 |           -16.501 |
| gamelan-02              |                  +14.225 |      -1.850 |           -16.491 |
| gamelan-05              |                  +14.228 |      -3.736 |           -16.515 |
| gamelan-03              |                  +13.744 |      -2.142 |           -16.503 |
| gamelan-01              |                  +12.682 |      -4.832 |           -16.496 |
| arabic-10               |                  +14.313 |      -1.621 |           -16.499 |
| persian-01              |                  +12.401 |      -2.346 |           -16.500 |
| persian-04              |                  +15.591 |      -2.013 |           -16.513 |
| persian-10              |                  +14.862 |      -0.653 |           -16.508 |
| persian-08              |                  +14.080 |      -2.259 |           -16.521 |
| turkish-05              |                  +12.884 |      -3.411 |           -16.504 |
| turkish-10              |                  +13.087 |      -0.789 |           -16.483 |
| balkan-08               |                  +17.045 |      -2.072 |           -16.496 |
| balkan-02               |                  +18.360 |      -1.091 |           -16.502 |
| balkan-04               |                  +15.300 |      -2.162 |           -16.509 |
| balkan-05               |                  +12.888 |      -2.529 |           -16.518 |
| celtic-01               |                  +12.279 |      -1.911 |           -16.483 |
| flamenco-01             |                  +12.484 |      -1.610 |           -16.488 |
| flamenco-03             |                  +13.918 |      -1.350 |           -16.495 |
| flamenco-07             |                  +13.401 |      -1.535 |           -16.515 |
| flamenco-08             |                  +14.164 |      -3.394 |           -16.517 |
| flamenco-06             |                  +14.371 |      -2.130 |           -16.508 |
| french-musette-05       |                  +12.265 |      -2.519 |           -16.510 |
| french-musette-07       |                  +12.099 |      -1.227 |           -16.520 |
| german-oompah-09        |                  +15.111 |      -1.591 |           -16.508 |
| german-oompah-07        |                  +13.464 |      -2.131 |           -16.497 |
| greek-06                |                  +12.190 |      -0.787 |           -16.484 |
| greek-01                |                  +12.734 |      -1.105 |           -16.520 |
| greek-08                |                  +12.089 |      -2.277 |           -16.503 |
| greek-07                |                  +13.836 |      -0.715 |           -16.451 |
| greek-02                |                  +12.455 |      -0.656 |           -17.840 |
| greek-09                |                  +12.098 |      -0.839 |           -16.490 |
| irish-folk-01           |                  +12.073 |      -2.884 |           -16.502 |
| irish-folk-05           |                  +12.265 |      -1.871 |           -16.479 |
| italian-tarantella-02   |                  +12.103 |      -1.407 |           -16.506 |
| italian-tarantella-10   |                  +13.729 |      -2.532 |           -16.489 |
| italian-tarantella-06   |                  +12.341 |      -2.373 |           -16.469 |
| klezmer-08              |                  +13.021 |      -0.971 |           -16.491 |
| klezmer-02              |                  +14.492 |      -1.185 |           -16.496 |
| nordic-folk-07          |                  +16.312 |      -0.653 |           -17.453 |
| nordic-folk-08          |                  +14.830 |      -2.240 |           -16.498 |
| nordic-folk-02          |                  +12.911 |      -0.653 |           -17.411 |
| polka-waltz-08          |                  +15.237 |      -2.677 |           -16.511 |
| polka-waltz-02          |                  +12.432 |      -0.662 |           -18.002 |
| fado-02                 |                  +13.103 |      -1.424 |           -16.501 |
| fado-06                 |                  +12.416 |      -1.092 |           -16.485 |
| fado-04                 |                  +13.323 |      -2.074 |           -16.517 |
| fado-05                 |                  +12.696 |      -2.735 |           -16.512 |
| fado-07                 |                  +13.057 |      -0.805 |           -16.504 |
| fado-10                 |                  +14.618 |      -1.214 |           -16.494 |
| slavic-folk-06          |                  +12.624 |      -1.098 |           -16.480 |
| slavic-folk-10          |                  +12.737 |      -1.434 |           -16.480 |
| slavic-folk-05          |                  +13.154 |      -0.656 |           -16.637 |
| slavic-folk-02          |                  +12.279 |      -1.754 |           -16.488 |
| desert-blues-08         |                  +12.303 |      -2.066 |           -16.501 |
| highlife-03             |                  +13.409 |      -2.727 |           -16.496 |
| highlife-05             |                  +12.650 |      -1.652 |           -16.487 |
| highlife-02             |                  +12.205 |      -1.024 |           -16.500 |
| mbira-09                |                  +13.003 |      -0.960 |           -16.496 |
| mbira-07                |                  +12.111 |      -1.024 |           -16.514 |
| andean-08               |                  +13.561 |      -1.905 |           -16.509 |
| andean-04               |                  +12.541 |      -1.928 |           -16.497 |
| andean-10               |                  +14.222 |      -2.826 |           -16.488 |
| tango-03                |                  +12.544 |      -2.570 |           -16.502 |
| tango-02                |                  +12.057 |      -2.788 |           -16.507 |
| samba-07                |                  +12.731 |      -1.527 |           -16.509 |
| samba-06                |                  +12.753 |      -2.207 |           -16.507 |
| samba-10                |                  +12.265 |      -2.636 |           -16.504 |
| cuban-salsa-05          |                  +13.088 |      -1.896 |           -16.513 |
| cuban-salsa-02          |                  +12.125 |      -1.199 |           -16.504 |
| cuban-salsa-09          |                  +12.507 |      -3.271 |           -16.507 |
| cuban-salsa-04          |                  +13.194 |      -1.363 |           -16.497 |
| cumbia-01               |                  +12.048 |      -1.430 |           -16.502 |
| cumbia-06               |                  +13.788 |      -1.222 |           -16.505 |
| cumbia-09               |                  +12.516 |      -0.688 |           -16.509 |
| cumbia-02               |                  +12.394 |      -1.732 |           -16.513 |
| cumbia-08               |                  +13.018 |      -1.132 |           -16.524 |
| mariachi-08             |                  +13.024 |      -0.656 |           -17.711 |
| mariachi-09             |                  +12.315 |      -1.150 |           -16.497 |
| mariachi-06             |                  +14.479 |      -2.273 |           -16.487 |
| blues-02                |                  +12.871 |      -1.651 |           -16.500 |
| blues-04                |                  +17.910 |      -1.596 |           -16.497 |
| cajun-zydeco-06         |                  +12.810 |      -2.808 |           -16.497 |
| country-bluegrass-03    |                  +12.082 |      -1.103 |           -16.497 |
| country-bluegrass-09    |                  +12.367 |      -3.221 |           -16.508 |
| country-bluegrass-05    |                  +13.269 |      -0.653 |           -17.866 |
| country-bluegrass-07    |                  +12.207 |      -2.688 |           -16.505 |
| swing-big-band-10       |                  +13.355 |      -2.774 |           -16.508 |
| swing-big-band-08       |                  +12.849 |      -0.806 |           -16.507 |
| swing-big-band-07       |                  +12.307 |      -1.582 |           -16.503 |
| swing-big-band-09       |                  +12.921 |      -1.135 |           -16.491 |
| swing-big-band-02       |                  +14.110 |      -2.077 |           -16.514 |
| swing-big-band-04       |                  +12.455 |      -0.657 |           -18.812 |
| swing-big-band-03       |                  +12.534 |      -0.925 |           -16.508 |
| hawaiian-03             |                  +12.965 |      -0.881 |           -16.491 |
| hawaiian-04             |                  +13.652 |      -1.020 |           -16.507 |
| hawaiian-01             |                  +14.748 |      -0.653 |           -18.641 |
| hawaiian-08             |                  +12.301 |      -3.205 |           -16.493 |
| hawaiian-09             |                  +12.984 |      -2.673 |           -16.508 |
| hawaiian-05             |                  +12.466 |      -2.142 |           -16.495 |
| hawaiian-10             |                  +12.441 |      -2.456 |           -16.491 |

## Listening previews

Eight 20-second MP3 previews (44,100 Hz stereo, 192 kb/s) and `index.txt` are in
`../music-library/reorch-demos/v2/`. They cover
Chinese Jiangnan, Chinese festive, two mariachi ensembles, Japanese traditional,
Okinawan, Indian classical and `mariachi-08`, a former violin-pad piece. Five previews
have regional-instrument events in their first 20 seconds. All eight files passed
codec, sample-rate, channel and duration checks. The original score master is used,
without preview normalization.

## Per-piece octave and mix changes

Octaves are semitones applied to the whole named track. Gain lists each adjusted track; “all” means the same delta on every track. A dash means no adjustment. A common gain is tried first; if a transient-heavy stem prevents both limits, track peaks are balanced. Instruments are determined by the style rules above and stored in each score.

| Piece                   | Octave shifts (track: semitones)          |                                                                                                 Track gain delta (dB) |
| ----------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------: |
| ambient-20              | —                                         |                                                                                                            all: 5.822 |
| ambient-10              | —                                         |                                                                                                            all: 5.179 |
| ambient-13              | —                                         |                                                                                                                     — |
| ambient-14              | —                                         |                                                                                                                     — |
| ambient-05              | —                                         |                                                                                                                     — |
| ambient-19              | —                                         |                                                                                                            all: 5.027 |
| ambient-18              | —                                         |                                                                                                            all: 8.113 |
| ambient-02              | —                                         |                                                                                                                     — |
| ambient-01              | —                                         |                                                                                                            all: 3.997 |
| ambient-07              | —                                         |                                                                                                            all: 4.843 |
| ambient-16              | —                                         |                                                                                                            all: 4.303 |
| ambient-03              | —                                         |                                                                                                            all: 4.572 |
| ambient-04              | —                                         |                                                                                                            all: 6.814 |
| ambient-12              | —                                         |                                                                                                            all: 4.712 |
| ambient-17              | —                                         |                                                                                                                     — |
| baroque-10              | —                                         |                                                                                                           all: 12.965 |
| baroque-03              | —                                         |                                                                                                           all: 12.237 |
| baroque-01              | —                                         |                                                           lead: 14.945; counter: 12.601; bass: 18.4; continuo: 18.997 |
| baroque-14              | —                                         |                                                                                                           all: 18.196 |
| baroque-15              | —                                         |                                                                                                           all: 14.408 |
| baroque-17              | —                                         |                                                                                                           all: 18.478 |
| baroque-13              | —                                         |                                                                                                           all: 14.696 |
| baroque-11              | —                                         |                                                                                                           all: 17.594 |
| baroque-19              | —                                         |                                                                                                           all: 15.287 |
| baroque-02              | —                                         |                                                                                                           all: 12.008 |
| baroque-07              | —                                         |                                                                                                            all: 9.843 |
| baroque-16              | —                                         |                                                                                                           all: 14.601 |
| baroque-05              | —                                         |                                                                                                           all: 14.434 |
| baroque-04              | —                                         |                                                                                                           all: 14.286 |
| baroque-12              | —                                         |                                                                                                           all: 14.715 |
| baroque-18              | —                                         |                                                                                                            all: 9.648 |
| baroque-06              | —                                         |                                                                                                           all: 19.204 |
| baroque-20              | —                                         |                                                                                                           all: 18.069 |
| baroque-08              | —                                         |                                                                                                           all: 14.327 |
| baroque-09              | —                                         |                                                                                                            all: 5.546 |
| bossa-nova-03           | —                                         |                                                                                                            all: 7.398 |
| bossa-nova-16           | —                                         |                                                                                                           all: 10.742 |
| bossa-nova-13           | —                                         |                                                                                                           all: 12.102 |
| bossa-nova-10           | —                                         |                                                                                                            all: 8.506 |
| bossa-nova-11           | —                                         |                                                                                                            all: 6.568 |
| bossa-nova-17           | —                                         |                                                                                                           all: 10.561 |
| bossa-nova-04           | —                                         |                                                                                                           all: 11.112 |
| bossa-nova-01           | —                                         |                                                                                                           all: 11.952 |
| bossa-nova-14           | —                                         |                                                                                                            all: 9.116 |
| bossa-nova-08           | —                                         |                                                                                                            all: 9.562 |
| bossa-nova-15           | —                                         |                                                                                                            all: 8.739 |
| bossa-nova-20           | —                                         |                                                                                                           all: 10.293 |
| bossa-nova-09           | —                                         |                                                                                                           all: 11.655 |
| bossa-nova-07           | —                                         |                                                                                                            all: 7.183 |
| bossa-nova-05           | —                                         |                                                                                                           all: 12.094 |
| bossa-nova-02           | —                                         |                                                                                                            all: 9.311 |
| bossa-nova-19           | —                                         |                                                                                                           all: 11.067 |
| bossa-nova-18           | —                                         |                                                                                                            all: 9.087 |
| bossa-nova-06           | —                                         |                                                                                                              all: 7.1 |
| bossa-nova-12           | —                                         |                                                                                                            all: 9.048 |
| chillout-08             | —                                         |                                                                                                            all: 4.455 |
| chillout-10             | —                                         |                                                                                                            all: 3.891 |
| chillout-06             | —                                         |                                                                                                             all: 3.79 |
| chillout-03             | —                                         |                                                                                                            all: 3.742 |
| chillout-15             | —                                         |                                                                                                            all: 3.896 |
| chillout-09             | —                                         |                                                                                                            all: 4.167 |
| chillout-01             | —                                         |                                                                                                                     — |
| chillout-20             | —                                         |                                                                                                            all: 3.681 |
| chillout-14             | —                                         |                                                                                                            all: 5.233 |
| chillout-02             | —                                         |                                                                                                            all: 4.512 |
| chillout-18             | —                                         |                                                                                                            all: 5.871 |
| chillout-07             | —                                         |                                                                                                                     — |
| chillout-04             | —                                         |                                                                                                                     — |
| chillout-12             | —                                         |                                                                                                            all: 4.686 |
| chillout-13             | —                                         |                                                                                                            all: 4.238 |
| chillout-05             | —                                         |                                                                                                                     — |
| chillout-11             | arp: -12                                  |                                                                                                                     — |
| chillout-16             | —                                         |                                                                                                                     — |
| chillout-17             | —                                         |                                                                                                                     — |
| chillout-19             | —                                         |                                                                                                            all: 4.669 |
| cinematic-10            | —                                         |                                                                                                           all: 13.434 |
| cinematic-11            | —                                         |                                                                                                            all: 3.937 |
| cinematic-06            | —                                         |                                                                                                             all: 6.04 |
| cinematic-05            | —                                         |                                                                                                           all: 10.056 |
| cinematic-20            | answer: +12                               |                                                                                                           all: 11.709 |
| cinematic-13            | —                                         |                                                                                                           all: 11.471 |
| cinematic-17            | —                                         |                                                                                                            all: 8.331 |
| cinematic-01            | —                                         |                                                                                                            all: 7.388 |
| cinematic-09            | —                                         |                                                                                                            all: 8.891 |
| cinematic-04            | —                                         |                                                                                                                     — |
| cinematic-07            | —                                         |                                                                                                                     — |
| cinematic-18            | —                                         |                                                                                                           all: 10.657 |
| cinematic-08            | —                                         |                                                                                                            all: 8.221 |
| cinematic-02            | —                                         |                                                                                                             all: 9.49 |
| cinematic-03            | —                                         |                                                                                                            all: 7.378 |
| cinematic-16            | —                                         |                                                                                                                     — |
| cinematic-14            | —                                         |                                                                                                            all: 8.631 |
| cinematic-15            | —                                         |                                                                                                            all: 8.778 |
| cinematic-12            | —                                         |                                                                                                            all: 8.645 |
| cinematic-19            | —                                         |                                                                                                            all: 5.706 |
| east-asian-04           | —                                         |                                                                                                           all: 15.555 |
| east-asian-18           | threads: +12                              |                                                                                                           all: 12.204 |
| east-asian-12           | weave: +12                                |                                                                                                           all: 11.008 |
| east-asian-11           | —                                         |                                                                                                           all: 11.014 |
| east-asian-08           | —                                         |                                                                                                            all: 9.065 |
| east-asian-14           | —                                         |                                                                                                           all: 11.602 |
| east-asian-10           | —                                         |                                                                                                           all: 11.762 |
| east-asian-15           | —                                         |                                                                                                            all: 6.686 |
| east-asian-16           | —                                         |                                                                                                           all: 14.647 |
| east-asian-19           | —                                         |                                                                                                           all: 16.867 |
| east-asian-20           | —                                         |                                                                                                            all: 12.55 |
| east-asian-01           | —                                         |                                                                                                           all: 15.494 |
| east-asian-07           | —                                         |                                                                                                           all: 16.072 |
| east-asian-17           | —                                         |                                                                                                           all: 16.109 |
| east-asian-06           | —                                         |                                                                                                           all: 13.745 |
| east-asian-05           | —                                         |                                                                                                           all: 14.456 |
| east-asian-09           | —                                         |                                                                                                           all: 14.292 |
| east-asian-13           | —                                         |                                                                                                             all: 9.91 |
| east-asian-02           | —                                         |                                                                                                           all: 14.644 |
| east-asian-03           | —                                         |                                                                                                           all: 12.592 |
| jazz-lounge-08          | —                                         |                                                                                                            all: 6.689 |
| jazz-lounge-02          | —                                         |                                                                                                            all: 8.978 |
| jazz-lounge-14          | —                                         |                                                                                                           all: 16.235 |
| jazz-lounge-17          | —                                         |                                                                                                           all: 16.165 |
| jazz-lounge-18          | —                                         |                                                                                                            all: 8.103 |
| jazz-lounge-15          | —                                         |                                                                                                            all: 8.121 |
| jazz-lounge-05          | —                                         |                                                                                                           all: 11.372 |
| jazz-lounge-09          | —                                         |                                                                                                           all: 17.099 |
| jazz-lounge-13          | —                                         |                                                                                                           all: 10.896 |
| jazz-lounge-16          | —                                         |                                                                                                            all: 14.57 |
| jazz-lounge-03          | —                                         |                                                                                                           all: 12.162 |
| jazz-lounge-04          | —                                         |                                                                                                           all: 11.332 |
| jazz-lounge-06          | —                                         |                                                                                                            all: 9.437 |
| jazz-lounge-01          | —                                         |                                                                                                            all: 8.753 |
| jazz-lounge-20          | —                                         |                                                                                                            all: 9.585 |
| jazz-lounge-12          | —                                         |                                                                                                           all: 12.681 |
| jazz-lounge-07          | —                                         | lead: 8.52; p0: 18.155; p1: 18.816; p2: 19.642; bass: 15.22; answer: 20.399; kick: 16.912; snare: 14.984; hat: 17.892 |
| jazz-lounge-19          | —                                         |                                                                                                           all: 16.014 |
| jazz-lounge-11          | —                                         |                                                                                                            all: 8.757 |
| jazz-lounge-10          | —                                         |                                                                                                           all: 12.093 |
| light-electronic-01     | —                                         |                                                                                                                     — |
| light-electronic-16     | —                                         |                                                                                                                     — |
| light-electronic-09     | —                                         |                                                                                                                     — |
| light-electronic-18     | —                                         |                                                                                                            all: 4.601 |
| light-electronic-19     | —                                         |                                                                                                                     — |
| light-electronic-13     | —                                         |                                                                                                            all: 5.632 |
| light-electronic-06     | —                                         |                                                                                                            all: 4.198 |
| light-electronic-04     | —                                         |                                                                                                                     — |
| light-electronic-17     | —                                         |                                                                                                                     — |
| light-electronic-10     | —                                         |                                                                                                              all: 3.9 |
| light-electronic-12     | arp: -12                                  |                                                                                                            all: 5.881 |
| light-electronic-02     | —                                         |                                                                                                                     — |
| light-electronic-08     | —                                         |                                                                                                                     — |
| light-electronic-11     | arp: -12                                  |                                                                                                                     — |
| light-electronic-14     | —                                         |                                                                                                            all: 5.499 |
| light-electronic-20     | —                                         |                                                                                                                     — |
| light-electronic-15     | —                                         |                                                                                                            all: 6.201 |
| light-electronic-03     | —                                         |                                                                                                                     — |
| light-electronic-07     | —                                         |                                                                                                                     — |
| light-electronic-05     | —                                         |                                                                                                            all: 3.706 |
| lofi-09                 | —                                         |                                                                                                           all: 10.781 |
| lofi-12                 | —                                         |                                                                                                           all: 12.824 |
| lofi-19                 | —                                         |                                                                                                           all: 11.225 |
| lofi-11                 | —                                         |                                                                                                           all: 11.932 |
| lofi-14                 | —                                         |                                                                                                           all: 12.105 |
| lofi-10                 | —                                         |                                                                                                           all: 10.507 |
| lofi-06                 | —                                         |                                                                                                              all: 8.6 |
| lofi-04                 | —                                         |                                                                                                           all: 11.491 |
| lofi-20                 | —                                         |                                                                                                             all: 9.86 |
| lofi-02                 | —                                         |                                                                                                            all: 9.655 |
| lofi-05                 | —                                         |                                                                                                           all: 11.293 |
| lofi-03                 | —                                         |                                                                                                            all: 11.21 |
| lofi-01                 | —                                         |                                                                                                            all: 9.412 |
| lofi-08                 | —                                         |                                                                                                           all: 11.618 |
| lofi-15                 | —                                         |                                                                                                           all: 13.482 |
| lofi-18                 | —                                         |                                                                                                            all: 12.41 |
| lofi-16                 | —                                         |                                                                                                           all: 10.047 |
| lofi-17                 | —                                         |                                                                                                            all: 10.61 |
| lofi-13                 | —                                         |                                                                                                            all: 9.946 |
| lofi-07                 | —                                         |                                                                                                           all: 11.453 |
| meditation-03           | —                                         |                                                                                                            all: 7.334 |
| meditation-09           | —                                         |                                                                                                                     — |
| meditation-16           | —                                         |                                                                                                            all: 5.587 |
| meditation-18           | —                                         |                                                                                                            all: 4.648 |
| meditation-13           | —                                         |                                                                                                             all: 3.99 |
| meditation-04           | —                                         |                                                                                                                     — |
| meditation-05           | —                                         |                                                                                                                     — |
| meditation-15           | —                                         |                                                                                                                     — |
| meditation-02           | —                                         |                                                                                                            all: 4.481 |
| meditation-06           | —                                         |                                                                                                            all: 7.117 |
| meditation-17           | —                                         |                                                                                                            all: 6.234 |
| meditation-08           | —                                         |                                                                                                            all: 7.542 |
| meditation-10           | —                                         |                                                                                                            all: 5.672 |
| meditation-20           | —                                         |                                                                                                                     — |
| meditation-14           | —                                         |                                                                                                                     — |
| meditation-01           | —                                         |                                                                                                            all: 4.873 |
| meditation-11           | —                                         |                                                                                                            all: 6.643 |
| meditation-19           | —                                         |                                                                                                             all: 9.44 |
| meditation-12           | —                                         |                                                                                                                     — |
| meditation-07           | —                                         |                                                                                                           all: 10.806 |
| music-box-05            | —                                         |                                                                                                            all: 9.043 |
| music-box-16            | —                                         |                                                                                                            all: 7.293 |
| music-box-20            | —                                         |                                                                                                             all: 8.58 |
| music-box-13            | —                                         |                                                                                                            all: 7.838 |
| music-box-14            | —                                         |                                                                                                            all: 8.518 |
| music-box-15            | —                                         |                                                                                                            all: 8.257 |
| music-box-17            | —                                         |                                                                                                            all: 7.997 |
| music-box-01            | —                                         |                                                                                                            all: 9.354 |
| music-box-02            | —                                         |                                                                                                            all: 8.557 |
| music-box-06            | —                                         |                                                                                                           all: 11.279 |
| music-box-04            | answer: +12                               |                                                                                                           all: 12.434 |
| music-box-11            | —                                         |                                                                                                            all: 7.843 |
| music-box-12            | —                                         |                                                                                                            all: 8.069 |
| music-box-18            | —                                         |                                                                                                           all: 12.111 |
| music-box-08            | —                                         |                                                                                                            all: 11.88 |
| music-box-03            | —                                         |                                                                                                            all: 8.666 |
| music-box-07            | —                                         |                                                                                                            all: 11.78 |
| music-box-09            | —                                         |                                                                                                           all: 12.369 |
| music-box-10            | —                                         |                                                                                                           all: 12.404 |
| music-box-19            | —                                         |                                                                                                            all: 8.232 |
| neo-soul-02             | —                                         |                                                                                                            all: 9.519 |
| neo-soul-08             | —                                         |                                                                                                            all: 7.209 |
| neo-soul-01             | —                                         |                                                                                                           all: 13.219 |
| neo-soul-15             | —                                         |                                                                                                            all: 7.127 |
| neo-soul-18             | —                                         |                                                                                                           all: 10.838 |
| neo-soul-06             | —                                         |                                                                                                           all: 11.371 |
| neo-soul-05             | —                                         |                                                                                                           all: 12.675 |
| neo-soul-19             | —                                         |                                                                                                              all: 6.2 |
| neo-soul-10             | —                                         |                                                                                                           all: 12.987 |
| neo-soul-17             | —                                         |                                                                                                           all: 11.002 |
| neo-soul-04             | —                                         |                                                                                                           all: 10.354 |
| neo-soul-14             | —                                         |                                                                                                            all: 5.709 |
| neo-soul-20             | —                                         |                                                                                                           all: 10.093 |
| neo-soul-07             | —                                         |                                                                                                           all: 13.708 |
| neo-soul-11             | —                                         |                                                                                                            all: 8.879 |
| neo-soul-13             | —                                         |                                                                                                            all: 9.723 |
| neo-soul-03             | —                                         |                                                                                                            all: 7.436 |
| neo-soul-09             | —                                         |                                                                                                           all: 10.096 |
| neo-soul-12             | —                                         |                                                                                                           all: 12.647 |
| neo-soul-16             | —                                         |                                                                                                           all: 11.362 |
| pastoral-13             | —                                         |                                                                                                           all: 11.175 |
| pastoral-12             | —                                         |                                                                                                           all: 13.529 |
| pastoral-11             | —                                         |                                                                                                            all: 10.57 |
| pastoral-15             | —                                         |                                                                                                           all: 11.404 |
| pastoral-02             | —                                         |                                                                                                            all: 6.615 |
| pastoral-06             | —                                         |                                                                                                           all: 14.224 |
| pastoral-18             | —                                         |                                                                                                           all: 10.505 |
| pastoral-17             | —                                         |                                                                                                           all: 10.591 |
| pastoral-01             | —                                         |                                                                                                            all: 9.316 |
| pastoral-07             | —                                         |                                                                                                           all: 13.337 |
| pastoral-14             | —                                         |                                                                                                           all: 13.669 |
| pastoral-09             | —                                         |                                                                                                            all: 8.428 |
| pastoral-19             | —                                         |                                                                                                           all: 10.353 |
| pastoral-08             | —                                         |                                                                                                           all: 14.178 |
| pastoral-20             | —                                         |                                                                                                           all: 11.217 |
| pastoral-03             | —                                         |                                                                                                           all: 10.193 |
| pastoral-10             | —                                         |                                                                                                           all: 11.923 |
| pastoral-05             | —                                         |                                                                                                           all: 10.106 |
| pastoral-16             | —                                         |                                                                                                           all: 10.615 |
| pastoral-04             | —                                         |                                                                                                            all: 9.079 |
| solo-keys-18            | —                                         |                                                 rh: 1.078; bass: 17.921; inner: 22.612; upper: -3.127; answer: 12.993 |
| solo-keys-06            | —                                         |                                                                                                           all: 14.605 |
| solo-keys-04            | —                                         |                                                                                                             all: 13.1 |
| solo-keys-12            | —                                         |                                                                                                           all: 14.413 |
| solo-keys-19            | —                                         |                                                  rh: 8.243; bass: 17.98; inner: 26.324; upper: 25.143; answer: 28.147 |
| solo-keys-10            | —                                         |                                                                                                           all: 15.832 |
| solo-keys-13            | —                                         |                                                                                                           all: 10.455 |
| solo-keys-17            | —                                         |                                                                                                           all: 12.349 |
| solo-keys-05            | —                                         |                                              melody: 8.198; bass: 14.582; lower: 17.41; middle: 18.551; inner: 15.686 |
| solo-keys-02            | —                                         |                                             melody: 6.658; bass: 14.574; lower: 17.871; middle: 18.596; inner: 17.619 |
| solo-keys-16            | —                                         |                                                                 rh: 5.512; bass: 19.429; inner: 21.821; upper: 23.324 |
| solo-keys-01            | —                                         |                                             melody: 6.145; bass: 14.008; lower: 22.354; middle: 25.337; inner: 21.618 |
| solo-keys-07            | —                                         |                                                                                                           all: 11.864 |
| solo-keys-11            | —                                         |                                                                                                           all: 15.896 |
| solo-keys-14            | —                                         |                                                                                                           all: 10.497 |
| solo-keys-09            | —                                         |                                                                                                           all: 15.019 |
| solo-keys-15            | —                                         |                                                                                                           all: 11.124 |
| solo-keys-03            | —                                         |                                                melody: 2.31; bass: 17.412; lower: 23.22; middle: 21.73; inner: 21.473 |
| solo-keys-20            | —                                         |                                                                                                           all: 13.055 |
| solo-keys-08            | reply: +12                                |                                                                                                           all: 12.326 |
| corporate-08            | —                                         |                                                                                                           all: 12.476 |
| corporate-09            | —                                         |                                                                                                           all: 10.341 |
| corporate-06            | —                                         |                                                                                                           all: 14.629 |
| corporate-15            | —                                         |                                                                                                            all: 9.655 |
| corporate-20            | —                                         |                                                                                                           all: 12.437 |
| corporate-04            | —                                         |                                                                                                           all: 10.924 |
| corporate-19            | —                                         |                                                                                                           all: 11.503 |
| corporate-12            | —                                         |                                                                                                            all: 9.533 |
| corporate-05            | —                                         |                                                                                                            all: 9.673 |
| corporate-18            | —                                         |                                                                                                           all: 10.834 |
| corporate-03            | —                                         |                                                                                                            all: 7.542 |
| corporate-07            | —                                         |                                                                                                             all: 14.2 |
| corporate-10            | —                                         |                                                                                                            all: 9.841 |
| corporate-13            | —                                         |                                                                                                            all: 9.332 |
| corporate-01            | —                                         |                                                                                                           all: 10.619 |
| corporate-02            | —                                         |                                                                                                           all: 12.868 |
| corporate-11            | —                                         |                                                                                                            all: 13.74 |
| corporate-16            | —                                         |                                                                                                             all: 7.46 |
| corporate-14            | —                                         |                                                                                                            all: 8.515 |
| corporate-17            | —                                         |                                                                                                           all: 12.047 |
| warm-acoustic-01        | —                                         |                                                                                                           all: 10.712 |
| warm-acoustic-08        | —                                         |                                                                                                           all: 12.842 |
| warm-acoustic-11        | —                                         |                                                                                                           all: 11.784 |
| warm-acoustic-16        | —                                         |                                                                                                            all: 9.156 |
| warm-acoustic-02        | —                                         |                                                                                                           all: 12.556 |
| warm-acoustic-20        | —                                         |                                                                                                             all: 8.18 |
| warm-acoustic-06        | —                                         |                                                                                                             all: 11.9 |
| warm-acoustic-03        | —                                         |                                                                                                            all: 13.86 |
| warm-acoustic-18        | —                                         |                                                                                                               all: 11 |
| warm-acoustic-10        | —                                         |                                                                                                            all: 8.709 |
| warm-acoustic-07        | —                                         |                                                                                                           all: 12.935 |
| warm-acoustic-13        | —                                         |                                                                                                           all: 11.185 |
| warm-acoustic-19        | —                                         |                                                                                                           all: 12.107 |
| warm-acoustic-12        | —                                         |                                                                                                            all: 9.871 |
| warm-acoustic-15        | —                                         |                                                                                                            all: 5.529 |
| warm-acoustic-17        | —                                         |                                                                                                           all: 10.812 |
| warm-acoustic-14        | —                                         |                                                                                                           all: 10.224 |
| warm-acoustic-05        | —                                         |                                                                                                            all: 8.599 |
| warm-acoustic-09        | —                                         |                                                                                                           all: 11.084 |
| warm-acoustic-04        | —                                         |                                                                                                           all: 11.415 |
| chiptune-14             | —                                         |                                                                                                                     — |
| chiptune-03             | bass: +12                                 |                                                                                                                     — |
| chiptune-02             | —                                         |                                                                                                                     — |
| chiptune-09             | —                                         |                                                                                                                     — |
| chiptune-17             | —                                         |                                                                                                                     — |
| chiptune-13             | —                                         |                                                                                                                     — |
| chiptune-20             | —                                         |                                                                                                                     — |
| chiptune-08             | —                                         |                                                                                                                     — |
| chiptune-05             | bass: +12                                 |                                                                                                                     — |
| chiptune-19             | —                                         |                                                                                                                     — |
| chiptune-10             | —                                         |                                                                                                                     — |
| funk-03                 | —                                         |                                                                                                            all: 8.058 |
| funk-10                 | —                                         |                                                                                                            all: 8.049 |
| funk-12                 | —                                         |                                                                                                            all: 7.402 |
| funk-04                 | —                                         |                                                                                                            all: 7.873 |
| funk-01                 | —                                         |                                                                                                            all: 9.137 |
| funk-08                 | —                                         |                                                                                                            all: 8.868 |
| funk-17                 | —                                         |                                                                                                            all: 6.252 |
| funk-16                 | —                                         |                                                                                                            all: 8.061 |
| funk-11                 | —                                         |                                                                                                            all: 6.234 |
| funk-02                 | —                                         |                                                                                                            all: 8.397 |
| funk-15                 | —                                         |                                                                                                            all: 5.209 |
| funk-09                 | —                                         |                                                                                                           all: 10.355 |
| funk-20                 | —                                         |                                                                                                            all: 8.444 |
| funk-13                 | —                                         |                                                                                                            all: 6.688 |
| funk-19                 | —                                         |                                                                                                              all: 6.3 |
| funk-14                 | —                                         |                                                                                                             all: 7.49 |
| funk-18                 | —                                         |                                                                                                            all: 9.587 |
| funk-06                 | —                                         |                                                                                                             all: 9.18 |
| funk-07                 | —                                         |                                                                                                            all: 11.49 |
| funk-05                 | —                                         |                                                                                                            all: 9.692 |
| gospel-organ-05         | —                                         |                                                                                                           all: 11.391 |
| gospel-organ-17         | —                                         |                                                                                                            all: 8.996 |
| gospel-organ-01         | —                                         |                                                                                                           all: 17.962 |
| gospel-organ-03         | —                                         |                                                                                                            all: 6.637 |
| gospel-organ-12         | —                                         |                                                                                                            all: 7.004 |
| gospel-organ-20         | —                                         |                                                                                                            all: 7.419 |
| gospel-organ-09         | —                                         |                                                                                                           all: 12.026 |
| gospel-organ-11         | —                                         |                                                                                                           all: 13.443 |
| gospel-organ-07         | —                                         |                                                                                                           all: 15.117 |
| gospel-organ-15         | —                                         |                                                                                                           all: 10.333 |
| gospel-organ-04         | —                                         |                                                                                                           all: 11.143 |
| gospel-organ-08         | —                                         |                                                                                                           all: 16.153 |
| gospel-organ-18         | —                                         |                                                                                                            all: 6.229 |
| gospel-organ-13         | —                                         |                                                                                                            all: 8.818 |
| gospel-organ-02         | —                                         |                                                                                                            all: 8.238 |
| gospel-organ-10         | —                                         |                                                                                                            all: 9.701 |
| gospel-organ-14         | —                                         |                                                                                                              all: 9.8 |
| gospel-organ-19         | —                                         |                                                                                                             all: 9.41 |
| gospel-organ-06         | —                                         |                                                                                                           all: 13.732 |
| gospel-organ-16         | —                                         |                                                                                                           all: 12.676 |
| holiday-20              | —                                         |                                                                                                            all: 7.352 |
| holiday-04              | —                                         |                                                                                                            all: 6.144 |
| holiday-15              | —                                         |                                                                                                            all: 7.541 |
| holiday-08              | —                                         |                                                                                                            all: 8.874 |
| holiday-16              | —                                         |                                                                                                           all: 12.333 |
| holiday-12              | —                                         |                                                                                                            all: 8.046 |
| holiday-19              | —                                         |                                                                                                            all: 5.565 |
| holiday-01              | —                                         |                                                                                                           all: 12.175 |
| holiday-10              | lace: +12                                 |                                                                                                           all: 11.971 |
| holiday-18              | —                                         |                                                                                                            all: 11.35 |
| holiday-13              | —                                         |                                                                                                           all: 10.056 |
| holiday-09              | —                                         |                                                                                                           all: 13.678 |
| holiday-03              | —                                         |                                                                                                           all: 11.214 |
| holiday-07              | —                                         |                                                                                                           all: 13.533 |
| holiday-06              | —                                         |                                                                                                           all: 11.334 |
| holiday-14              | —                                         |                                                                                                           all: 12.867 |
| holiday-02              | —                                         |                                                                                                            all: 7.551 |
| holiday-05              | —                                         |                                                                                                           all: 10.652 |
| holiday-11              | —                                         |                                                                                                             all: 8.47 |
| holiday-17              | —                                         |                                                                                                            all: 6.971 |
| house-18                | —                                         |                                                                                                            all: 3.967 |
| house-01                | —                                         |                                                                                                                     — |
| house-09                | —                                         |                                                                                                                     — |
| house-12                | —                                         |                                                                                                                     — |
| house-03                | —                                         |                                                                                                                     — |
| house-08                | —                                         |                                                                                                                     — |
| house-02                | —                                         |                                                                                                                     — |
| house-19                | —                                         |                                                                                                                     — |
| house-17                | —                                         |                                                                                                                     — |
| house-07                | —                                         |                                                                                                                     — |
| house-13                | —                                         |                                                                                                                     — |
| house-04                | —                                         |                                                                                                                     — |
| house-10                | —                                         |                                                                                                                     — |
| house-06                | —                                         |                                                                                                                     — |
| house-20                | —                                         |                                                                                                            all: 4.515 |
| house-16                | —                                         |                                                                                                                     — |
| house-15                | —                                         |                                                                                                                     — |
| house-11                | —                                         |                                                                                                                     — |
| house-05                | —                                         |                                                                                                                     — |
| house-14                | —                                         |                                                                                                                     — |
| reggae-11               | —                                         |                                                                                                           all: 12.069 |
| reggae-20               | —                                         |                                                                                                           all: 11.805 |
| reggae-08               | —                                         |                                                                                                           all: 10.098 |
| reggae-01               | —                                         |                                                                                                            all: 6.385 |
| reggae-05               | —                                         |                                                                                                            all: 6.134 |
| reggae-13               | spark: -12                                |                                                                                                            all: 9.434 |
| reggae-16               | —                                         |                                                                                                           all: 11.692 |
| reggae-04               | answer: -12                               |                                                                                                            all: 7.397 |
| reggae-06               | —                                         |                                                                                                             all: 7.26 |
| reggae-03               | —                                         |                                                                                                            all: 7.368 |
| reggae-14               | —                                         |                                                                                                           all: 10.987 |
| reggae-10               | —                                         |                                                                                                            all: 7.928 |
| reggae-07               | —                                         |                                                                                                            all: 6.848 |
| reggae-09               | —                                         |                                                                                                            all: 9.701 |
| reggae-02               | —                                         |                                                                                                            all: 9.237 |
| reggae-18               | —                                         |                                                                                                           all: 10.544 |
| reggae-15               | —                                         |                                                                                                            all: 7.672 |
| reggae-12               | —                                         |                                                                                                            all: 8.682 |
| reggae-17               | —                                         |                                                                                                           all: 12.074 |
| reggae-19               | —                                         |                                                                                                           all: 14.657 |
| suspense-19             | bass: +12                                 |                                                                                                            all: 9.121 |
| suspense-18             | —                                         |                                                                                                           all: 12.838 |
| suspense-04             | —                                         |                                                                                                           all: 11.352 |
| suspense-12             | —                                         |                                                                                                            all: 6.401 |
| suspense-15             | —                                         |                                                                                                            all: 9.644 |
| suspense-02             | —                                         |                                                                                                            all: 7.382 |
| suspense-03             | —                                         |                                                                                                            all: 11.22 |
| suspense-06             | —                                         |                                                                                                            all: 6.496 |
| suspense-09             | —                                         |                                                                                                            all: 8.762 |
| suspense-01             | —                                         |                                                                                                            all: 9.958 |
| suspense-05             | —                                         |                                                                                                            all: 7.822 |
| suspense-17             | —                                         |                                                                                                           all: 10.049 |
| suspense-14             | —                                         |                                                                                                           all: 11.629 |
| suspense-08             | —                                         |                                                                                                            all: 4.949 |
| suspense-07             | —                                         |                                                                                                           all: 12.415 |
| suspense-16             | —                                         |                                                                                                            all: 7.337 |
| suspense-10             | —                                         |                                                                                                            all: 9.141 |
| suspense-20             | —                                         |                                                                                                            all: 8.901 |
| suspense-11             | —                                         |                                                                                                            all: 8.471 |
| suspense-13             | —                                         |                                                                                                            all: 5.839 |
| synthwave-02            | —                                         |                                                                                                                     — |
| synthwave-05            | —                                         |                                                                                                                     — |
| synthwave-01            | —                                         |                                                                                                                     — |
| synthwave-11            | —                                         |                                                                                                                     — |
| synthwave-19            | —                                         |                                                                                                                     — |
| synthwave-15            | arp: -12                                  |                                                                                                                     — |
| synthwave-07            | —                                         |                                                                                                                     — |
| synthwave-06            | —                                         |                                                                                                                     — |
| synthwave-20            | —                                         |                                                                                                                     — |
| synthwave-17            | —                                         |                                                                                                                     — |
| synthwave-08            | —                                         |                                                                                                                     — |
| synthwave-04            | —                                         |                                                                                                                     — |
| synthwave-12            | —                                         |                                                                                                                     — |
| synthwave-10            | —                                         |                                                                                                                     — |
| synthwave-14            | arp: -12                                  |                                                                                                                     — |
| synthwave-09            | —                                         |                                                                                                                     — |
| synthwave-16            | —                                         |                                                                                                                     — |
| synthwave-03            | —                                         |                                                                                                                     — |
| synthwave-13            | arp: -12                                  |                                                                                                                     — |
| synthwave-18            | —                                         |                                                                                                                     — |
| game-battle-08          | —                                         |                                                                                                                     — |
| game-battle-05          | —                                         |                                                                                                                     — |
| game-battle-02          | —                                         |                                                                                                                     — |
| game-battle-07          | —                                         |                                                                                                                     — |
| game-battle-06          | —                                         |                                                                                                                     — |
| game-battle-01          | —                                         |                                                                                                                     — |
| game-battle-10          | —                                         |                                                                                                                     — |
| game-battle-04          | —                                         |                                                                                                                     — |
| game-battle-09          | —                                         |                                                                                                                     — |
| game-battle-03          | —                                         |                                                                                                                     — |
| game-puzzle-09          | —                                         |                                                                                                                     — |
| game-puzzle-07          | —                                         |                                                                                                                     — |
| game-puzzle-03          | —                                         |                                                                                                            all: 5.495 |
| game-puzzle-06          | —                                         |                                                                                                            all: 4.436 |
| game-puzzle-04          | —                                         |                                                                                                            all: 4.418 |
| game-puzzle-01          | —                                         |                                                                                                                     — |
| game-puzzle-05          | —                                         |                                                                                                            all: 4.012 |
| game-puzzle-02          | —                                         |                                                                                                                     — |
| game-puzzle-08          | —                                         |                                                                                                                     — |
| game-puzzle-10          | —                                         |                                                                                                                     — |
| game-cozy-06            | —                                         |                                                                                                            all: 9.054 |
| game-cozy-02            | —                                         |                                                                                                            all: 7.074 |
| game-cozy-08            | —                                         |                                                                                                            all: 8.788 |
| game-cozy-01            | —                                         |                                                                                                           all: 11.332 |
| game-cozy-07            | —                                         |                                                                                                           all: 13.235 |
| game-cozy-04            | —                                         |                                                                                                            all: 7.789 |
| game-cozy-10            | —                                         |                                                                                                           all: 14.113 |
| game-cozy-09            | —                                         |                                                                                                           all: 12.032 |
| game-cozy-05            | —                                         |                                                                                                            all: 6.894 |
| game-cozy-03            | —                                         |                                                                                                            all: 9.585 |
| game-adventure-06       | —                                         |                                                                                                            all: 7.049 |
| game-adventure-02       | —                                         |                                                                                                            all: 9.265 |
| game-adventure-08       | —                                         |                                                                                                            all: 5.546 |
| game-adventure-05       | —                                         |                                                                                                            all: 8.169 |
| game-adventure-04       | —                                         |                                                                                                            all: 10.22 |
| game-adventure-07       | —                                         |                                                                                                           all: 12.249 |
| game-adventure-01       | —                                         |                                                                                                            all: 5.785 |
| game-adventure-09       | —                                         |                                                                                                              all: 9.5 |
| game-adventure-03       | —                                         |                                                                                                            all: 9.247 |
| game-adventure-10       | —                                         |                                                                                                           all: 10.431 |
| game-jingles-03         | —                                         |                                                                                                             all: 7.31 |
| game-jingles-09         | —                                         |                                                                                                            all: 8.822 |
| game-jingles-04         | —                                         |                                                                                                                     — |
| game-jingles-07         | —                                         |                                                                                                             all: 7.81 |
| game-jingles-05         | —                                         |                                                                                                             all: 4.72 |
| game-jingles-10         | —                                         |                                                                                                                     — |
| game-jingles-01         | —                                         |                                                                                                                     — |
| game-jingles-08         | —                                         |                                                                                                                     — |
| game-jingles-06         | —                                         |                                                                                                            all: 6.326 |
| game-jingles-02         | —                                         |                                                                                                            all: 7.111 |
| game-menu-04            | —                                         |                                                                                                            all: 5.639 |
| game-menu-02            | —                                         |                                                                                                            all: 4.117 |
| game-menu-09            | —                                         |                                                                                                                     — |
| game-menu-01            | —                                         |                                                                                                            all: 3.643 |
| game-menu-06            | —                                         |                                                                                                            all: 5.045 |
| game-menu-10            | —                                         |                                                                                                                     — |
| game-menu-05            | —                                         |                                                                                                                     — |
| game-menu-03            | —                                         |                                                                                                                     — |
| game-menu-08            | —                                         |                                                                                                                     — |
| game-menu-07            | —                                         |                                                                                                                     — |
| cantopop-03             | —                                         |                                                                                                           all: 16.289 |
| cantopop-08             | —                                         |                                                                                                           all: 11.695 |
| cantopop-06             | —                                         |                                                                                                            all: 7.421 |
| cantopop-10             | —                                         |                                                                                                            all: 4.698 |
| cantopop-02             | —                                         |                                                                                                           all: 11.997 |
| cantopop-07             | —                                         |                                                                                                           all: 13.083 |
| cantopop-05             | —                                         |                                                                                                           all: 12.392 |
| cantopop-09             | —                                         |                                                                                                            all: 13.39 |
| cantopop-04             | —                                         |                                                                                                             all: 4.39 |
| cantopop-01             | —                                         |                                                                                                           all: 11.567 |
| chinese-festive-02      | —                                         |                                                                                                           all: 12.064 |
| chinese-festive-05      | —                                         |                                                                                                            all: 9.687 |
| chinese-festive-08      | —                                         |                                                                                                           all: 13.226 |
| chinese-festive-06      | —                                         |                                                                                                           all: 13.471 |
| chinese-festive-01      | —                                         |                                                                                                            all: 8.977 |
| chinese-festive-04      | —                                         |                                                                                                           all: 11.214 |
| chinese-festive-09      | —                                         |                                                                                                           all: 11.061 |
| chinese-festive-10      | —                                         |                                                                                                           all: 14.636 |
| chinese-festive-03      | —                                         |                                                                                                           all: 10.687 |
| chinese-festive-07      | —                                         |                                                                                                           all: 11.138 |
| chinese-jiangnan-09     | —                                         |                                                                                                           all: 12.773 |
| chinese-jiangnan-10     | —                                         |                                                                                                           all: 11.262 |
| chinese-jiangnan-03     | reed: +12                                 |                                                                                                           all: 12.182 |
| chinese-jiangnan-01     | —                                         |                                                                                                            all: 9.724 |
| chinese-jiangnan-04     | lead: +12                                 |                                                                                                            all: 7.109 |
| chinese-jiangnan-07     | dizi: +12                                 |                                                                                                            all: 10.83 |
| chinese-jiangnan-06     | —                                         |                                                                                                            all: 8.898 |
| chinese-jiangnan-05     | silk: +12                                 |                                                                                                           all: 13.412 |
| chinese-jiangnan-02     | lead: -12                                 |                                                                                                           all: 11.133 |
| chinese-jiangnan-08     | dizi: +12                                 |                                                                                                           all: 10.543 |
| j-pop-anime-04          | —                                         |                                                                                                           all: 11.176 |
| j-pop-anime-07          | —                                         |                                                                                                            all: 7.091 |
| j-pop-anime-10          | —                                         |                                                                                                            all: 7.326 |
| j-pop-anime-01          | —                                         |                                                                                                             all: 9.23 |
| j-pop-anime-03          | —                                         |                                                                                                            all: 11.54 |
| j-pop-anime-02          | —                                         |                                                                                                            all: 8.859 |
| j-pop-anime-08          | lead: -12                                 |                                                                                                            all: 5.451 |
| j-pop-anime-05          | —                                         |                                                                                                            all: 7.188 |
| j-pop-anime-06          | —                                         |                                                                                                            all: 5.706 |
| j-pop-anime-09          | —                                         |                                                                                                           all: 10.472 |
| japanese-city-pop-02    | —                                         |                                                                                                            all: 9.497 |
| japanese-city-pop-05    | —                                         |                                                                                                             all: 9.92 |
| japanese-city-pop-03    | —                                         |                                                                                                            all: 7.999 |
| japanese-city-pop-01    | —                                         |                                                                                                            all: 7.818 |
| japanese-city-pop-07    | —                                         |                                                                                                            all: 8.301 |
| japanese-city-pop-04    | —                                         |                                                                                                            all: 9.583 |
| japanese-city-pop-09    | —                                         |                                                                                                            all: 9.143 |
| japanese-city-pop-08    | —                                         |                                                                                                            all: 8.879 |
| japanese-city-pop-06    | —                                         |                                                                                                           all: 11.988 |
| japanese-city-pop-10    | —                                         |                                                                                                           all: 10.477 |
| japanese-traditional-06 | —                                         |                                                                                                           all: 11.136 |
| japanese-traditional-04 | —                                         |                                                                                                           all: 16.226 |
| japanese-traditional-10 | strings: +12                              |                                                                                                           all: 11.629 |
| japanese-traditional-05 | —                                         |                                                                                                           all: 12.938 |
| japanese-traditional-07 | strings: +12                              |                                                                                                           all: 10.054 |
| japanese-traditional-01 | —                                         |                                                                                                           all: 12.451 |
| japanese-traditional-09 | strings: +12                              |                                                                                                           all: 12.448 |
| japanese-traditional-03 | —                                         |                                                                                                            all: 14.92 |
| japanese-traditional-02 | koto: +12                                 |                                                                                                           all: 10.476 |
| japanese-traditional-08 | —                                         |                                                                                                           all: 11.999 |
| k-pop-01                | —                                         |                                                                                                                     — |
| k-pop-06                | —                                         |                                                                                                                     — |
| k-pop-10                | —                                         |                                                                                                            all: 3.744 |
| k-pop-02                | —                                         |                                                                                                            all: 5.197 |
| k-pop-07                | —                                         |                                                                                                             all: 4.41 |
| k-pop-03                | pluck: -12                                |                                                                                                                     — |
| k-pop-08                | —                                         |                                                                                                                     — |
| k-pop-09                | —                                         |                                                                                                                     — |
| k-pop-05                | pluck: -12                                |                                                                                                                     — |
| k-pop-04                | pluck: -12                                |                                                                                                                     — |
| korean-traditional-05   | —                                         |                                                                                                                     — |
| korean-traditional-10   | —                                         |                                                                                                           all: 13.763 |
| korean-traditional-01   | —                                         |                                                                                                            all: 7.739 |
| korean-traditional-09   | —                                         |                                                                                                           all: 12.362 |
| korean-traditional-02   | —                                         |                                                                                                            all: 6.748 |
| korean-traditional-07   | —                                         |                                                                                                            all: 9.474 |
| korean-traditional-03   | —                                         |                                                                                                            all: 9.392 |
| korean-traditional-08   | —                                         |                                                                                                           all: 11.418 |
| korean-traditional-06   | —                                         |                                                                                                            all: 9.389 |
| korean-traditional-04   | —                                         |                                                                                                            all: 7.733 |
| c-pop-06                | —                                         |                                                                                                           all: 12.829 |
| c-pop-08                | —                                         |                                                                                                           all: 14.117 |
| c-pop-07                | —                                         |                                                                                                           all: 15.277 |
| c-pop-09                | —                                         |                                                                                                           all: 12.425 |
| c-pop-02                | —                                         |                                                                                                           all: 10.134 |
| c-pop-05                | fill: -12                                 |                                                                                                           all: 13.628 |
| c-pop-03                | —                                         |                                                                                                            all: 9.502 |
| c-pop-04                | —                                         |                                                                                                           all: 10.234 |
| c-pop-01                | —                                         |                                                                                                           all: 13.266 |
| c-pop-10                | —                                         |                                                                                                           all: 12.278 |
| okinawan-04             | —                                         |                                                                                                             all: 9.87 |
| okinawan-02             | lead: -12                                 |                                                                                                            all: 8.106 |
| okinawan-08             | —                                         |                                                                                                            all: 6.106 |
| okinawan-06             | —                                         |                                                                                                            all: 6.688 |
| okinawan-05             | —                                         |                                                                                                           all: 10.003 |
| okinawan-01             | —                                         |                                                                                                            all: 8.668 |
| okinawan-07             | —                                         |                                                                                                            all: 8.344 |
| okinawan-09             | arp: +12                                  |                                                                                                            all: 8.038 |
| okinawan-03             | —                                         |                                                                                                            all: 8.211 |
| okinawan-10             | —                                         |                                                                                                            all: 7.432 |
| mongolian-steppe-05     | —                                         |                                                                                                           all: 14.464 |
| mongolian-steppe-04     | —                                         |                                                                                                            all: 6.999 |
| mongolian-steppe-08     | —                                         |                                                                                                           all: 14.504 |
| mongolian-steppe-06     | —                                         |                                                                                                           all: 12.126 |
| mongolian-steppe-01     | —                                         |                                                                                                           all: 10.056 |
| mongolian-steppe-03     | —                                         |                                                                                                            all: 13.21 |
| mongolian-steppe-09     | —                                         |                                                                                                           all: 12.084 |
| mongolian-steppe-10     | drone: +12                                |                                                                                                                     — |
| mongolian-steppe-02     | —                                         |                                                                                                            all: 8.988 |
| mongolian-steppe-07     | drone: +12                                |                                                                                                           all: 14.337 |
| bhangra-04              | riff: -12                                 |                                                                                                           all: 12.038 |
| bhangra-08              | call: -12                                 |                                                                                                            all: 6.058 |
| bhangra-02              | riff: -12                                 |                                                                                                           all: 12.374 |
| bhangra-05              | riff: -12                                 |                                                                                                           all: 10.291 |
| bhangra-09              | tumbi: -12                                |                                                                                                            all: 6.442 |
| bhangra-03              | riff: -12                                 |                                                                                                           all: 10.524 |
| bhangra-01              | —                                         |                                                                                                            all: 7.854 |
| bhangra-07              | tumbi: -12                                |                                                                                                            all: 7.629 |
| bhangra-06              | tumbi: -12                                |                                                                                                            all: 8.522 |
| bhangra-10              | tumbi: -12                                |                                                                                                            all: 8.246 |
| bollywood-09            | —                                         |                                                                                                            all: 5.995 |
| bollywood-10            | —                                         |                                                                                                            all: 9.202 |
| bollywood-01            | —                                         |                                                                                                            all: 8.814 |
| bollywood-08            | —                                         |                                                                                                            all: 9.441 |
| bollywood-02            | —                                         |                                                                                                           all: 12.327 |
| bollywood-07            | —                                         |                                                                                                           all: 12.699 |
| bollywood-03            | —                                         |                                                                                                            all: 8.457 |
| bollywood-04            | —                                         |                                                                                                            all: 12.13 |
| bollywood-06            | —                                         |                                                                                                           all: 11.295 |
| bollywood-05            | pluck: +12                                |                                                                                                           all: 12.953 |
| indian-classical-07     | drone: +12                                |                                                                                                            all: 7.141 |
| indian-classical-01     | —                                         |                                                                                                            all: 8.469 |
| indian-classical-03     | —                                         |                                                                                                            all: 4.347 |
| indian-classical-06     | lead: -12; drone: +12                     |                                                                                                                     — |
| indian-classical-02     | sa: +12                                   |                                                                                                                     — |
| indian-classical-09     | drone: +12                                |                                                                                                            all: 4.463 |
| indian-classical-04     | —                                         |                                                                                                            all: 8.099 |
| indian-classical-08     | drone: +12                                |                                                                                                            all: 4.341 |
| indian-classical-05     | sa: +12                                   |                                                                                                            all: 8.697 |
| indian-classical-10     | drone: +12                                |                                                                                                            all: 6.083 |
| gamelan-09              | —                                         |                                                                                                           all: 10.997 |
| gamelan-08              | —                                         |                                                                                                           all: 10.329 |
| gamelan-02              | —                                         |                                                                                                           all: 14.225 |
| gamelan-06              | —                                         |                                                                                                           all: 11.146 |
| gamelan-04              | —                                         |                                                                                                            all: 8.941 |
| gamelan-05              | —                                         |                                                                                                           all: 14.228 |
| gamelan-03              | —                                         |                                                                                                           all: 13.744 |
| gamelan-07              | —                                         |                                                                                                           all: 10.815 |
| gamelan-10              | —                                         |                                                                                                            all: 7.181 |
| gamelan-01              | —                                         |                                                                                                           all: 12.682 |
| thai-southeast-asian-07 | —                                         |                                                                                                            all: 9.606 |
| thai-southeast-asian-09 | —                                         |                                                                                                            all: 8.154 |
| thai-southeast-asian-02 | —                                         |                                                                                                            all: 7.465 |
| thai-southeast-asian-06 | —                                         |                                                                                                            all: 6.854 |
| thai-southeast-asian-01 | —                                         |                                                                                                           all: 11.027 |
| thai-southeast-asian-05 | —                                         |                                                                                                           all: 11.041 |
| thai-southeast-asian-10 | —                                         |                                                                                                            all: 9.722 |
| thai-southeast-asian-03 | —                                         |                                                                                                           all: 10.088 |
| thai-southeast-asian-08 | —                                         |                                                                                                            all: 6.107 |
| thai-southeast-asian-04 | —                                         |                                                                                                            all: 8.258 |
| vietnamese-07           | —                                         |                                                                                                            all: 9.034 |
| vietnamese-10           | —                                         |                                                                                                            all: 6.246 |
| vietnamese-05           | —                                         |                                                                                                            all: 10.44 |
| vietnamese-08           | —                                         |                                                                                                           all: 11.576 |
| vietnamese-04           | —                                         |                                                                                                            all: 9.529 |
| vietnamese-03           | —                                         |                                                                                                            all: 9.472 |
| vietnamese-01           | —                                         |                                                                                                             all: 6.57 |
| vietnamese-06           | —                                         |                                                                                                            all: 7.138 |
| vietnamese-09           | —                                         |                                                                                                            all: 8.519 |
| vietnamese-02           | —                                         |                                                                                                            all: 8.203 |
| arabic-07               | qanun: -12                                |                                                                                                            all: 8.773 |
| arabic-03               | —                                         |                                                                                                           all: 10.189 |
| arabic-10               | qanun: -12                                |                                                                                                           all: 14.313 |
| arabic-08               | oud: -12; qanun: -12                      |                                                                                                            all: 8.182 |
| arabic-01               | lead: -12; q: -12                         |                                                                                                            all: 8.837 |
| arabic-09               | qanun: -12                                |                                                                                                             all: 8.58 |
| arabic-04               | lead: -12                                 |                                                                                                            all: 8.052 |
| arabic-06               | oud: -12; qanun: -12                      |                                                                                                            all: 8.439 |
| arabic-05               | reed: +12; oud: -12; q: -12               |                                                                                                            all: 9.129 |
| arabic-02               | q: -12                                    |                                                                                                            all: 9.208 |
| persian-03              | —                                         |                                                                                                            all: 5.895 |
| persian-01              | santur: -12                               |                                                                                                           all: 12.401 |
| persian-06              | lead: -12                                 |                                                                                                            all: 9.655 |
| persian-05              | —                                         |                                                                                                           all: 10.231 |
| persian-04              | —                                         |                                                                                                           all: 15.591 |
| persian-10              | —                                         |                                                                                                           all: 14.862 |
| persian-09              | reply: -12                                |                                                                                                            all: 10.25 |
| persian-08              | —                                         |                                                                                                            all: 14.08 |
| persian-07              | —                                         |                                                                                                            all: 7.176 |
| persian-02              | —                                         |                                                                                                            all: 9.541 |
| turkish-07              | saz: -12                                  |                                                                                                              all: 8.3 |
| turkish-02              | —                                         |                                                                                                           all: 10.468 |
| turkish-05              | —                                         |                                                                                                           all: 12.884 |
| turkish-04              | —                                         |                                                                                                           all: 11.008 |
| turkish-09              | saz: -12                                  |                                                                                                            all: 9.508 |
| turkish-08              | —                                         |                                                                                                            all: 9.459 |
| turkish-10              | —                                         |                                                                                                           all: 13.087 |
| turkish-06              | saz: -12                                  |                                                                                                            all: 9.434 |
| turkish-03              | saz: -24                                  |                                                                                                            all: 6.926 |
| turkish-01              | saz: -12                                  |                                                                                                            all: 7.541 |
| balkan-08               | —                                         |                                                                                                           all: 17.045 |
| balkan-10               | —                                         |                                                                                                           all: 11.071 |
| balkan-07               | —                                         |                                                                                                            all: 7.464 |
| balkan-09               | —                                         |                                                                                                           all: 10.182 |
| balkan-02               | —                                         |                                                                                                            all: 18.36 |
| balkan-04               | —                                         |                                                                                                             all: 15.3 |
| balkan-03               | —                                         |                                                                                                           all: 10.887 |
| balkan-05               | —                                         |                                                                                                           all: 12.888 |
| balkan-01               | —                                         |                                                                                                            all: 9.614 |
| balkan-06               | —                                         |                                                                                                           all: 10.494 |
| celtic-09               | —                                         |                                                                                                             all: 8.35 |
| celtic-02               | —                                         |                                                                                                           all: 10.241 |
| celtic-08               | —                                         |                                                                                                           all: 10.033 |
| celtic-10               | drone: +24                                |                                                                                                           all: 10.313 |
| celtic-05               | lead: +12                                 |                                                                                                            all: 8.688 |
| celtic-06               | drone: +24                                |                                                                                                            all: 6.528 |
| celtic-04               | fiddle: +12                               |                                                                                                            all: 8.935 |
| celtic-01               | —                                         |                                                                                                           all: 12.279 |
| celtic-07               | —                                         |                                                                                                            all: 8.622 |
| celtic-03               | —                                         |                                                                                                            all: 8.608 |
| flamenco-01             | —                                         |                                                                                                           all: 12.484 |
| flamenco-03             | —                                         |                                                                                                           all: 13.918 |
| flamenco-07             | —                                         |                                                                                                           all: 13.401 |
| flamenco-08             | —                                         |                                                                                                           all: 14.164 |
| flamenco-06             | —                                         |                                                                                                           all: 14.371 |
| flamenco-05             | —                                         |                                                                                                           all: 11.419 |
| flamenco-02             | —                                         |                                                                                                           all: 10.649 |
| flamenco-09             | —                                         |                                                                                                           all: 11.899 |
| flamenco-04             | —                                         |                                                                                                           all: 11.201 |
| flamenco-10             | —                                         |                                                                                                             all: 8.74 |
| french-musette-08       | —                                         |                                                                                                           all: 11.397 |
| french-musette-01       | —                                         |                                                                                                            all: 6.948 |
| french-musette-05       | —                                         |                                                                                                           all: 12.265 |
| french-musette-02       | —                                         |                                                                                                            all: 10.74 |
| french-musette-04       | —                                         |                                                                                                            all: 7.912 |
| french-musette-07       | —                                         |                                                                                                           all: 12.099 |
| french-musette-10       | —                                         |                                                                                                           all: 11.216 |
| french-musette-06       | —                                         |                                                                                                           all: 10.445 |
| french-musette-09       | —                                         |                                                                                                            all: 9.037 |
| french-musette-03       | —                                         |                                                                                                            all: 7.811 |
| german-oompah-08        | —                                         |                                                                                                           all: 10.458 |
| german-oompah-02        | —                                         |                                                                                                            all: 7.718 |
| german-oompah-10        | —                                         |                                                                                                           all: 11.253 |
| german-oompah-01        | —                                         |                                                                                                           all: 10.006 |
| german-oompah-06        | —                                         |                                                                                                           all: 10.969 |
| german-oompah-03        | —                                         |                                                                                                           all: 10.956 |
| german-oompah-09        | —                                         |                                                                                                           all: 15.111 |
| german-oompah-05        | —                                         |                                                                                                           all: 10.588 |
| german-oompah-04        | —                                         |                                                                                                            all: 8.753 |
| german-oompah-07        | —                                         |                                                                                                           all: 13.464 |
| greek-06                | —                                         |                                                                                                            all: 12.19 |
| greek-01                | —                                         |                                                                                                           all: 12.734 |
| greek-08                | —                                         |                                                                                                           all: 12.089 |
| greek-03                | —                                         |                                                                                                           all: 11.039 |
| greek-07                | —                                         |                                                                                                           all: 13.836 |
| greek-05                | —                                         |                                                                                                            all: 9.455 |
| greek-02                | —                                         |                                                                                                           all: 12.455 |
| greek-09                | —                                         |                                                                                                           all: 12.098 |
| greek-04                | —                                         |                                                                                                            all: 11.02 |
| greek-10                | —                                         |                                                                                                            all: 9.944 |
| irish-folk-03           | —                                         |                                                                                                           all: 10.559 |
| irish-folk-10           | —                                         |                                                                                                            all: 7.788 |
| irish-folk-08           | —                                         |                                                                                                            all: 7.635 |
| irish-folk-09           | —                                         |                                                                                                            all: 9.993 |
| irish-folk-07           | —                                         |                                                                                                            all: 9.525 |
| irish-folk-01           | —                                         |                                                                                                           all: 12.073 |
| irish-folk-05           | —                                         |                                                                                                           all: 12.265 |
| irish-folk-02           | —                                         |                                                                                                            all: 7.156 |
| irish-folk-04           | —                                         |                                                                                                            all: 7.536 |
| irish-folk-06           | —                                         |                                                                                                             all: 8.54 |
| italian-tarantella-02   | —                                         |                                                                                                           all: 12.103 |
| italian-tarantella-07   | weave: +12                                |                                                                                                           all: 10.888 |
| italian-tarantella-10   | weave: +12                                |                                                                                                           all: 13.729 |
| italian-tarantella-04   | strings: +12                              |                                                                                                           all: 10.501 |
| italian-tarantella-09   | weave: +12                                |                                                                                                           all: 10.281 |
| italian-tarantella-05   | strings: +12                              |                                                                                                            all: 8.146 |
| italian-tarantella-03   | strings: +12                              |                                                                                                            all: 9.147 |
| italian-tarantella-01   | strings: +12                              |                                                                                                           all: 10.939 |
| italian-tarantella-08   | weave: +12                                |                                                                                                           all: 11.465 |
| italian-tarantella-06   | weave: +12                                |                                                                                                           all: 12.341 |
| klezmer-03              | —                                         |                                                                                                           all: 11.691 |
| klezmer-08              | —                                         |                                                                                                           all: 13.021 |
| klezmer-09              | —                                         |                                                                                                            all: 9.566 |
| klezmer-02              | —                                         |                                                                                                           all: 14.492 |
| klezmer-05              | —                                         |                                                                                                           all: 11.587 |
| klezmer-06              | —                                         |                                                                                                            all: 9.106 |
| klezmer-07              | —                                         |                                                                                                            all: 8.294 |
| klezmer-04              | —                                         |                                                                                                            all: 9.774 |
| klezmer-10              | —                                         |                                                                                                            all: 9.211 |
| klezmer-01              | —                                         |                                                                                                           all: 11.892 |
| nordic-folk-01          | —                                         |                                                                                                            all: 8.809 |
| nordic-folk-06          | —                                         |                                                                                                            all: 7.197 |
| nordic-folk-03          | —                                         |                                                                                                           all: 11.167 |
| nordic-folk-07          | —                                         |                                                                                                           all: 16.312 |
| nordic-folk-09          | —                                         |                                                                                                            all: 9.227 |
| nordic-folk-08          | —                                         |                                                                                                            all: 14.83 |
| nordic-folk-02          | —                                         |                                                                                                           all: 12.911 |
| nordic-folk-05          | —                                         |                                                                                                           all: 11.609 |
| nordic-folk-04          | —                                         |                                                                                                           all: 11.836 |
| nordic-folk-10          | —                                         |                                                                                                           all: 10.409 |
| polka-waltz-04          | —                                         |                                                                                                                     — |
| polka-waltz-05          | —                                         |                                                                                                           all: 10.117 |
| polka-waltz-08          | —                                         |                                                                                                           all: 15.237 |
| polka-waltz-01          | —                                         |                                                                                                           all: 10.886 |
| polka-waltz-06          | —                                         |                                                                                                            all: 8.574 |
| polka-waltz-03          | —                                         |                                                                                                           all: 10.452 |
| polka-waltz-07          | —                                         |                                                                                                            all: 9.319 |
| polka-waltz-09          | —                                         |                                                                                                            all: 7.922 |
| polka-waltz-10          | —                                         |                                                                                                           all: 11.296 |
| polka-waltz-02          | —                                         |                                                                                                           all: 12.432 |
| fado-02                 | lace: -12                                 |                                                                                                           all: 13.103 |
| fado-06                 | —                                         |                                                                                                           all: 12.416 |
| fado-04                 | —                                         |                                                                                                           all: 13.323 |
| fado-05                 | lace: -12                                 |                                                                                                           all: 12.696 |
| fado-07                 | —                                         |                                                                                                           all: 13.057 |
| fado-08                 | —                                         |                                                                                                           all: 11.616 |
| fado-10                 | —                                         |                                                                                                           all: 14.618 |
| fado-01                 | —                                         |                                                                                                           all: 10.689 |
| fado-03                 | —                                         |                                                                                                           all: 11.081 |
| fado-09                 | —                                         |                                                                                                            all: 5.608 |
| slavic-folk-06          | —                                         |                                                                                                           all: 12.624 |
| slavic-folk-08          | —                                         |                                                                                                            all: 9.434 |
| slavic-folk-03          | —                                         |                                                                                                            all: 9.554 |
| slavic-folk-10          | —                                         |                                                                                                           all: 12.737 |
| slavic-folk-09          | —                                         |                                                                                                           all: 10.984 |
| slavic-folk-01          | —                                         |                                                                                                           all: 10.634 |
| slavic-folk-05          | —                                         |                                                                                                           all: 13.154 |
| slavic-folk-02          | —                                         |                                                                                                           all: 12.279 |
| slavic-folk-04          | —                                         |                                                                                                           all: 10.169 |
| slavic-folk-07          | —                                         |                                                                                                           all: 11.074 |
| afrobeat-05             | —                                         |                                                                                                            all: 8.193 |
| afrobeat-06             | —                                         |                                                                                                            all: 7.392 |
| afrobeat-10             | —                                         |                                                                                                            all: 9.677 |
| afrobeat-04             | —                                         |                                                                                                            all: 8.255 |
| afrobeat-01             | —                                         |                                                                                                            all: 9.015 |
| afrobeat-09             | —                                         |                                                                                                            all: 9.028 |
| afrobeat-02             | —                                         |                                                                                                            all: 8.991 |
| afrobeat-07             | —                                         |                                                                                                           all: 11.816 |
| afrobeat-08             | —                                         |                                                                                                            all: 6.097 |
| afrobeat-03             | —                                         |                                                                                                           all: 10.166 |
| desert-blues-05         | —                                         |                                                                                                            all: 5.119 |
| desert-blues-06         | —                                         |                                                                                                            all: 8.232 |
| desert-blues-01         | lead: -12                                 |                                                                                                            all: 3.776 |
| desert-blues-08         | —                                         |                                                                                                           all: 12.303 |
| desert-blues-02         | —                                         |                                                                                                            all: 9.215 |
| desert-blues-10         | —                                         |                                                                                                            all: 7.347 |
| desert-blues-09         | —                                         |                                                                                                            all: 9.309 |
| desert-blues-03         | —                                         |                                                                                                            all: 7.987 |
| desert-blues-07         | lead: -12                                 |                                                                                                            all: 7.936 |
| desert-blues-04         | —                                         |                                                                                                            all: 9.587 |
| ethiopian-10            | —                                         |                                                                                                            all: 9.782 |
| ethiopian-05            | —                                         |                                                                                                            all: 7.922 |
| ethiopian-02            | —                                         |                                                                                                            all: 8.781 |
| ethiopian-07            | —                                         |                                                                                                           all: 10.279 |
| ethiopian-03            | —                                         |                                                                                                            all: 9.634 |
| ethiopian-06            | —                                         |                                                                                                           all: 10.512 |
| ethiopian-01            | —                                         |                                                                                                            all: 9.241 |
| ethiopian-08            | —                                         |                                                                                                            all: 9.129 |
| ethiopian-09            | —                                         |                                                                                                            all: 6.571 |
| ethiopian-04            | —                                         |                                                                                                           all: 11.452 |
| highlife-08             | —                                         |                                                                                                           all: 10.876 |
| highlife-03             | —                                         |                                                                                                           all: 13.409 |
| highlife-10             | —                                         |                                                                                                           all: 11.886 |
| highlife-05             | —                                         |                                                                                                            all: 12.65 |
| highlife-04             | —                                         |                                                                                                            all: 5.544 |
| highlife-07             | —                                         |                                                                                                           all: 10.611 |
| highlife-02             | —                                         |                                                                                                           all: 12.205 |
| highlife-09             | —                                         |                                                                                                            all: 9.978 |
| highlife-01             | —                                         |                                                                                                           all: 10.396 |
| highlife-06             | —                                         |                                                                                                             all: 5.59 |
| mbira-01                | —                                         |                                                                                                           all: 10.439 |
| mbira-06                | —                                         |                                                                                                           all: 10.018 |
| mbira-04                | —                                         |                                                                                                            all: 6.322 |
| mbira-05                | —                                         |                                                                                                           all: 11.246 |
| mbira-02                | —                                         |                                                                                                           all: 10.485 |
| mbira-08                | —                                         |                                                                                                            all: 9.624 |
| mbira-10                | —                                         |                                                                                                            all: 9.898 |
| mbira-09                | —                                         |                                                                                                           all: 13.003 |
| mbira-03                | —                                         |                                                                                                            all: 7.686 |
| mbira-07                | —                                         |                                                                                                           all: 12.111 |
| south-african-01        | —                                         |                                                                                                            all: 9.831 |
| south-african-10        | —                                         |                                                                                                           all: 10.085 |
| south-african-03        | —                                         |                                                                                                           all: 10.638 |
| south-african-08        | —                                         |                                                                                                           all: 10.742 |
| south-african-05        | —                                         |                                                                                                           all: 11.856 |
| south-african-09        | —                                         |                                                                                                            all: 11.39 |
| south-african-04        | —                                         |                                                                                                            all: 7.172 |
| south-african-06        | —                                         |                                                                                                           all: 10.859 |
| south-african-07        | —                                         |                                                                                                           all: 11.565 |
| south-african-02        | —                                         |                                                                                                            all: 9.216 |
| kora-west-africa-04     | reply: -12                                |                                                                                                            all: 9.416 |
| kora-west-africa-10     | answer: -12                               |                                                                                                            all: 7.668 |
| kora-west-africa-03     | kora: +12                                 |                                                                                                            all: 9.384 |
| kora-west-africa-09     | kora: +12                                 |                                                                                                            all: 9.919 |
| kora-west-africa-08     | kora: +12                                 |                                                                                                            all: 6.352 |
| kora-west-africa-05     | kora: +12                                 |                                                                                                            all: 7.229 |
| kora-west-africa-01     | lead: -12; kora: +12                      |                                                                                                            all: 7.734 |
| kora-west-africa-07     | kora: +12                                 |                                                                                                           all: 10.541 |
| kora-west-africa-02     | reply: -12                                |                                                                                                            all: 7.906 |
| kora-west-africa-06     | lead: -12; kora: +12                      |                                                                                                            all: 7.122 |
| andean-08               | str0: +12; str1: +12; str2: +12; arp: +12 |                                                                                                           all: 13.561 |
| andean-03               | s1: +12; s2: +12; s3: +12                 |                                                                                                           all: 11.455 |
| andean-04               | s1: +12; s2: +12; s3: +12                 |                                                                                                           all: 12.541 |
| andean-01               | s1: +12; s2: +12                          |                                                                                                            all: 9.587 |
| andean-05               | s1: +12; s2: +12; s3: +12                 |                                                                                                           all: 11.485 |
| andean-02               | s1: +12; s2: +12; s3: +12                 |                                                                                                           all: 11.956 |
| andean-09               | str0: +12; str1: +12; str2: +12; arp: +12 |                                                                                                           all: 10.668 |
| andean-06               | str0: +12; str1: +12; str2: +12; arp: +12 |                                                                                                             all: 8.77 |
| andean-07               | str0: +12; str1: +12; str2: +12; arp: +12 |                                                                                                             all: 9.82 |
| andean-10               | str0: +12; str1: +12; str2: +12; arp: +12 |                                                                                                           all: 14.222 |
| tango-09                | bass: +12                                 |                                                                                                            all: 7.754 |
| tango-05                | —                                         |                                                                                                            all: 5.818 |
| tango-03                | —                                         |                                                                                                           all: 12.544 |
| tango-02                | —                                         |                                                                                                           all: 12.057 |
| tango-06                | bass: +12                                 |                                                                                                            all: 5.552 |
| tango-01                | —                                         |                                                                                                            all: 5.526 |
| tango-04                | —                                         |                                                                                                            all: 6.199 |
| tango-08                | —                                         |                                                                                                            all: 8.805 |
| tango-07                | bass: +12                                 |                                                                                                           all: 11.452 |
| tango-10                | bass: +12                                 |                                                                                                            all: 9.223 |
| samba-08                | —                                         |                                                                                                           all: 11.234 |
| samba-02                | —                                         |                                                                                                            all: 8.051 |
| samba-07                | —                                         |                                                                                                           all: 12.731 |
| samba-01                | —                                         |                                                                                                           all: 11.498 |
| samba-03                | —                                         |                                                                                                            all: 7.109 |
| samba-04                | —                                         |                                                                                                           all: 10.234 |
| samba-06                | —                                         |                                                                                                           all: 12.753 |
| samba-10                | —                                         |                                                                                                           all: 12.265 |
| samba-05                | —                                         |                                                                                                            all: 9.883 |
| samba-09                | —                                         |                                                                                                             all: 7.54 |
| caribbean-02            | —                                         |                                                                                                            all: 5.151 |
| caribbean-10            | —                                         |                                                                                                            all: 7.986 |
| caribbean-05            | —                                         |                                                                                                            all: 7.074 |
| caribbean-06            | —                                         |                                                                                                            all: 5.762 |
| caribbean-08            | —                                         |                                                                                                            all: 5.245 |
| caribbean-09            | —                                         |                                                                                                            all: 8.886 |
| caribbean-04            | —                                         |                                                                                                            all: 6.772 |
| caribbean-01            | —                                         |                                                                                                            all: 7.086 |
| caribbean-03            | —                                         |                                                                                                             all: 9.66 |
| caribbean-07            | —                                         |                                                                                                             all: 9.78 |
| cuban-salsa-06          | —                                         |                                                                                                            all: 9.276 |
| cuban-salsa-05          | —                                         |                                                                                                           all: 13.088 |
| cuban-salsa-03          | —                                         |                                                                                                           all: 10.058 |
| cuban-salsa-01          | —                                         |                                                                                                           all: 11.321 |
| cuban-salsa-10          | —                                         |                                                                                                           all: 11.857 |
| cuban-salsa-02          | —                                         |                                                                                                           all: 12.125 |
| cuban-salsa-09          | —                                         |                                                                                                           all: 12.507 |
| cuban-salsa-04          | —                                         |                                                                                                           all: 13.194 |
| cuban-salsa-07          | —                                         |                                                                                                            all: 9.067 |
| cuban-salsa-08          | —                                         |                                                                                                            all: 8.389 |
| cumbia-07               | —                                         |                                                                                                           all: 10.177 |
| cumbia-03               | —                                         |                                                                                                           all: 11.103 |
| cumbia-01               | —                                         |                                                                                                           all: 12.048 |
| cumbia-06               | —                                         |                                                                                                           all: 13.788 |
| cumbia-04               | —                                         |                                                                                                           all: 11.636 |
| cumbia-05               | —                                         |                                                                                                           all: 10.957 |
| cumbia-10               | —                                         |                                                                                                           all: 11.048 |
| cumbia-09               | —                                         |                                                                                                           all: 12.516 |
| cumbia-02               | —                                         |                                                                                                           all: 12.394 |
| cumbia-08               | —                                         |                                                                                                           all: 13.018 |
| dancehall-10            | —                                         |                                                                                                                     — |
| dancehall-09            | —                                         |                                                                                                                     — |
| dancehall-08            | —                                         |                                                                                                                     — |
| dancehall-03            | —                                         |                                                                                                                     — |
| dancehall-06            | —                                         |                                                                                                                     — |
| dancehall-04            | —                                         |                                                                                                                     — |
| dancehall-01            | —                                         |                                                                                                                     — |
| dancehall-05            | —                                         |                                                                                                                     — |
| dancehall-07            | —                                         |                                                                                                                     — |
| dancehall-02            | —                                         |                                                                                                                     — |
| mariachi-04             | bass: +12                                 |                                                                                                            all: 7.065 |
| mariachi-07             | —                                         |                                                                                                            all: 9.127 |
| mariachi-08             | —                                         |                                                                                                           all: 13.024 |
| mariachi-10             | —                                         |                                                                                                           all: 10.773 |
| mariachi-05             | —                                         |                                                                                                            all: 9.654 |
| mariachi-09             | —                                         |                                                                                                           all: 12.315 |
| mariachi-02             | —                                         |                                                                                                           all: 10.352 |
| mariachi-06             | —                                         |                                                                                                           all: 14.479 |
| mariachi-03             | —                                         |                                                                                                           all: 11.763 |
| mariachi-01             | bass: +12                                 |                                                                                                            all: 9.516 |
| reggaeton-01            | —                                         |                                                                                                             all: 5.09 |
| reggaeton-08            | —                                         |                                                                                                                     — |
| reggaeton-06            | —                                         |                                                                                                                     — |
| reggaeton-05            | —                                         |                                                                                                             all: 4.87 |
| reggaeton-09            | —                                         |                                                                                                                     — |
| reggaeton-07            | —                                         |                                                                                                                     — |
| reggaeton-02            | —                                         |                                                                                                            all: 5.262 |
| reggaeton-03            | —                                         |                                                                                                                     — |
| reggaeton-04            | —                                         |                                                                                                            all: 4.753 |
| reggaeton-10            | —                                         |                                                                                                                     — |
| blues-07                | —                                         |                                                                                                           all: 11.905 |
| blues-06                | —                                         |                                                                                                            all: 8.866 |
| blues-02                | —                                         |                                                                                                           all: 12.871 |
| blues-01                | —                                         |                                                                                                            all: 9.614 |
| blues-04                | —                                         |                                                                                                            all: 17.91 |
| blues-08                | —                                         |                                                                                                            all: 8.278 |
| blues-03                | —                                         |                                                                                                            all: 9.443 |
| blues-09                | —                                         |                                                                                                           all: 11.523 |
| blues-10                | —                                         |                                                                                                            all: 9.058 |
| blues-05                | —                                         |                                                                                                           all: 11.793 |
| cajun-zydeco-01         | —                                         |                                                                                                            all: 7.535 |
| cajun-zydeco-08         | —                                         |                                                                                                           all: 10.847 |
| cajun-zydeco-10         | —                                         |                                                                                                            all: 9.946 |
| cajun-zydeco-04         | —                                         |                                                                                                            all: 9.809 |
| cajun-zydeco-06         | —                                         |                                                                                                            all: 12.81 |
| cajun-zydeco-07         | —                                         |                                                                                                            all: 9.576 |
| cajun-zydeco-03         | —                                         |                                                                                                            all: 8.599 |
| cajun-zydeco-02         | —                                         |                                                                                                            all: 9.708 |
| cajun-zydeco-09         | —                                         |                                                                                                           all: 10.323 |
| cajun-zydeco-05         | —                                         |                                                                                                            all: 6.745 |
| country-bluegrass-01    | —                                         |                                                                                                           all: 10.456 |
| country-bluegrass-02    | —                                         |                                                                                                            all: 8.833 |
| country-bluegrass-03    | roll: +12                                 |                                                                                                           all: 12.082 |
| country-bluegrass-09    | —                                         |                                                                                                           all: 12.367 |
| country-bluegrass-05    | —                                         |                                                                                                           all: 13.269 |
| country-bluegrass-10    | —                                         |                                                                                                           all: 10.356 |
| country-bluegrass-06    | —                                         |                                                                                                            all: 10.69 |
| country-bluegrass-04    | bass: +12                                 |                                                                                                           all: 10.176 |
| country-bluegrass-08    | —                                         |                                                                                                            all: 9.156 |
| country-bluegrass-07    | —                                         |                                                                                                           all: 12.207 |
| hip-hop-02              | —                                         |                                                                                                            all: 5.246 |
| hip-hop-09              | —                                         |                                                                                                            all: 6.653 |
| hip-hop-05              | —                                         |                                                                                                            all: 4.967 |
| hip-hop-10              | —                                         |                                                                                                            all: 8.467 |
| hip-hop-04              | —                                         |                                                                                                            all: 4.516 |
| hip-hop-07              | —                                         |                                                                                                             all: 6.08 |
| hip-hop-01              | —                                         |                                                                                                            all: 4.869 |
| hip-hop-03              | —                                         |                                                                                                             all: 6.08 |
| hip-hop-06              | —                                         |                                                                                                            all: 7.008 |
| hip-hop-08              | —                                         |                                                                                                            all: 4.302 |
| swing-big-band-01       | —                                         |                                                                                                           all: 11.185 |
| swing-big-band-10       | —                                         |                                                                                                           all: 13.355 |
| swing-big-band-05       | —                                         |                                                                                                           all: 10.819 |
| swing-big-band-08       | —                                         |                                                                                                           all: 12.849 |
| swing-big-band-07       | —                                         |                                                                                                           all: 12.307 |
| swing-big-band-09       | —                                         |                                                                                                           all: 12.921 |
| swing-big-band-02       | —                                         |                                                                                                            all: 14.11 |
| swing-big-band-06       | —                                         |                                                                                                            all: 8.495 |
| swing-big-band-04       | —                                         |                                                                                                           all: 12.455 |
| swing-big-band-03       | —                                         |                                                                                                           all: 12.534 |
| hawaiian-07             | —                                         |                                                                                                           all: 11.551 |
| hawaiian-03             | strum1: +12                               |                                                                                                           all: 12.965 |
| hawaiian-04             | strum1: +12                               |                                                                                                           all: 13.652 |
| hawaiian-01             | strum1: +12                               |                                                                                                           all: 14.748 |
| hawaiian-02             | strum1: +12                               |                                                                                                           all: 11.009 |
| hawaiian-06             | —                                         |                                                                                                           all: 11.552 |
| hawaiian-08             | —                                         |                                                                                                           all: 12.301 |
| hawaiian-09             | —                                         |                                                                                                           all: 12.984 |
| hawaiian-05             | strum1: +12                               |                                                                                                           all: 12.466 |
| hawaiian-10             | —                                         |                                                                                                           all: 12.441 |
| tropical-house-08       | —                                         |                                                                                                                     — |
| tropical-house-03       | —                                         |                                                                                                                     — |
| tropical-house-02       | —                                         |                                                                                                                     — |
| tropical-house-01       | —                                         |                                                                                                                     — |
| tropical-house-07       | —                                         |                                                                                                                     — |
| tropical-house-06       | —                                         |                                                                                                                     — |
| tropical-house-04       | —                                         |                                                                                                                     — |
| tropical-house-10       | —                                         |                                                                                                                     — |
| tropical-house-05       | —                                         |                                                                                                                     — |
| tropical-house-09       | —                                         |                                                                                                                     — |

## Validation

- Music-core: 1,030 tests passed; music-library: 45 tests passed, including the full
  1,100-score catalogue/range and polyphony/idiom sweeps. The retained-reason test also
  checks actual ambient and chiptune pieces. Fifteen existing core timing cases passed
  in isolation after load-related failures (intermittent); thresholds were unchanged.
- Both packages pass typecheck and lint. The production build and browser graph/budget
  checks pass (81.4 KiB Brotli initial JavaScript). The final served music files were
  refreshed after rendering. All three music-library Chromium tests pass.
- All eight real MP3 previews pass codec, sample-rate, stereo-channel and duration checks;
  the eighth uses a track that was actually an auto violin pad in the fixed v1 baseline.
- Touched music code and documentation contain no Chinese prose or comments.
