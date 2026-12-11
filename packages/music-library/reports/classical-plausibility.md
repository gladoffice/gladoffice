<!-- SPDX-License-Identifier: Apache-2.0 -->

# Plausibility check of the single-source pieces

`scripts/plausibility.ts` (docs/spec/music-library.md, AI-transcribed pieces) run on the 402 single-source bulk pieces (2026-12-11): 62 have high-weight flags, listed below with the flagged bars by rule. No note was changed; a flag is a hint for print reading, not a finding (digital encodings are not AI readings, and real music trips these rules too).

| piece                                      | high-weight flags | rules and bars                                                                              |
| ------------------------------------------ | ----------------- | ------------------------------------------------------------------------------------------- |
| `classical-albeniz-asturias`               | 1                 | accidental-clash: 82                                                                        |
| `classical-alkan-prelude-op31-24`          | 2                 | octave-outlier: 63, 64                                                                      |
| `classical-bach-christmas-oratorio-62`     | 1                 | accidental-clash: 52                                                                        |
| `classical-bach-english-suite-2-allemande` | 4                 | accidental-clash: 13, 25, 37, 49                                                            |
| `classical-bach-english-suite-4-menuet`    | 2                 | accidental-clash: 66, 74                                                                    |
| `classical-bach-english-suite-4-prelude`   | 1                 | accidental-clash: 64                                                                        |
| `classical-bach-french-suite-1-allemande`  | 2                 | tie-pitch: 15, 16                                                                           |
| `classical-bach-french-suite-1-menuet`     | 1                 | accidental-clash: 6                                                                         |
| `classical-bach-magnificat-quia-respexit`  | 1                 | accidental-clash: 5                                                                         |
| `classical-bach-partita-1-praeludium`      | 1                 | tie-pitch: 14                                                                               |
| `classical-bach-partita-3-allemande`       | 2                 | accidental-clash: 24, 32                                                                    |
| `classical-bach-partita-3-courante`        | 3                 | tie-pitch: 21, 58                                                                           |
| `classical-bach-partita-4-menuet`          | 2                 | tie-pitch: 29, 49                                                                           |
| `classical-bach-toccata-bwv914-fugue`      | 4                 | tie-pitch: 71                                                                               |
| `classical-bach-wtc1-fugue-16`             | 1                 | tie-pitch: 30                                                                               |
| `classical-bach-wtc1-prelude-12`           | 1                 | accidental-clash: 5                                                                         |
| `classical-bach-wtc2-fugue-23`             | 1                 | accidental-clash: 85                                                                        |
| `classical-bach-wtc2-fugue-8`              | 1                 | accidental-clash: 11                                                                        |
| `classical-bach-wtc2-prelude-18`           | 10                | accidental-clash: 2, 4, 17, 26, 28, 41, 66, 92                                              |
| `classical-bizet-ouvre-ton-coeur`          | 24                | accidental-clash: 6, 7, 12, 13, 18, 19, 24, 25 … (12)                                       |
| `classical-brahms-ballade-op10-2`          | 1                 | accidental-clash: 147                                                                       |
| `classical-brahms-intermezzo-op116-2`      | 12                | tie-pitch: 4, 13, 46, 49, 51, 52, 53, 59 … (12)                                             |
| `classical-brahms-intermezzo-op116-4`      | 7                 | octave-outlier: 60; tie-pitch: 1, 5, 15, 19, 33, 57                                         |
| `classical-chopin-etude-op10-11`           | 6                 | accidental-clash: 3, 7, 11, 15, 35, 39                                                      |
| `classical-chopin-etude-op25-2`            | 1                 | octave-outlier: 54                                                                          |
| `classical-chopin-mazurka-op30-4`          | 2                 | accidental-clash: 131, 132                                                                  |
| `classical-chopin-prelude-op28-19`         | 2                 | octave-outlier: 48, 61                                                                      |
| `classical-chopin-prelude-op45`            | 1                 | accidental-clash: 63                                                                        |
| `classical-debussy-la-plus-que-lente`      | 4                 | accidental-clash: 84, 138; tie-pitch: 140, 142                                              |
| `classical-debussy-minstrels`              | 5                 | accidental-clash: 40, 42, 43, 76                                                            |
| `classical-duparc-chanson-triste`          | 5                 | octave-outlier: 20; tie-pitch: 36                                                           |
| `classical-field-nocturne-1`               | 6                 | octave-outlier: 10, 14, 31, 51, 55; tie-pitch: 20                                           |
| `classical-handel-fugue-hwv609`            | 1                 | accidental-clash: 31                                                                        |
| `classical-joplin-search-light-rag`        | 1                 | accidental-clash: 53                                                                        |
| `classical-liszt-gnomenreigen`             | 5                 | accidental-clash: 1, 2, 37, 38, 128                                                         |
| `classical-liszt-transcendental-etude-2`   | 15                | accidental-clash: 15, 72, 93, 94, 95, 96, 97, 98 … (10)                                     |
| `classical-mahler-ich-bin-der-welt`        | 2                 | octave-outlier: 43, 44                                                                      |
| `classical-matos-rodriguez-la-cumparsita`  | 2                 | accidental-clash: 21, 22                                                                    |
| `classical-mozart-andante-k1a`             | 1                 | accidental-clash: 8                                                                         |
| `classical-mozart-minuet-k94`              | 1                 | octave-outlier: 23                                                                          |
| `classical-paganini-caprice-10`            | 2                 | octave-outlier: 33, 67                                                                      |
| `classical-paganini-caprice-11`            | 18                | accidental-clash: 12, 13; octave-outlier: 57, 58, 68, 75, 76, 77, 78, 84 … (10)             |
| `classical-paganini-caprice-16`            | 20                | octave-outlier: 7, 8, 24, 25, 26, 49, 50                                                    |
| `classical-paganini-caprice-19`            | 3                 | octave-outlier: 28, 32, 40                                                                  |
| `classical-paganini-caprice-2`             | 179               | octave-outlier: 5, 6, 7, 8, 9, 14, 17, 18 … (32)                                            |
| `classical-paganini-caprice-3`             | 4                 | octave-outlier: 56                                                                          |
| `classical-paganini-caprice-8`             | 1                 | octave-outlier: 6                                                                           |
| `classical-prokofiev-visions-fugitives-10` | 5                 | accidental-clash: 20, 28, 33, 37; octave-outlier: 25                                        |
| `classical-rachmaninoff-prelude-op23-6`    | 1                 | tie-pitch: 4                                                                                |
| `classical-ravel-prelude-m65`              | 2                 | accidental-clash: 16, 18                                                                    |
| `classical-scarlatti-sonata-k138`          | 6                 | accidental-clash: 3, 5, 81, 85, 87, 89                                                      |
| `classical-scarlatti-sonata-k158`          | 4                 | tie-pitch: 86, 91                                                                           |
| `classical-scarlatti-sonata-k159`          | 7                 | accidental-clash: 28, 30, 32, 34; tie-pitch: 39                                             |
| `classical-scarlatti-sonata-k160`          | 1                 | tie-pitch: 24                                                                               |
| `classical-scarlatti-sonata-k213`          | 9                 | accidental-clash: 3, 5, 7, 8, 26, 32, 38, 39 … (9)                                          |
| `classical-scarlatti-sonata-k34`           | 2                 | accidental-clash: 12, 27                                                                    |
| `classical-schubert-piano-trio-2-ii`       | 5                 | octave-outlier: 65, 66, 154, 156, 157                                                       |
| `classical-scriabin-etude-op8-12`          | 3                 | octave-outlier: 13, 14, 15                                                                  |
| `classical-sor-study-op6-1`                | 2                 | accidental-clash: 14, 21                                                                    |
| `classical-tosti-sogno`                    | 5                 | tie-pitch: 14, 21, 23, 27, 45                                                               |
| `classical-tosti-vorrei-morire`            | 16                | octave-outlier: 28, 29, 30, 31, 36, 37, 38, 70 … (15); tie-pitch: 29                        |
| `classical-weber-perpetuum-mobile`         | 34                | accidental-clash: 12, 17, 18, 79, 82; octave-outlier: 29, 33, 34, 35, 43, 44, 57, 89 … (10) |
