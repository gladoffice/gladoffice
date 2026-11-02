<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music library track names after re-orchestration

Renamed 2026-11-02 (owner decision of the same day) with `bun scripts/track-names.ts --write`;
rules in docs/spec/music-library.md → Track names after re-orchestration. A track whose name
mentions an instrument or sound its preset is not gets a short name the editor translates.
Only names changed: notes, instruments and mix are as they were. A name marked as an
approximation ("sitar-like") and a regional instrument the registry lacks played by its
stand-in (a bodhrán on a cajón, a bouzouki on a mandolin) fit and keep their names.

1151 tracks renamed in 687 pieces.

| Piece                   | Track       | Old name                          | New name       | Preset        | Words the preset does not play |
| ----------------------- | ----------- | --------------------------------- | -------------- | ------------- | ------------------------------ |
| afrobeat-01             | kick        | Kick                              | Congas         | congas        | kick                           |
| afrobeat-01             | snare       | Snare                             | Djembe         | djembe        | snare                          |
| afrobeat-01             | hat         | Hat                               | Shaker         | shaker        | hat                            |
| afrobeat-02             | lead        | Soft mallet bell                  | Marimba        | marimba       | bell                           |
| afrobeat-02             | keys        | Muted electric piano              | Piano 1        | piano         | electric piano                 |
| afrobeat-02             | counter     | Airy organ answer                 | Piano 2        | piano         | organ                          |
| afrobeat-02             | kick        | Kick                              | Congas         | congas        | kick                           |
| afrobeat-02             | snare       | Snare                             | Djembe         | djembe        | snare                          |
| afrobeat-02             | hat         | Hat                               | Shaker         | shaker        | hat                            |
| afrobeat-03             | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| afrobeat-03             | bell        | Distant bell responses            | Marimba        | marimba       | bell                           |
| afrobeat-03             | kick        | Kick                              | Congas         | congas        | kick                           |
| afrobeat-03             | snare       | Snare                             | Djembe         | djembe        | snare                          |
| afrobeat-03             | hat         | Hat                               | Shaker         | shaker        | hat                            |
| afrobeat-04             | kick        | Kick                              | Congas         | congas        | kick                           |
| afrobeat-04             | snare       | Snare                             | Djembe         | djembe        | snare                          |
| afrobeat-04             | hat         | Hat                               | Shaker         | shaker        | hat                            |
| afrobeat-05             | lead        | Rounded flute organ               | Flute          | flute         | flute organ                    |
| afrobeat-05             | bell        | Small bell replies                | Marimba        | marimba       | bell                           |
| afrobeat-05             | kick        | Kick                              | Congas         | congas        | kick                           |
| afrobeat-05             | snare       | Snare                             | Djembe         | djembe        | snare                          |
| afrobeat-05             | hat         | Hat                               | Shaker         | shaker        | hat                            |
| afrobeat-06             | kick        | kick                              | Congas         | congas        | kick                           |
| afrobeat-06             | snare       | snare                             | Djembe         | djembe        | snare                          |
| afrobeat-06             | hat         | hat                               | Shaker         | shaker        | hat                            |
| afrobeat-07             | kick        | kick                              | Congas         | congas        | kick                           |
| afrobeat-07             | snare       | snare                             | Djembe         | djembe        | snare                          |
| afrobeat-07             | hat         | hat                               | Shaker         | shaker        | hat                            |
| afrobeat-08             | guitar      | guitar                            | Piano          | piano         | guitar                         |
| afrobeat-08             | kick        | kick                              | Congas         | congas        | kick                           |
| afrobeat-08             | snare       | snare                             | Djembe         | djembe        | snare                          |
| afrobeat-08             | hat         | hat                               | Shaker         | shaker        | hat                            |
| afrobeat-09             | kick        | kick                              | Congas         | congas        | kick                           |
| afrobeat-09             | snare       | snare                             | Djembe         | djembe        | snare                          |
| afrobeat-09             | hat         | hat                               | Shaker         | shaker        | hat                            |
| afrobeat-10             | kick        | kick                              | Congas         | congas        | kick                           |
| afrobeat-10             | snare       | snare                             | Djembe         | djembe        | snare                          |
| afrobeat-10             | hat         | hat                               | Shaker         | shaker        | hat                            |
| ambient-04              | lead        | Air through a reed                | Choir          | choir         | reed                           |
| ambient-07              | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| ambient-07              | answer      | Air organ                         | Choir          | choir         | organ                          |
| ambient-10              | stitches    | Electric piano stitches           | Piano          | piano         | electric piano                 |
| ambient-12              | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| ambient-18              | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| ambient-20              | lead        | Small flute organ                 | Flute          | flute         | flute organ                    |
| andean-03               | lead        | Hollow pipe melody                | Piano          | piano         | pipe                           |
| andean-04               | lead        | Soft wooden tines                 | Piano          | piano         | tines                          |
| andean-04               | bass        | Low string foundation             | Bass           | fingerBass    | string                         |
| andean-06               | answer      | Lower pipe answer                 | Piano          | piano         | pipe                           |
| andean-09               | lead        | Low flute-register organ          | Flute          | flute         | flute-register organ           |
| andean-10               | lead        | Soft tuned wooden bell            | Marimba        | marimba       | bell                           |
| arabic-03               | lead        | Soft struck pluck — lead          | Piano          | piano         | pluck                          |
| arabic-03               | oud         | Oud — conversational fills        | Harp           | harp          | oud                            |
| arabic-05               | reed        | Reed — calling voice              | Violin         | violin        | reed                           |
| arabic-10               | flute       | Soft pipe lead                    | Viola          | viola         | pipe                           |
| balkan-01               | lead        | Warm brass reed                   | Fiddle         | fiddle        | reed                           |
| balkan-01               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-02               | brass       | Unison brass edge                 | Violin         | violin        | brass                          |
| balkan-02               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-03               | brass       | Distant brass answer              | Clarinet       | clarinet      | brass                          |
| balkan-03               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-04               | lead        | Soft glass bell                   | Marimba        | marimba       | bell                           |
| balkan-04               | brass       | Muted unison brass                | Violin         | violin        | brass                          |
| balkan-04               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-05               | piano       | Tine piano call                   | Piano          | piano         | tine                           |
| balkan-05               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-06               | brass       | Unison pulse reed                 | Fiddle         | fiddle        | reed                           |
| balkan-06               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-07               | brass       | Unison pulse reed                 | Violin         | violin        | reed                           |
| balkan-07               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-08               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-09               | brass       | Unison pulse reed                 | Violin         | violin        | reed                           |
| balkan-09               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| balkan-10               | brass       | Unison pulse reed                 | Fiddle         | fiddle        | reed                           |
| balkan-10               | hat         | Small cymbal                      | Shaker         | shaker        | cymbal                         |
| baroque-03              | lead        | Bright plucked keyboard           | Harp           | harp          | keyboard                       |
| baroque-05              | bass        | Walking lute bass                 | Bass           | doubleBass    | lute                           |
| baroque-08              | bass        | Walking lute bass                 | Bass           | cello         | lute                           |
| baroque-14              | bass        | Lute bass                         | Bass           | doubleBass    | lute                           |
| bhangra-01              | answer      | Reed answer                       | Piano          | piano         | reed                           |
| bhangra-02              | lead        | Dreaming electric piano           | Piano          | piano         | electric piano                 |
| bhangra-02              | snare       | Dhol · brushed treble             | Tabla          | tabla         | brushed                        |
| bhangra-05              | lead        | Warm reed melody                  | Piano          | piano         | reed                           |
| bhangra-06              | lead        | Soft electric piano               | Piano          | piano         | electric piano                 |
| bhangra-07              | lead        | Light reed organ                  | Piano          | piano         | reed organ                     |
| bhangra-08              | chords      | Low reed cushion                  | Piano          | piano         | reed                           |
| bhangra-10              | lead        | Bouncing wooden bell              | Marimba        | marimba       | bell                           |
| blues-04                | lead        | Soft glass bell                   | Marimba        | marimba       | bell                           |
| bollywood-01            | strings     | String swells                     | Choir          | choir         | string                         |
| bollywood-02            | strings     | Soft string curtain               | Choir          | choir         | string                         |
| bollywood-04            | lead        | Clear reed melody                 | Piano          | piano         | reed                           |
| bollywood-04            | strings     | Open string swells                | Choir          | choir         | string                         |
| bollywood-05            | lead        | Floating bell melody              | Marimba        | marimba       | bell                           |
| bollywood-06            | bell        | Bell answers                      | Marimba        | marimba       | bell                           |
| bollywood-08            | bell        | Bell answers                      | Marimba        | marimba       | bell                           |
| bollywood-09            | strings     | String swells                     | Choir          | choir         | string                         |
| bossa-nova-01           | hat         | Fine eighth-note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-02           | lead        | Soft reed and flute lead          | Flute          | flute         | reed                           |
| bossa-nova-02           | answer      | Distant string thread             | Choir          | choir         | string                         |
| bossa-nova-02           | hat         | Fine eighth-note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-03           | hat         | Fine eighth-note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-04           | lead        | Flute-register organ              | Flute          | flute         | flute-register organ           |
| bossa-nova-04           | hat         | Fine eighth-note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-05           | lead        | Soft mallet bell                  | Marimba        | marimba       | bell                           |
| bossa-nova-05           | hat         | Fine eighth-note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-06           | hat         | Soft eighth note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-07           | hat         | Soft eighth note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-08           | hat         | Soft eighth note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-09           | hat         | Soft eighth note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-10           | hat         | Soft eighth note hat              | Shaker         | shaker        | hat                            |
| bossa-nova-13           | lead        | Soft flute-register organ         | Flute          | flute         | flute-register organ           |
| bossa-nova-13           | air         | Distant string halo               | Choir          | choir         | string                         |
| bossa-nova-14           | lead        | Rounded reed-like synth           | Saxophone      | saxophone     | synth                          |
| bossa-nova-16           | melody      | Round wooden bell                 | Marimba        | marimba       | bell                           |
| bossa-nova-16           | kick        | Soft bass drum                    | Congas         | congas        | bass drum                      |
| bossa-nova-17           | kick        | Soft bass drum                    | Congas         | congas        | bass drum                      |
| bossa-nova-18           | kick        | Soft bass drum                    | Congas         | congas        | bass drum                      |
| bossa-nova-19           | melody      | Warm flute organ                  | Flute          | flute         | flute organ                    |
| bossa-nova-19           | kick        | Soft bass drum                    | Congas         | congas        | bass drum                      |
| bossa-nova-20           | kick        | Soft bass drum                    | Congas         | congas        | bass drum                      |
| c-pop-01                | lead        | Singing electric piano            | Piano 1        | piano         | electric piano                 |
| c-pop-01                | keys        | Electric piano accompaniment      | Piano 2        | piano         | electric piano                 |
| c-pop-02                | answer      | Electric piano reply              | Piano 1        | piano         | electric piano                 |
| c-pop-02                | keys        | Electric piano accompaniment      | Piano 2        | piano         | electric piano                 |
| c-pop-03                | keys        | Electric piano accompaniment      | Piano          | piano         | electric piano                 |
| c-pop-03                | strings     | Warm string bed                   | Choir          | choir         | string                         |
| c-pop-04                | lead        | Rounded singing synth             | Violin         | violin        | synth                          |
| c-pop-04                | keys        | Electric piano accompaniment      | Piano          | piano         | electric piano                 |
| c-pop-04                | strings     | Warm string bed                   | Choir          | choir         | string                         |
| c-pop-05                | answer      | Electric piano counterline        | Piano 1        | piano         | electric piano                 |
| c-pop-05                | keys        | Electric piano accompaniment      | Piano 2        | piano         | electric piano                 |
| c-pop-05                | strings     | Warm string bed                   | Choir          | choir         | string                         |
| c-pop-06                | lead        | Singing electric piano            | Piano 1        | piano         | electric piano                 |
| c-pop-06                | keys        | Broken electric piano             | Piano 2        | piano         | electric piano                 |
| c-pop-06                | strings     | Warm strings                      | Choir          | choir         | strings                        |
| c-pop-07                | lead        | Soft porcelain bell               | Marimba        | marimba       | bell                           |
| c-pop-07                | keys        | Broken electric piano             | Piano          | piano         | electric piano                 |
| c-pop-07                | strings     | Warm strings                      | Choir          | choir         | strings                        |
| c-pop-08                | keys        | Broken electric piano             | Piano          | piano         | electric piano                 |
| c-pop-08                | strings     | Warm strings                      | Choir          | choir         | strings                        |
| c-pop-09                | counter     | Electric piano companion          | Piano 1        | piano         | electric piano                 |
| c-pop-09                | keys        | Broken electric piano             | Piano 2        | piano         | electric piano                 |
| c-pop-10                | lead        | Electric piano call               | Piano 1        | piano         | electric piano                 |
| c-pop-10                | keys        | Broken electric piano             | Piano 2        | piano         | electric piano                 |
| cajun-zydeco-01         | chop1       | Low guitar offbeats               | Banjo          | banjo         | guitar                         |
| cajun-zydeco-01         | chop2       | High guitar offbeats              | Mandolin       | mandolin      | guitar                         |
| cajun-zydeco-01         | hat         | Rubboard brush                    | Shaker         | shaker        | brush                          |
| cajun-zydeco-03         | chop1       | Low waltz guitar                  | Banjo 1        | banjo         | guitar                         |
| cajun-zydeco-03         | chop2       | High waltz guitar                 | Banjo 2        | banjo         | guitar                         |
| cajun-zydeco-04         | lead        | Picked dance guitar               | Mandolin       | mandolin      | guitar                         |
| cajun-zydeco-06         | compLo      | Guitar lower voice                | Mandolin 1     | mandolin      | guitar                         |
| cajun-zydeco-06         | compHi      | Guitar upper voice                | Mandolin 2     | mandolin      | guitar                         |
| cajun-zydeco-07         | compLo      | Muted guitar lower                | Banjo          | banjo         | guitar                         |
| cajun-zydeco-07         | compHi      | Muted guitar upper                | Mandolin       | mandolin      | guitar                         |
| cajun-zydeco-09         | compLo      | Waltz guitar lower voice          | Banjo 1        | banjo         | guitar                         |
| cajun-zydeco-09         | compHi      | Waltz guitar upper voice          | Banjo 2        | banjo         | guitar                         |
| cajun-zydeco-09         | cushion     | Quiet string chord                | Choir          | choir         | string                         |
| cajun-zydeco-10         | compHi      | Dry guitar upper voice            | Banjo          | banjo         | guitar                         |
| cantopop-01             | lead        | Singing tine epiano               | Piano 1        | piano         | epiano, tine                   |
| cantopop-01             | answer      | Answering velvet synth            | Flute          | flute         | synth                          |
| cantopop-01             | keysLow     | Epiano lower voicing              | Piano 2        | piano         | epiano                         |
| cantopop-01             | keysMid     | Epiano inner voicing              | Piano 3        | piano         | epiano                         |
| cantopop-01             | keysHigh    | Epiano upper voicing              | Piano 4        | piano         | epiano                         |
| cantopop-01             | bassline    | Rounded synth bass                | Bass           | fingerBass    | synth bass                     |
| cantopop-01             | kick        | Drum-machine kick                 | Kick           | kickDrum      | drum-machine                   |
| cantopop-02             | keysLow     | Epiano lower voicing              | Piano 1        | piano         | epiano                         |
| cantopop-02             | keysMid     | Epiano inner voicing              | Piano 2        | piano         | epiano                         |
| cantopop-02             | keysHigh    | Epiano upper voicing              | Piano 3        | piano         | epiano                         |
| cantopop-02             | strings     | String cushion                    | Choir          | choir         | string                         |
| cantopop-02             | bassline    | Rounded synth bass                | Bass           | fingerBass    | synth bass                     |
| cantopop-02             | kick        | Drum-machine kick                 | Kick           | kickDrum      | drum-machine                   |
| cantopop-03             | inner       | Late warm organ counterline       | String section | stringSection | organ                          |
| cantopop-03             | keysLow     | Epiano lower voicing              | Piano 1        | piano         | epiano                         |
| cantopop-03             | keysMid     | Epiano inner voicing              | Piano 2        | piano         | epiano                         |
| cantopop-03             | keysHigh    | Epiano upper voicing              | Piano 3        | piano         | epiano                         |
| cantopop-03             | bassline    | Rounded synth bass                | Bass           | fingerBass    | synth bass                     |
| cantopop-03             | kick        | Drum-machine kick                 | Kick           | kickDrum      | drum-machine                   |
| cantopop-04             | lead        | Soft bowed-synth melody           | Choir          | choir         | bowed, synth                   |
| cantopop-04             | keysLow     | Epiano lower voicing              | Piano 1        | piano         | epiano                         |
| cantopop-04             | keysMid     | Epiano inner voicing              | Piano 2        | piano         | epiano                         |
| cantopop-04             | keysHigh    | Epiano upper voicing              | Piano 3        | piano         | epiano                         |
| cantopop-04             | bassline    | Rounded synth bass                | Bass           | fingerBass    | synth bass                     |
| cantopop-04             | kick        | Drum-machine kick                 | Kick           | kickDrum      | drum-machine                   |
| cantopop-05             | memory      | Warm synth counter-melody         | Saxophone      | saxophone     | synth                          |
| cantopop-05             | keysLow     | Epiano lower voicing              | Piano 1        | piano         | epiano                         |
| cantopop-05             | keysMid     | Epiano inner voicing              | Piano 2        | piano         | epiano                         |
| cantopop-05             | keysHigh    | Epiano upper voicing              | Piano 3        | piano         | epiano                         |
| cantopop-05             | strings     | String cushion                    | Choir          | choir         | string                         |
| cantopop-05             | bassline    | Rounded synth bass                | Bass           | fingerBass    | synth bass                     |
| cantopop-05             | kick        | Drum-machine kick                 | Kick           | kickDrum      | drum-machine                   |
| cantopop-06             | keys        | Flowing electric piano            | Piano          | piano         | electric piano                 |
| cantopop-06             | strings     | Velvet string bed                 | Choir          | choir         | string                         |
| cantopop-06             | bass        | Syncopated synth bass             | Bass           | fingerBass    | synth bass                     |
| cantopop-07             | lead        | Soft FM celesta                   | Celesta        | celesta       | fm                             |
| cantopop-07             | keys        | Round electric piano chords       | Piano          | piano         | electric piano                 |
| cantopop-07             | strings     | Velvet string bed                 | Choir          | choir         | string                         |
| cantopop-07             | bass        | Gentle synth bass                 | Bass           | fingerBass    | synth bass                     |
| cantopop-08             | lead        | Buoyant synth pluck               | Guitar         | steelGuitar   | synth                          |
| cantopop-08             | keys        | Offbeat electric piano            | Piano          | piano         | electric piano                 |
| cantopop-08             | bass        | Bouncing synth bass               | Bass           | fingerBass    | synth bass                     |
| cantopop-09             | lead        | Electric piano call               | Piano 1        | piano         | electric piano                 |
| cantopop-09             | reply       | Warm drawbar reply                | String section | stringSection | drawbar                        |
| cantopop-09             | keys        | Understated electric piano weave  | Piano 2        | piano         | electric piano                 |
| cantopop-09             | bass        | Warm held synth bass              | Bass           | fingerBass    | synth bass                     |
| cantopop-10             | lead        | Singing synth strings             | Choir 1        | choir         | strings, synth                 |
| cantopop-10             | echo        | Electric piano answering line     | Piano 1        | piano         | electric piano                 |
| cantopop-10             | keys        | Measured electric piano           | Piano 2        | piano         | electric piano                 |
| cantopop-10             | strings     | Velvet string bed                 | Choir 2        | choir         | string                         |
| cantopop-10             | bass        | Even synth bass                   | Bass           | fingerBass    | synth bass                     |
| caribbean-03            | lead        | Soft tine melody                  | Piano          | piano         | tine                           |
| caribbean-05            | lead        | Compact reed organ                | Piano          | piano         | reed organ                     |
| caribbean-07            | lead        | Warm tine-piano melody            | Piano          | piano         | tine                           |
| caribbean-10            | lead        | Mellow flute-stop organ           | Flute          | flute         | flute-stop organ               |
| celtic-01               | lead        | Bright whistle                    | Fiddle         | fiddle        | whistle                        |
| celtic-02               | whistle     | Distant whistle                   | Fiddle         | fiddle        | whistle                        |
| celtic-03               | lead        | Conversing whistle                | Fiddle         | fiddle        | whistle                        |
| celtic-04               | lead        | Low breath whistle                | Fiddle         | fiddle        | whistle                        |
| celtic-05               | whistle     | Memory whistle                    | Fiddle         | fiddle        | whistle                        |
| celtic-06               | answer      | Low whistle answers               | Fiddle         | fiddle        | whistle                        |
| celtic-08               | whistle     | Whistle replies                   | Bagpipe        | bagpipe       | whistle                        |
| celtic-09               | rim         | Bodhran brushed tip               | Tambourine     | tambourine    | brushed                        |
| celtic-10               | whistle     | Distant whistle                   | Fiddle         | fiddle        | whistle                        |
| celtic-10               | rim         | Bodhran fingertip brush           | Tambourine     | tambourine    | brush                          |
| chillout-05             | lead        | Flute-drawbar organ               | Flute          | flute         | flute-drawbar organ            |
| chillout-07             | hat         | Loose shaker                      | Hat            | hiHat         | shaker                         |
| chillout-08             | lead        | Mellow reed organ                 | Piano          | piano         | reed organ                     |
| chillout-08             | hat         | Soft brush shaker                 | Hat            | hiHat         | shaker                         |
| chillout-10             | lead        | Apricot flute synth               | Flute          | flute         | synth                          |
| chillout-13             | lead        | Round music-box bell              | Vibraphone     | vibraphone    | music-box                      |
| chillout-14             | answer      | Soft reed answer                  | Piano          | piano         | reed                           |
| chillout-14             | hat         | Fine shaker hat                   | Hat            | hiHat         | shaker                         |
| chillout-18             | lead        | Soft photograph bells             | Marimba        | marimba       | bells                          |
| chinese-festive-01      | bell        | Bell highlights                   | Marimba        | marimba       | bell                           |
| chinese-festive-02      | bell        | Bell call                         | Marimba        | marimba       | bell                           |
| chinese-festive-03      | bell        | Skipping bell                     | Marimba        | marimba       | bell                           |
| chinese-festive-04      | lead        | Soft organ melody                 | Guzheng        | guzheng       | organ                          |
| chinese-festive-04      | bell        | Distant bell flecks               | Marimba        | marimba       | bell                           |
| chinese-festive-05      | bell        | Remembered bell                   | Marimba        | marimba       | bell                           |
| chinese-festive-05      | counter     | Gentle lower reed                 | Pipa           | pipa          | reed                           |
| chinese-festive-07      | bell        | Bell highlights                   | Marimba        | marimba       | bell                           |
| chinese-festive-08      | lead        | Warm electric keys                | Piano          | piano         | electric keys                  |
| chinese-festive-09      | bell        | Bright bell cap                   | Marimba        | marimba       | bell                           |
| chinese-festive-10      | bell        | Bell respondent                   | Marimba        | marimba       | bell                           |
| chinese-jiangnan-01     | pad         | Soft undetuned reed cushion       | String section | stringSection | reed                           |
| chinese-jiangnan-02     | silk        | Dizi — gentle upper embroidery    | Guzheng        | guzheng       | dizi                           |
| chinese-jiangnan-02     | pad         | Soft undetuned reed cushion       | String section | stringSection | reed                           |
| chinese-jiangnan-03     | pad         | Soft undetuned reed cushion       | String section | stringSection | reed                           |
| chinese-jiangnan-04     | pad         | Soft undetuned reed cushion       | String section | stringSection | reed                           |
| chinese-jiangnan-05     | pad         | Soft undetuned reed cushion       | String section | stringSection | reed                           |
| chinese-jiangnan-09     | sheng       | Sheng · soft sustained reed lead  | Guzheng        | guzheng       | sheng, reed                    |
| chiptune-02             | answer      | Octave reed banner                | Piano          | piano         | reed                           |
| chiptune-05             | answer      | Pixel brass organ                 | Piano          | piano         | organ                          |
| chiptune-08             | answer      | Toy FM ping                       | Marimba        | marimba       | fm                             |
| chiptune-09             | answer      | Glass pixel bells                 | Marimba        | marimba       | bells                          |
| chiptune-10             | answer      | Odd-harmonic chip organ           | Choir          | choir         | chip organ                     |
| chiptune-14             | reed        | Odd-harmonic console reed         | Choir          | choir         | reed                           |
| chiptune-17             | organ       | Console organ responses           | Choir          | choir         | console organ                  |
| chiptune-19             | organ       | Odd harmonic chip organ           | Choir          | choir         | chip organ                     |
| cinematic-01            | lead        | Sunlit horn                       | Violin         | violin        | horn                           |
| cinematic-03            | lead        | Rounded reed organ                | Choir          | choir         | reed organ                     |
| cinematic-06            | reed        | Soft reed answer                  | Flute          | flute         | reed                           |
| cinematic-09            | flute       | Airy flute organ                  | Flute          | flute         | flute organ                    |
| cinematic-14            | lead        | Soft reed lantern                 | Violin         | violin        | reed                           |
| cinematic-14            | roll        | Distant snare cloth               | Toms           | toms          | snare                          |
| cinematic-15            | organ       | Small wooden chamber organ        | Choir          | choir         | organ                          |
| cinematic-20            | answer      | Flute organ reply                 | Flute          | flute         | flute organ                    |
| corporate-01            | piano       | Amber electric piano              | Piano          | piano         | electric piano                 |
| corporate-01            | strings     | Opening strings                   | Choir          | choir         | strings                        |
| corporate-01            | kick        | Soft felt kick                    | Cajón          | cajon         | kick                           |
| corporate-01            | hat         | Close hat                         | Shaker         | shaker        | hat                            |
| corporate-02            | strings     | Ribbon strings                    | Choir          | choir         | strings                        |
| corporate-03            | lead        | Skipping reed synth               | Flute          | flute         | reed, synth                    |
| corporate-03            | snare       | Tight clap snare                  | Snare          | snareDrum     | clap                           |
| corporate-03            | hat         | Ticking hats                      | Shaker         | shaker        | hats                           |
| corporate-04            | lead        | Glasshouse guitar                 | Harp           | harp          | guitar                         |
| corporate-04            | counter     | Breathing flute organ             | Flute          | flute         | flute organ                    |
| corporate-04            | kick        | Soft travelling kick              | Cajón          | cajon         | kick                           |
| corporate-05            | lead        | Still-water flute organ           | Flute          | flute         | flute organ                    |
| corporate-05            | glints      | Distant lantern bells             | Marimba        | marimba       | bells                          |
| corporate-06            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-06            | hat         | Ticking hats                      | Shaker         | shaker        | hats                           |
| corporate-07            | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| corporate-07            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-07            | hat         | Ticking hats                      | Shaker         | shaker        | hats                           |
| corporate-08            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-08            | hat         | Ticking hats                      | Shaker         | shaker        | hats                           |
| corporate-09            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-09            | hat         | Ticking hats                      | Shaker         | shaker        | hats                           |
| corporate-10            | lead        | Sunlit flute organ                | Flute          | flute         | flute organ                    |
| corporate-10            | strings     | Bright ribbon strings             | Choir          | choir         | strings                        |
| corporate-10            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-10            | hat         | Ticking hats                      | Shaker         | shaker        | hats                           |
| corporate-11            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-12            | lead        | Warm electric piano               | Piano          | piano         | electric piano                 |
| corporate-12            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-13            | lead        | Round organ                       | Piano          | piano         | organ                          |
| corporate-13            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-14            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-15            | lead        | Soft reed synth                   | Flute          | flute         | reed, synth                    |
| corporate-15            | answer      | Replying electric piano           | Piano          | piano         | electric piano                 |
| corporate-15            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-16            | kick        | Light kick                        | Cajón          | cajon         | kick                           |
| corporate-16            | hat         | Skipping hats                     | Shaker         | shaker        | hats                           |
| corporate-17            | lead        | Reflective electric piano         | Piano          | piano         | electric piano                 |
| corporate-17            | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| corporate-17            | hat         | Fine ticking hats                 | Shaker         | shaker        | hats                           |
| corporate-18            | lead        | Floating bell motif               | Marimba        | marimba       | bell                           |
| corporate-18            | kick        | Soft half-time kick               | Cajón          | cajon         | kick                           |
| corporate-19            | lead        | Warm flute organ                  | Flute          | flute         | flute organ                    |
| corporate-19            | strings     | Open window strings               | Choir          | choir         | strings                        |
| corporate-19            | kick        | Cushioned kick                    | Cajón          | cajon         | kick                           |
| corporate-19            | hat         | Small ticking hats                | Shaker         | shaker        | hats                           |
| corporate-20            | lead        | Rounded hopeful synth             | Violin         | violin        | synth                          |
| corporate-20            | kick        | Small confident kick              | Cajón          | cajon         | kick                           |
| country-bluegrass-01    | chop1       | Rhythm guitar lower               | Banjo 1        | banjo         | rhythm guitar                  |
| country-bluegrass-01    | chop2       | Rhythm guitar upper               | Banjo 2        | banjo         | rhythm guitar                  |
| country-bluegrass-02    | guitar      | Crosspicked guitar variations     | Banjo 1        | banjo         | guitar                         |
| country-bluegrass-02    | chop1       | Rhythm guitar lower               | Banjo 2        | banjo         | rhythm guitar                  |
| country-bluegrass-02    | bass        | Upright bass                      | Bass           | fingerBass    | upright bass                   |
| country-bluegrass-03    | guitar      | Guitar response                   | Mandolin       | mandolin      | guitar                         |
| country-bluegrass-04    | chop1       | Rhythm guitar lower               | Banjo 1        | banjo         | rhythm guitar                  |
| country-bluegrass-04    | chop2       | Rhythm guitar upper               | Banjo 2        | banjo         | rhythm guitar                  |
| country-bluegrass-04    | bass        | Upright bass                      | Bass           | fingerBass    | upright bass                   |
| country-bluegrass-05    | chop1       | Rhythm guitar lower               | Banjo 1        | banjo         | rhythm guitar                  |
| country-bluegrass-05    | chop2       | Rhythm guitar upper               | Banjo 2        | banjo         | rhythm guitar                  |
| country-bluegrass-06    | lead        | Flatpicked guitar                 | Banjo 1        | banjo         | guitar                         |
| country-bluegrass-06    | bass        | Upright bass                      | Bass           | fingerBass    | upright bass                   |
| country-bluegrass-06    | chopHigh    | Guitar upper string               | Banjo 2        | banjo         | guitar                         |
| country-bluegrass-08    | bass        | Upright bass                      | Bass           | fingerBass    | upright bass                   |
| country-bluegrass-08    | chopHigh    | Guitar upper string               | Banjo          | banjo         | guitar                         |
| country-bluegrass-09    | chopHigh    | Guitar upper string               | Banjo          | banjo         | guitar                         |
| country-bluegrass-10    | finger      | Fingerpicked guitar               | Banjo          | banjo         | guitar                         |
| country-bluegrass-10    | chopHigh    | Guitar upper string               | Mandolin       | mandolin      | guitar                         |
| cuban-salsa-01          | clave       | Son clave · dry wood              | Bongos         | bongos        | clave                          |
| cuban-salsa-02          | clave       | Son clave · dry wood              | Bongos         | bongos        | clave                          |
| cuban-salsa-03          | clave       | Son clave · dry wood              | Bongos         | bongos        | clave                          |
| cuban-salsa-04          | clave       | Son clave · dry wood              | Bongos         | bongos        | clave                          |
| cuban-salsa-05          | clave       | Son clave · dry wood              | Bongos         | bongos        | clave                          |
| cuban-salsa-06          | answer      | Muted horn answers                | Flute          | flute         | horn                           |
| cuban-salsa-06          | clave       | Son clave                         | Bongos         | bongos        | clave                          |
| cuban-salsa-07          | clave       | Son clave                         | Bongos         | bongos        | clave                          |
| cuban-salsa-08          | lead        | Flute-like organ                  | Flute          | flute         | organ                          |
| cuban-salsa-08          | clave       | Son clave                         | Bongos         | bongos        | clave                          |
| cuban-salsa-09          | clave       | Son clave                         | Bongos         | bongos        | clave                          |
| cuban-salsa-10          | lead        | Electric piano caller             | Piano          | piano         | electric piano                 |
| cuban-salsa-10          | clave       | Son clave                         | Bongos         | bongos        | clave                          |
| cumbia-01               | lead        | Accordion-like reed               | Piano          | piano         | reed                           |
| cumbia-02               | lead        | Rounded electric piano            | Piano 1        | piano         | electric piano                 |
| cumbia-02               | answer      | Soft flute-like reeds             | Flute          | flute         | reeds                          |
| cumbia-02               | comp_lo     | Reed offbeats lower               | Piano 2        | piano         | reed                           |
| cumbia-02               | comp_hi     | Reed offbeats upper               | Piano 3        | piano         | reed                           |
| cumbia-03               | answer      | Soft reed recollections           | Piano          | piano         | reed                           |
| cumbia-04               | lead        | Flute-like organ                  | Flute          | flute         | organ                          |
| cumbia-05               | lead        | Bright reed synth                 | Guitar         | nylonGuitar   | reed, synth                    |
| cumbia-05               | answer      | Accordion reply                   | Piano          | piano         | accordion                      |
| cumbia-06               | lead        | Soft accordion-like reed          | Piano          | piano         | reed                           |
| cumbia-07               | lead        | Warm pipe melody                  | Guitar         | nylonGuitar   | pipe                           |
| cumbia-07               | reply       | Hollow organ shade                | Piano          | piano         | organ                          |
| cumbia-08               | reed        | Bright reed answers               | Piano          | piano         | reed                           |
| cumbia-09               | lead        | Reflective electric piano         | Piano 1        | piano         | electric piano                 |
| cumbia-09               | shade       | Quiet reed undertones             | Piano 2        | piano         | reed                           |
| cumbia-10               | reed        | Reed counter-song                 | Piano          | piano         | reed                           |
| dancehall-01            | stab1       | Short organ 1                     | Piano 1        | piano         | organ                          |
| dancehall-01            | stab2       | Short organ 2                     | Choir          | choir         | organ                          |
| dancehall-01            | stab3       | Short organ 3                     | Piano 2        | piano         | organ                          |
| dancehall-02            | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| dancehall-04            | lead        | Flute-register organ              | Flute          | flute         | flute-register organ           |
| dancehall-04            | reply       | Bell in the distance              | Marimba        | marimba       | bell                           |
| dancehall-05            | reply       | Clear bell reply                  | Marimba        | marimba       | bell                           |
| dancehall-07            | lead        | Remembered electric piano         | Piano          | piano         | electric piano                 |
| dancehall-10            | lead        | Mellow drawbar melody             | Choir          | choir         | drawbar                        |
| desert-blues-01         | guitar      | Low circling guitar               | Kora           | kora          | guitar                         |
| desert-blues-01         | low         | Round low strings                 | Bass           | fingerBass    | strings                        |
| desert-blues-01         | clap        | Dry handclap                      | Congas         | congas        | handclap                       |
| desert-blues-01         | shaker      | Light brush                       | Shaker         | shaker        | brush                          |
| desert-blues-02         | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| desert-blues-02         | reply       | Muted guitar answer               | Kora           | kora          | guitar                         |
| desert-blues-02         | clap        | Distant handclap                  | Congas         | congas        | handclap                       |
| desert-blues-02         | shaker      | Sand brush                        | Shaker         | shaker        | brush                          |
| desert-blues-03         | call        | Rounded bell call                 | Marimba        | marimba       | bell                           |
| desert-blues-03         | guitar      | Low interlocking guitar           | Kora           | kora          | guitar                         |
| desert-blues-03         | clap        | Gentle palm clap                  | Congas         | congas        | clap                           |
| desert-blues-04         | lead        | Warm electric organ               | Kora           | kora          | organ                          |
| desert-blues-04         | brush       | Fine brush                        | Shaker         | shaker        | brush                          |
| desert-blues-05         | brush       | Small brush accents               | Shaker         | shaker        | brush                          |
| desert-blues-06         | answer      | Answering strings                 | Marimba        | marimba       | strings                        |
| desert-blues-06         | clap        | Dry handclap-like snare           | Congas         | congas        | snare                          |
| desert-blues-06         | grain       | Soft brush pulse                  | Shaker         | shaker        | brush                          |
| desert-blues-07         | clap        | Dry handclap-like snare           | Congas         | congas        | snare                          |
| desert-blues-07         | grain       | Soft brush pulse                  | Shaker         | shaker        | brush                          |
| desert-blues-08         | clap        | Dry handclap-like snare           | Congas         | congas        | snare                          |
| desert-blues-08         | grain       | Soft brush pulse                  | Shaker         | shaker        | brush                          |
| desert-blues-09         | clap        | Dry handclap-like snare           | Congas         | congas        | snare                          |
| desert-blues-09         | grain       | Soft brush pulse                  | Shaker         | shaker        | brush                          |
| desert-blues-10         | clap        | Dry handclap-like snare           | Congas         | congas        | snare                          |
| desert-blues-10         | grain       | Soft brush pulse                  | Shaker         | shaker        | brush                          |
| east-asian-02           | bell        | Clay chimes                       | Marimba        | marimba       | chimes                         |
| east-asian-04           | bell        | Sunlit wind bells                 | Marimba        | marimba       | bells                          |
| east-asian-05           | skin        | Soft rim of skin                  | Woodblock      | woodblock     | skin                           |
| east-asian-07           | lead        | Small bronze bells                | Marimba        | marimba       | bells                          |
| east-asian-08           | bell        | Distant star bell                 | Marimba        | marimba       | bell                           |
| east-asian-09           | counter     | Stone bell counterline            | Marimba        | marimba       | bell                           |
| east-asian-11           | bell        | Distant porcelain bell            | Marimba        | marimba       | bell                           |
| east-asian-15           | reed        | Soft flute-like reed              | Flute          | flute         | reed                           |
| east-asian-15           | pad         | Soft bowed horizon                | Choir          | choir         | bowed                          |
| east-asian-16           | chimes      | Sky chimes                        | Marimba        | marimba       | chimes                         |
| east-asian-17           | bells       | Little bronze bells               | Marimba        | marimba       | bells                          |
| east-asian-18           | bells       | Distant ridge bells               | Marimba        | marimba       | bells                          |
| east-asian-19           | glass       | Floating glass bells              | Marimba        | marimba       | bells                          |
| east-asian-19           | reed        | Quiet breath reed                 | Erhu           | erhu          | reed                           |
| east-asian-20           | porcelain   | Porcelain cup bells               | Marimba        | marimba       | bells                          |
| ethiopian-01            | lead        | Reed organ melody                 | Piano 1        | piano         | reed organ                     |
| ethiopian-01            | harmony     | Soft electric piano chords        | Piano 2        | piano         | electric piano                 |
| ethiopian-02            | lead        | Soft square melody                | Trumpet        | trumpet       | square                         |
| ethiopian-02            | harmony     | Low organ cushion                 | Piano          | piano         | organ                          |
| ethiopian-02            | hat         | Sparse brushed ticks              | Shaker         | shaker        | brushed                        |
| ethiopian-03            | answer      | Small organ counterline           | Piano          | piano         | organ                          |
| ethiopian-04            | bell        | High bell memories                | Marimba        | marimba       | bell                           |
| ethiopian-04            | answer      | Distant square answer             | Flute          | flute         | square                         |
| ethiopian-04            | harmony     | Close organ voicings              | Piano          | piano         | organ                          |
| ethiopian-04            | hat         | Sparse dry brush                  | Shaker         | shaker        | brush                          |
| ethiopian-05            | lead        | Bright electric piano melody      | Piano 1        | piano         | electric piano                 |
| ethiopian-05            | relay       | Organ melody relay                | Piano 2        | piano         | organ                          |
| ethiopian-05            | harmony     | Soft electric piano harmony       | Piano 3        | piano         | electric piano                 |
| ethiopian-06            | lead        | Opening organ                     | Piano 1        | piano         | organ                          |
| ethiopian-06            | bell        | High bell replies                 | Marimba        | marimba       | bell                           |
| ethiopian-06            | chords      | Quiet chord organ                 | Piano 2        | piano         | organ                          |
| ethiopian-07            | lead        | Warm bell melody                  | Marimba        | marimba       | bell                           |
| ethiopian-07            | answer      | Little organ replies              | Piano 1        | piano         | organ                          |
| ethiopian-07            | chords      | Warm organ bed                    | Piano 2        | piano         | organ                          |
| ethiopian-07            | brush       | Brushed second pulse              | Djembe         | djembe        | brushed                        |
| ethiopian-08            | call        | Bright square caller              | Trumpet        | trumpet       | square                         |
| ethiopian-08            | bell        | Bell punctuation                  | Marimba        | marimba       | bell                           |
| ethiopian-08            | chords      | Compact organ chords              | Piano          | piano         | organ                          |
| ethiopian-09            | organ       | Singing organ responses           | Piano 1        | piano         | organ                          |
| ethiopian-09            | chords      | Low organ cushion                 | Piano 2        | piano         | organ                          |
| ethiopian-09            | brush       | Dry brushed response              | Djembe         | djembe        | brushed                        |
| ethiopian-10            | lead        | Soft square melody                | Trumpet        | trumpet       | square                         |
| ethiopian-10            | organ       | Low organ answers                 | Piano 1        | piano         | organ                          |
| ethiopian-10            | chords      | Unhurried organ harmony           | Piano 2        | piano         | organ                          |
| ethiopian-10            | brush       | Quiet brushed accent              | Djembe         | djembe        | brushed                        |
| fado-01                 | canto       | Quiet reed · cantabile            | Violin         | violin        | reed                           |
| fado-01                 | bordao      | Classical guitar · bass strings   | Bass           | doubleBass    | classical guitar               |
| fado-02                 | bordao      | Classical guitar · rounded bass   | Bass           | doubleBass    | classical guitar               |
| fado-04                 | bordao      | Classical guitar · measured bass  | Bass           | doubleBass    | classical guitar               |
| fado-05                 | lantern     | Rounded bell · the little song    | Marimba        | marimba       | bell                           |
| fado-05                 | bordao      | Classical guitar · warm bass      | Bass           | doubleBass    | classical guitar               |
| fado-06                 | bass        | Classical guitar bass strings     | Bass           | doubleBass    | classical guitar               |
| fado-07                 | bass        | Classical guitar bass strings     | Bass           | doubleBass    | classical guitar               |
| fado-08                 | bass        | Classical guitar bass strings     | Bass           | doubleBass    | classical guitar               |
| fado-09                 | bass        | Classical guitar bass strings     | Bass           | doubleBass    | classical guitar               |
| fado-10                 | lead        | Round harmonic-string call        | Marimba        | marimba       | string                         |
| fado-10                 | bass        | Classical guitar bass strings     | Bass           | doubleBass    | classical guitar               |
| flamenco-01             | bass        | Low guitar body                   | Bass           | fingerBass    | guitar                         |
| flamenco-02             | lead        | Bright reed melody                | Guitar         | nylonGuitar   | reed                           |
| flamenco-03             | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| flamenco-04             | lead        | Round organ calls                 | Piano          | piano         | organ                          |
| flamenco-04             | bass        | Soft bass strings                 | Bass           | fingerBass    | strings                        |
| flamenco-05             | lead        | Soft glass bells                  | Marimba        | marimba       | bells                          |
| flamenco-05             | bass        | Low velvet strings                | Bass           | fingerBass    | strings                        |
| flamenco-06             | bass        | Low strings                       | Bass           | fingerBass    | strings                        |
| flamenco-06             | golpe       | Guitar body                       | Cajón          | cajon         | guitar                         |
| flamenco-07             | bass        | Low strings                       | Bass           | fingerBass    | strings                        |
| flamenco-07             | golpe       | Guitar body                       | Cajón          | cajon         | guitar                         |
| flamenco-08             | lead        | Woody reed lead                   | Violin         | violin        | reed                           |
| flamenco-08             | golpe       | Guitar body                       | Cajón          | cajon         | guitar                         |
| flamenco-09             | bass        | Low strings                       | Bass           | fingerBass    | strings                        |
| flamenco-09             | golpe       | Guitar body                       | Cajón          | cajon         | guitar                         |
| flamenco-10             | bass        | Low strings                       | Bass           | fingerBass    | strings                        |
| flamenco-10             | golpe       | Guitar body                       | Cajón          | cajon         | guitar                         |
| french-musette-01       | answer      | Guitar replies                    | Mandolin 1     | mandolin      | guitar                         |
| french-musette-01       | ch1         | Guitar middle                     | Mandolin 2     | mandolin      | guitar                         |
| french-musette-01       | bass        | Upright bass                      | Bass           | tuba          | upright bass                   |
| french-musette-02       | ch2         | Guitar upper                      | Mandolin 1     | mandolin      | guitar                         |
| french-musette-02       | lace        | Guitar filigree                   | Mandolin 2     | mandolin      | guitar                         |
| french-musette-03       | bass        | Upright bass                      | Bass           | tuba          | upright bass                   |
| french-musette-04       | ch2         | Guitar upper                      | Mandolin 1     | mandolin      | guitar                         |
| french-musette-04       | lace        | Guitar filigree                   | Mandolin 2     | mandolin      | guitar                         |
| french-musette-05       | ch1         | Guitar middle                     | Mandolin       | mandolin      | guitar                         |
| french-musette-05       | bass        | Upright bass                      | Bass           | tuba          | upright bass                   |
| french-musette-07       | bass        | Upright bass                      | Bass           | tuba          | upright bass                   |
| french-musette-08       | bass        | Upright bass                      | Bass           | fingerBass    | upright bass                   |
| french-musette-09       | bass        | Upright bass                      | Bass           | fingerBass    | upright bass                   |
| french-musette-10       | bass        | Upright bass                      | Bass           | fingerBass    | upright bass                   |
| game-adventure-01       | lead        | Reed flute                        | Flute          | flute         | reed                           |
| game-adventure-01       | counter     | Distant lantern bells             | Marimba        | marimba       | bells                          |
| game-adventure-01       | snare       | Rim brush                         | Woodblock      | woodblock     | brush                          |
| game-adventure-02       | lead        | Wooden pipe                       | String section | stringSection | pipe                           |
| game-adventure-02       | counter     | Low horn answers                  | Violin         | violin        | horn                           |
| game-adventure-02       | strings     | Ridge strings                     | Choir          | choir         | strings                        |
| game-adventure-03       | lead        | Porcelain bells                   | Marimba        | marimba       | bells                          |
| game-adventure-03       | hat         | Tiny tambourine                   | Shaker         | shaker        | tambourine                     |
| game-adventure-04       | counter     | High star bells                   | Marimba        | marimba       | bells                          |
| game-adventure-04       | strings     | Veiled chamber strings            | Choir          | choir         | strings                        |
| game-adventure-06       | answer      | Small bronze bells                | Marimba        | marimba       | bells                          |
| game-adventure-06       | strings     | Hill strings                      | Choir          | choir         | strings                        |
| game-adventure-06       | snare       | Light marching snare              | Woodblock      | woodblock     | snare                          |
| game-adventure-07       | snare       | Distant brush                     | Woodblock      | woodblock     | brush                          |
| game-adventure-08       | pipe        | Market barrel pipes               | String section | stringSection | pipes                          |
| game-adventure-08       | strings     | Arcade strings                    | Choir          | choir         | strings                        |
| game-adventure-09       | lead        | Festival wooden pipes             | Piano          | piano         | pipes                          |
| game-adventure-10       | reed        | Low court reed                    | Trumpet        | trumpet       | reed                           |
| game-battle-03          | lead        | Command organ                     | Piano          | piano         | organ                          |
| game-battle-04          | glint       | Sunlight bells                    | Marimba        | marimba       | bells                          |
| game-battle-05          | lead        | FM cartridge voice                | Piano          | piano         | fm                             |
| game-battle-07          | lead        | Pocket organ                      | Piano          | piano         | organ                          |
| game-battle-08          | brass       | Low organ pillars                 | Piano          | piano         | organ                          |
| game-cozy-01            | lead        | Porcelain bell                    | Marimba        | marimba       | bell                           |
| game-cozy-03            | reply       | Guitar reply                      | Harp           | harp          | guitar                         |
| game-cozy-03            | sparkle     | Sunlit bell                       | Marimba        | marimba       | bell                           |
| game-cozy-04            | lead        | Mellow flute organ                | Flute          | flute         | flute organ                    |
| game-cozy-05            | lead        | Soft cartridge whistle            | Clarinet       | clarinet      | whistle                        |
| game-cozy-07            | lead        | Copper tine melody                | Piano          | piano         | tine                           |
| game-cozy-09            | lead        | Hearth organ melody               | Piano          | piano         | organ                          |
| game-cozy-09            | bed         | Distant warm strings              | Choir          | choir         | strings                        |
| game-cozy-10            | lead        | Small secret bell                 | Marimba        | marimba       | bell                           |
| game-jingles-01         | kick        | Celebration kick                  | Cajón          | cajon         | kick                           |
| game-jingles-02         | kick        | Pocket kick                       | Cajón          | cajon         | kick                           |
| game-jingles-02         | hat         | Tiny offbeat hats                 | Shaker         | shaker        | hats                           |
| game-jingles-03         | kick        | Small felt kick                   | Cajón          | cajon         | kick                           |
| game-jingles-05         | lead        | Bright pocket organ               | Accordion      | accordion     | organ                          |
| game-jingles-05         | kick        | Bouncy shoe kick                  | Cajón          | cajon         | kick                           |
| game-jingles-05         | snare       | Short handclap snare              | Snare          | snareDrum     | handclap                       |
| game-jingles-09         | harmony     | Cartridge organ                   | Accordion      | accordion     | organ                          |
| game-menu-01            | lead        | Submerged glass bell              | Marimba        | marimba       | bell                           |
| game-menu-02            | lead        | Velvet electric piano             | Piano          | piano         | electric piano                 |
| game-menu-04            | lead        | Faded drawbar melody              | Piano          | piano         | drawbar                        |
| game-menu-06            | lead        | Porcelain bell                    | Marimba        | marimba       | bell                           |
| game-menu-07            | lead        | Velvet reed                       | Choir          | choir         | reed                           |
| game-menu-10            | beacon      | Distant brass reed                | Choir          | choir         | reed                           |
| game-puzzle-01          | kick        | kick                              | Cajón          | cajon         | kick                           |
| game-puzzle-01          | hat         | hat                               | Shaker         | shaker        | hat                            |
| game-puzzle-02          | kick        | kick                              | Cajón          | cajon         | kick                           |
| game-puzzle-02          | hat         | hat                               | Shaker         | shaker        | hat                            |
| game-puzzle-03          | kick        | kick                              | Cajón          | cajon         | kick                           |
| game-puzzle-03          | hat         | hat                               | Shaker         | shaker        | hat                            |
| game-puzzle-04          | kick        | kick                              | Cajón          | cajon         | kick                           |
| game-puzzle-04          | hat         | hat                               | Shaker         | shaker        | hat                            |
| game-puzzle-05          | kick        | kick                              | Cajón          | cajon         | kick                           |
| game-puzzle-05          | hat         | hat                               | Shaker         | shaker        | hat                            |
| game-puzzle-06          | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| game-puzzle-07          | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| game-puzzle-08          | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| game-puzzle-09          | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| game-puzzle-10          | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| gamelan-01              | gong        | Cycle marker — low bell           | Marimba        | marimba       | bell                           |
| gamelan-01              | kendang     | Kendang gesture — kick            | Gong           | gong          | kendang, kick                  |
| gamelan-02              | kendang     | Kendang gesture — kick            | Gong           | gong          | kendang, kick                  |
| gamelan-03              | core        | Balungan — slower bell line       | Marimba 1      | marimba       | bell                           |
| gamelan-03              | interlock_a | Interlock — bell                  | Marimba 2      | marimba       | bell                           |
| gamelan-03              | kendang     | Kendang gesture — kick            | Gong           | gong          | kendang, kick                  |
| gamelan-04              | kendang     | Kendang gesture — kick            | Gong           | gong          | kendang, kick                  |
| gamelan-05              | interlock_a | Interlock — bell                  | Marimba 1      | marimba       | bell                           |
| gamelan-05              | gong        | Cycle marker — low bell           | Marimba 2      | marimba       | bell                           |
| gamelan-05              | kendang     | Kendang gesture — kick            | Gong           | gong          | kendang, kick                  |
| gamelan-06              | polos       | Upper bell / interlock I          | Marimba 1      | marimba       | bell                           |
| gamelan-06              | gong        | Cycle bell                        | Marimba 2      | marimba       | bell                           |
| gamelan-06              | kendang     | Kendang pulse / kick              | Gong           | gong          | kendang, kick                  |
| gamelan-07              | answer      | Bell glint                        | Marimba        | marimba       | bell                           |
| gamelan-07              | kendang     | Kendang pulse / kick              | Gong           | gong          | kendang, kick                  |
| gamelan-08              | lead        | Dry FM mallet / lead              | Piano          | piano         | mallet, fm                     |
| gamelan-08              | core        | Middle bell / balungan            | Marimba        | marimba       | bell                           |
| gamelan-08              | kendang     | Kendang pulse / kick              | Gong           | gong          | kendang, kick                  |
| gamelan-09              | lead        | Flute-like organ / singing line   | Flute          | flute         | organ                          |
| gamelan-09              | core        | Warm bell / balungan              | Marimba        | marimba       | bell                           |
| gamelan-09              | kendang     | Kendang pulse / kick              | Gong           | gong          | kendang, kick                  |
| gamelan-10              | lead        | Soft pulse reed / playful lead    | Flute          | flute         | reed                           |
| gamelan-10              | polos       | Tiny bell / interlock I           | Marimba 1      | marimba       | bell                           |
| gamelan-10              | gong        | Short cycle bell                  | Marimba 2      | marimba       | bell                           |
| gamelan-10              | kendang     | Kendang pulse / kick              | Gong           | gong          | kendang, kick                  |
| german-oompah-01        | third       | Soft brass in thirds              | Accordion      | accordion     | brass                          |
| german-oompah-04        | reply       | Mellow brass reply                | Clarinet       | clarinet      | brass                          |
| german-oompah-05        | horn        | Brass melody and answers          | Clarinet       | clarinet      | brass                          |
| german-oompah-05        | horn2       | Lower brass thirds                | Accordion      | accordion     | brass                          |
| german-oompah-06        | lead        | Warm cornet                       | Accordion      | accordion     | cornet                         |
| german-oompah-07        | third       | Answering flugelhorn              | Clarinet       | clarinet      | flugelhorn                     |
| german-oompah-08        | third       | Answering flugelhorn              | Clarinet       | clarinet      | flugelhorn                     |
| german-oompah-09        | third       | Answering flugelhorn              | Accordion      | accordion     | flugelhorn                     |
| german-oompah-10        | third       | Answering flugelhorn              | Accordion      | accordion     | flugelhorn                     |
| gospel-organ-01         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-02         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-03         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-04         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-05         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-06         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-07         | lead        | Rounded festival bells            | Marimba        | marimba       | bells                          |
| gospel-organ-07         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-08         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-09         | lead        | Low reed pulse melody             | Trumpet        | trumpet       | reed                           |
| gospel-organ-09         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-10         | clap        | Handclap snare                    | Snare          | snareDrum     | handclap                       |
| gospel-organ-11         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-12         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-13         | lead        | Muted brass pulse                 | Clarinet       | clarinet      | brass                          |
| gospel-organ-13         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-14         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-15         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-16         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-17         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-18         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-19         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| gospel-organ-20         | clap        | Palm clap                         | Snare          | snareDrum     | clap                           |
| greek-03                | wind        | Soft reed-shaped melody           | Violin         | violin        | reed                           |
| greek-04                | lead        | Felt-like electric piano          | Piano          | piano         | electric piano                 |
| greek-05                | lead        | Soft harmonic bell                | Mandolin       | mandolin      | bell                           |
| greek-07                | lead        | Paper accordion                   | Guitar 1       | nylonGuitar   | accordion                      |
| greek-07                | chord       | Low reed harmony                  | Guitar 2       | nylonGuitar   | reed                           |
| greek-08                | lead        | Dark reed line                    | Violin         | violin        | reed                           |
| greek-08                | chord       | Still accordion                   | Guitar         | nylonGuitar   | accordion                      |
| greek-09                | lead        | Soft window bell                  | Mandolin       | mandolin      | bell                           |
| greek-09                | chord       | Breathing accordion               | Guitar         | nylonGuitar   | accordion                      |
| greek-10                | chord       | Low accordion                     | Guitar         | nylonGuitar   | accordion                      |
| hawaiian-01             | hat         | Brushed air                       | Shaker         | shaker        | brushed                        |
| hawaiian-02             | hat         | Brushed air                       | Shaker         | shaker        | brushed                        |
| hawaiian-03             | hat         | Brushed air                       | Shaker         | shaker        | brushed                        |
| hawaiian-05             | hat         | Brushed air                       | Shaker         | shaker        | brushed                        |
| hawaiian-06             | bass        | Round low strings                 | Bass           | fingerBass    | strings                        |
| hawaiian-06             | brush       | Light brushed pulse               | Shaker         | shaker        | brushed                        |
| hawaiian-07             | shaker      | Fine brushed offbeats             | Shaker         | shaker        | brushed                        |
| hawaiian-08             | lead        | Clear string harmonics            | Marimba        | marimba       | string                         |
| hawaiian-09             | brush       | A little brushed motion           | Shaker         | shaker        | brushed                        |
| hawaiian-10             | lead        | Rounded organ melody              | Piano          | piano         | organ                          |
| highlife-01             | lead        | Rounded horn lead                 | Flute          | flute         | horn                           |
| highlife-01             | kick        | Soft kick                         | Congas         | congas        | kick                           |
| highlife-01             | snare       | Dry rim-like snare                | Djembe         | djembe        | snare                          |
| highlife-01             | hat         | Bell-pattern hat                  | Shaker         | shaker        | hat                            |
| highlife-02             | lead        | Soft electric piano               | Piano          | piano         | electric piano                 |
| highlife-02             | kick        | Soft kick                         | Congas         | congas        | kick                           |
| highlife-02             | snare       | Dry rim-like snare                | Djembe         | djembe        | snare                          |
| highlife-02             | hat         | Bell-pattern hat                  | Shaker         | shaker        | hat                            |
| highlife-03             | kick        | Soft kick                         | Congas         | congas        | kick                           |
| highlife-03             | hat         | Bell-pattern hat                  | Shaker         | shaker        | hat                            |
| highlife-04             | kick        | Soft kick                         | Congas         | congas        | kick                           |
| highlife-04             | snare       | Dry rim-like snare                | Djembe         | djembe        | snare                          |
| highlife-04             | hat         | Bell-pattern hat                  | Shaker         | shaker        | hat                            |
| highlife-05             | lead        | Warm drawbar organ                | Piano          | piano         | drawbar, organ                 |
| highlife-05             | kick        | Soft kick                         | Congas         | congas        | kick                           |
| highlife-05             | snare       | Dry rim-like snare                | Djembe         | djembe        | snare                          |
| highlife-05             | hat         | Bell-pattern hat                  | Shaker         | shaker        | hat                            |
| highlife-06             | horn        | Soft horn melody                  | Guitar         | cleanGuitar   | horn                           |
| highlife-06             | kick        | kick                              | Congas         | congas        | kick                           |
| highlife-06             | snare       | snare                             | Djembe         | djembe        | snare                          |
| highlife-06             | hat         | Bell rhythm · hat                 | Shaker         | shaker        | hat                            |
| highlife-07             | horn        | Low horn joining the duet         | Flute          | flute         | horn                           |
| highlife-07             | kick        | kick                              | Congas         | congas        | kick                           |
| highlife-07             | snare       | snare                             | Djembe         | djembe        | snare                          |
| highlife-07             | hat         | Bell rhythm · hat                 | Shaker         | shaker        | hat                            |
| highlife-08             | organ       | Rounded organ refrain             | Piano          | piano         | organ                          |
| highlife-08             | horn        | Horn between the phrases          | Flute          | flute         | horn                           |
| highlife-08             | kick        | kick                              | Congas         | congas        | kick                           |
| highlife-08             | snare       | snare                             | Djembe         | djembe        | snare                          |
| highlife-08             | hat         | Bell rhythm · hat                 | Shaker         | shaker        | hat                            |
| highlife-09             | kick        | kick                              | Congas         | congas        | kick                           |
| highlife-09             | snare       | snare                             | Djembe         | djembe        | snare                          |
| highlife-09             | hat         | Bell rhythm · hat                 | Shaker         | shaker        | hat                            |
| highlife-10             | bed         | Final layer · organ harmony       | Piano          | piano         | organ                          |
| highlife-10             | kick        | kick                              | Congas         | congas        | kick                           |
| highlife-10             | snare       | snare                             | Djembe         | djembe        | snare                          |
| highlife-10             | hat         | Bell rhythm · hat                 | Shaker         | shaker        | hat                            |
| hip-hop-02              | lead        | Muted string sample               | Choir          | choir         | string                         |
| hip-hop-04              | lead        | Small drawbar organ               | Choir          | choir         | drawbar, organ                 |
| hip-hop-04              | counter     | Rounded reed counterline          | Supersaw       | supersaw      | reed                           |
| hip-hop-07              | answer      | Small organ replies               | Piano          | piano         | organ                          |
| hip-hop-08              | lead        | Muted bowed ribbon                | Choir          | choir         | bowed                          |
| hip-hop-09              | answer      | Hushed organ answers              | Piano          | piano         | organ                          |
| hip-hop-10              | lead        | Amber drawbar melody              | Piano          | piano         | drawbar                        |
| holiday-02              | lead        | Midnight reed                     | Violin         | violin        | reed                           |
| holiday-04              | lead        | Cedar organ                       | Accordion      | accordion     | organ                          |
| holiday-04              | answer      | Ascending strings                 | Choir          | choir         | strings                        |
| holiday-07              | lead        | Ribbon brass                      | Violin         | violin        | brass                          |
| holiday-07              | kick        | March kick                        | Cajón          | cajon         | kick                           |
| holiday-08              | snare       | Paper clap                        | Snare          | snareDrum     | clap                           |
| holiday-09              | lead        | Postcard organ                    | Piano          | piano         | organ                          |
| holiday-09              | warm        | Velour strings                    | Choir          | choir         | strings                        |
| holiday-09              | kick        | Dancehall kick                    | Cajón          | cajon         | kick                           |
| holiday-10              | warm        | Candlelit strings                 | Choir          | choir         | strings                        |
| holiday-14              | chime       | Low organ answers                 | Piano          | piano         | organ                          |
| house-02                | lead        | Satin electric piano              | Piano          | piano         | electric piano                 |
| house-04                | lead        | Lantern chimes                    | Marimba        | marimba       | chimes                         |
| house-05                | lead        | Pinball organ                     | Choir          | choir         | pinball organ                  |
| house-06                | lead        | Sunlit electric piano             | Piano          | piano         | electric piano                 |
| house-08                | lead        | Suspended glass bell              | Marimba        | marimba       | bell                           |
| house-10                | lead        | Low drawbar beacon                | Choir          | choir         | drawbar                        |
| house-12                | lead        | Terrace electric piano            | Piano          | piano         | electric piano                 |
| house-14                | lead        | Bright drawbar lead               | Piano          | piano         | drawbar                        |
| house-15                | answer      | High electric piano replies       | Piano          | piano         | electric piano                 |
| indian-classical-02     | lead        | Soft bowed voice                  | Sitar          | sitar         | bowed                          |
| indian-classical-03     | lead        | Soft reed voice                   | Sitar 1        | sitar         | reed                           |
| indian-classical-03     | undertone   | Low answering reed                | Sitar 2        | sitar         | reed                           |
| indian-classical-04     | lead        | Rounded mallet voice              | Sitar          | sitar         | mallet                         |
| indian-classical-05     | lead        | Velvet struck-string voice        | Sitar          | sitar         | struck                         |
| indian-classical-07     | lead        | Soft reed melody                  | Sitar          | sitar         | reed                           |
| indian-classical-08     | lead        | Rounded struck-string melody      | Sitar          | sitar         | struck                         |
| indian-classical-09     | lead        | Rounded bell calls                | Sitar          | sitar         | bell                           |
| irish-folk-01           | lead        | Soft tin whistle                  | Fiddle         | fiddle        | whistle                        |
| irish-folk-01           | low         | Low bouzouki strings              | Double bass    | doubleBass    | bouzouki                       |
| irish-folk-02           | partner     | Tin whistle in unison             | Fiddle         | fiddle        | whistle                        |
| irish-folk-02           | low         | Low bouzouki strings              | Double bass    | doubleBass    | bouzouki                       |
| irish-folk-03           | low         | Low bouzouki strings              | Double bass    | doubleBass    | bouzouki                       |
| irish-folk-04           | low         | Low bouzouki strings              | Double bass    | doubleBass    | bouzouki                       |
| irish-folk-05           | wind        | Tin whistle — B section           | Fiddle         | fiddle        | whistle                        |
| irish-folk-05           | low         | Low bouzouki strings              | Double bass    | doubleBass    | bouzouki                       |
| irish-folk-06           | bass        | Low string                        | Bass           | fingerBass    | string                         |
| irish-folk-07           | whistle     | Low whistle                       | Fiddle 1       | fiddle        | whistle                        |
| irish-folk-07           | fiddle      | Fiddle beside the whistle         | Fiddle 2       | fiddle        | whistle                        |
| irish-folk-08           | whistle     | Soft answering whistle            | Bagpipe        | bagpipe       | whistle                        |
| irish-folk-09           | whistle     | Whistle response                  | Accordion      | accordion     | whistle                        |
| irish-folk-09           | bass        | Low string                        | Bass           | fingerBass    | string                         |
| italian-tarantella-04   | bass        | Plucked bass                      | Bass           | tuba          | plucked                        |
| j-pop-anime-01          | lead        | Cloudglass square lead            | Saxophone      | saxophone     | square                         |
| j-pop-anime-01          | strings     | Sustained strings                 | Choir          | choir         | strings                        |
| j-pop-anime-02          | reply       | Rainlight square reply            | Saxophone      | saxophone     | square                         |
| j-pop-anime-02          | strings     | Sustained strings                 | Choir          | choir         | strings                        |
| j-pop-anime-03          | lead        | Frost bell                        | Marimba        | marimba       | bell                           |
| j-pop-anime-03          | ray         | Soft square rays                  | Flute          | flute         | square                         |
| j-pop-anime-03          | strings     | Sustained strings                 | Choir          | choir         | strings                        |
| j-pop-anime-04          | warm        | Square ribbon counterline         | Saxophone      | saxophone     | square                         |
| j-pop-anime-05          | lead        | Paper flute organ                 | Flute          | flute         | flute organ                    |
| j-pop-anime-05          | beam        | Sunbeam square counterline        | Saxophone      | saxophone     | square                         |
| j-pop-anime-05          | strings     | Sustained strings                 | Choir          | choir         | strings                        |
| j-pop-anime-07          | strings     | String harmony                    | Choir          | choir         | string                         |
| j-pop-anime-08          | counter     | Square-lead replies               | Violin         | violin        | square                         |
| j-pop-anime-08          | strings     | String harmony                    | Choir          | choir         | string                         |
| j-pop-anime-09          | square      | Soft square horizon               | Flute          | flute         | square                         |
| j-pop-anime-10          | lead        | Organ caller                      | Piano          | piano         | organ                          |
| j-pop-anime-10          | counter     | Square responder                  | Violin         | violin        | square                         |
| j-pop-anime-10          | strings     | String harmony                    | Choir          | choir         | string                         |
| japanese-city-pop-02    | strings     | strings                           | Choir          | choir         | strings                        |
| japanese-city-pop-04    | strings     | strings                           | Choir          | choir         | strings                        |
| japanese-city-pop-06    | strings2    | String cushion 2                  | Choir          | choir         | string                         |
| japanese-city-pop-07    | strings1    | String cushion 1                  | Choir          | choir         | string                         |
| japanese-city-pop-08    | strings2    | String cushion 2                  | Choir          | choir         | string                         |
| japanese-city-pop-09    | strings1    | String cushion 1                  | Choir          | choir         | string                         |
| japanese-city-pop-10    | strings1    | String cushion 1                  | Choir          | choir         | string                         |
| japanese-traditional-01 | strings     | Lower plucked reply               | Shakuhachi     | shakuhachi    | plucked                        |
| japanese-traditional-02 | koto        | Quiet plucked crossings           | Shakuhachi     | shakuhachi    | plucked                        |
| japanese-traditional-03 | silk        | Soft struck-string melody         | Koto           | koto          | struck                         |
| japanese-traditional-04 | lowFlute    | Low flute registration            | Koto           | koto          | flute                          |
| japanese-traditional-05 | wood        | Woody struck-string lead          | Koto           | koto          | struck                         |
| japanese-traditional-07 | strings     | Lower plucked strings             | Shakuhachi     | shakuhachi    | strings, plucked               |
| japanese-traditional-09 | koto        | Bright struck-string glints       | Koto           | koto          | struck                         |
| japanese-traditional-09 | strings     | Lower plucked strings             | Shakuhachi     | shakuhachi    | strings, plucked               |
| japanese-traditional-10 | strings     | Lower plucked strings             | Shakuhachi     | shakuhachi    | strings, plucked               |
| jazz-lounge-07          | answer      | Porcelain chimes                  | Marimba        | marimba       | chimes                         |
| jazz-lounge-15          | lead        | Breathy reed melody               | Trumpet        | trumpet       | reed                           |
| jazz-lounge-20          | lead        | Velvet reed                       | Trumpet        | trumpet       | reed                           |
| k-pop-01                | keys        | Warm electric piano answers       | Piano          | piano         | electric piano                 |
| k-pop-02                | piano       | Open electric piano melody        | Piano          | piano         | electric piano                 |
| k-pop-04                | organ       | Bubbly drawbar melody             | Piano          | piano         | drawbar                        |
| k-pop-05                | bell        | Silver FM bell theme              | Glockenspiel   | glockenspiel  | fm                             |
| klezmer-01              | kick        | Soft bass drum                    | Toms           | toms          | bass drum                      |
| klezmer-02              | kick        | Soft bass drum                    | Toms           | toms          | bass drum                      |
| klezmer-03              | kick        | Soft bass drum                    | Toms           | toms          | bass drum                      |
| klezmer-04              | kick        | Soft bass drum                    | Toms           | toms          | bass drum                      |
| klezmer-05              | kick        | Soft bass drum                    | Toms           | toms          | bass drum                      |
| klezmer-06              | brush       | Dry brush taps                    | Tambourine     | tambourine    | brush                          |
| klezmer-07              | brush       | Dry brush taps                    | Tambourine     | tambourine    | brush                          |
| klezmer-08              | brush       | Dry brush taps                    | Tambourine     | tambourine    | brush                          |
| klezmer-09              | brush       | Dry brush taps                    | Tambourine     | tambourine    | brush                          |
| klezmer-10              | brush       | Dry brush taps                    | Tambourine     | tambourine    | brush                          |
| kora-west-africa-02     | lead        | Clear bell call                   | Marimba        | marimba       | bell                           |
| kora-west-africa-03     | lead        | Rounded electric piano            | Piano          | piano         | electric piano                 |
| kora-west-africa-04     | lead        | Soft flute-register organ         | Flute          | flute         | flute-register organ           |
| kora-west-africa-07     | lead        | Rounded electric keys             | Piano          | piano         | electric keys                  |
| kora-west-africa-08     | lead        | Soft reed pulse                   | Guitar         | cleanGuitar   | reed                           |
| kora-west-africa-09     | lead        | Warm glass bells                  | Marimba        | marimba       | bells                          |
| kora-west-africa-10     | lead        | Reed call                         | Kora           | kora          | reed                           |
| korean-traditional-02   | ground      | Low strings                       | Bass           | fingerBass    | strings                        |
| korean-traditional-05   | song        | Warm single bowed string          | Choir          | choir         | bowed, string                  |
| korean-traditional-05   | ground      | Light low-string pulse            | Bass           | fingerBass    | string                         |
| korean-traditional-06   | bow         | Haegeum answers                   | Flute          | flute         | haegeum                        |
| korean-traditional-06   | snare       | Janggu bright skin                | Woodblock      | woodblock     | janggu, skin                   |
| korean-traditional-07   | lead        | Haegeum cantilena                 | Clarinet       | clarinet      | haegeum                        |
| korean-traditional-07   | snare       | Janggu bright skin                | Woodblock      | woodblock     | janggu, skin                   |
| korean-traditional-08   | lead        | Small bronze bell melody          | Marimba        | marimba       | bell                           |
| korean-traditional-08   | bow         | Haegeum thread                    | Clarinet       | clarinet      | haegeum                        |
| korean-traditional-08   | snare       | Janggu bright skin                | Woodblock      | woodblock     | janggu, skin                   |
| korean-traditional-09   | bow         | Haegeum high reflection           | Clarinet       | clarinet      | haegeum                        |
| korean-traditional-09   | snare       | Janggu bright skin                | Woodblock      | woodblock     | janggu, skin                   |
| korean-traditional-10   | lead        | Soft reed melody                  | String section | stringSection | reed                           |
| korean-traditional-10   | bow         | Haegeum bridge answer             | Clarinet       | clarinet      | haegeum                        |
| korean-traditional-10   | snare       | Janggu bright skin                | Woodblock      | woodblock     | janggu, skin                   |
| light-electronic-03     | lead        | Faded FM keys                     | Piano          | piano         | fm                             |
| light-electronic-05     | lead        | Rounded sine-organ                | Piano 1        | piano         | organ, sine                    |
| light-electronic-05     | counter     | Felt FM reply                     | Piano 2        | piano         | fm                             |
| light-electronic-08     | lead        | Porcelain bell                    | Marimba        | marimba       | bell                           |
| light-electronic-09     | lead        | Bright FM keys                    | Piano          | piano         | fm                             |
| light-electronic-12     | lead        | Soft FM ribbon                    | Piano          | piano         | fm                             |
| light-electronic-13     | lead        | Frosted sine bell                 | Marimba        | marimba       | bell, sine                     |
| light-electronic-14     | reply       | FM brackets                       | Piano          | piano         | fm                             |
| light-electronic-15     | lead        | Sine lantern                      | Piano          | piano         | sine                           |
| light-electronic-15     | reply       | Small reflected bells             | Marimba        | marimba       | bells                          |
| light-electronic-20     | lead        | Sine sail                         | Choir          | choir         | sine                           |
| light-electronic-20     | answer      | Far chimes                        | Marimba        | marimba       | chimes                         |
| lofi-03                 | lead        | Flute organ                       | Flute          | flute         | flute organ                    |
| lofi-03                 | air         | Distant strings                   | Choir          | choir         | strings                        |
| lofi-05                 | lead        | Wooden bell                       | Marimba        | marimba       | bell                           |
| lofi-08                 | lead        | Reed organ                        | Piano          | piano         | reed organ                     |
| lofi-09                 | lead        | Soft ceramic bell                 | Marimba        | marimba       | bell                           |
| lofi-15                 | lead        | Small wooden organ                | Piano          | piano         | organ                          |
| mariachi-01             | trumpet     | Trumpet - cantabile               | Violin 1       | violin        | trumpet                        |
| mariachi-01             | thirds      | Trumpet - harmony                 | Violin 2       | violin        | trumpet                        |
| mariachi-01             | violin      | Violin - singing line             | Trumpet        | trumpet       | violin                         |
| mariachi-01             | canopy      | Violin section - held harmony     | Guitar         | nylonGuitar   | violin                         |
| mariachi-02             | trumpet     | Trumpet - cantabile               | Violin         | violin        | trumpet                        |
| mariachi-02             | violin      | Violin - singing line             | Trumpet        | trumpet       | violin                         |
| mariachi-02             | canopy      | Violin section - held harmony     | Guitar         | steelGuitar   | violin                         |
| mariachi-03             | trumpet     | Trumpet - cantabile               | Violin 1       | violin        | trumpet                        |
| mariachi-03             | thirds      | Trumpet - harmony                 | Violin 2       | violin        | trumpet                        |
| mariachi-04             | thirds      | Trumpet - harmony                 | Violin         | violin        | trumpet                        |
| mariachi-04             | violin      | Violin - singing line             | Trumpet        | trumpet       | violin                         |
| mariachi-04             | canopy      | Violin section - held harmony     | Guitar         | steelGuitar   | violin                         |
| mariachi-05             | canopy      | Violin section - held harmony     | Guitar         | nylonGuitar   | violin                         |
| mariachi-06             | trumpet     | Trumpet                           | Violin         | violin        | trumpet                        |
| mariachi-08             | thirds      | Trumpet thirds                    | Violin         | violin        | trumpet                        |
| mariachi-09             | trumpet     | Trumpet                           | Violin         | violin        | trumpet                        |
| mariachi-09             | violin      | Bowed violin                      | Trumpet        | trumpet       | bowed, violin                  |
| mariachi-09             | strings     | Violin cushion                    | Guitar         | nylonGuitar   | violin                         |
| mariachi-10             | strings     | Violin cushion                    | Guitar         | nylonGuitar   | violin                         |
| mbira-01                | kutsinhira  | Kutsinhira — answering bells      | Marimba        | marimba       | bells                          |
| mbira-02                | lead        | Kushaura — soft moon bells        | Marimba        | marimba       | bells                          |
| mbira-03                | lead        | Kushaura — warm electric tines    | Piano          | piano         | electric tines                 |
| mbira-03                | kutsinhira  | Kutsinhira — low wood plucks      | Marimba        | marimba       | plucks                         |
| mbira-04                | lead        | Hollow pulse keys — lead          | Flute          | flute         | keys                           |
| mbira-05                | lead        | Rounded organ — singing line      | Marimba 1      | marimba       | organ                          |
| mbira-05                | kushaura    | Kushaura — lower plucked tines    | Marimba 2      | marimba       | plucked                        |
| mbira-05                | kutsinhira  | Kutsinhira — shaded bell tines    | Marimba 3      | marimba       | bell                           |
| mbira-06                | melody      | Soft electric tines               | Piano          | piano         | electric tines                 |
| mbira-08                | melody      | Clear bell tines                  | Marimba        | marimba       | bell                           |
| mbira-08                | kutsinhira  | Kutsinhira - answering tines      | Piano          | piano         | tines                          |
| mbira-09                | melody      | Warm hollow organ                 | Marimba 1      | marimba       | organ                          |
| mbira-09                | answer      | Bell afterimage                   | Marimba 2      | marimba       | bell                           |
| meditation-02           | lead        | Felt electric piano               | Piano 1        | piano         | electric piano                 |
| meditation-02           | floor       | Quiet reed drone                  | Piano 2        | piano         | reed                           |
| meditation-04           | lead        | Breathy flute organ               | Flute          | flute         | flute organ                    |
| meditation-10           | lead        | Reed flute                        | Flute          | flute         | reed                           |
| meditation-12           | lead        | Felt electric piano               | Piano          | piano         | electric piano                 |
| meditation-13           | breathLine  | Soft answering reed               | String section | stringSection | reed                           |
| meditation-14           | lead        | Breath flute organ                | Flute          | flute         | flute organ                    |
| meditation-17           | lead        | Felt tine melody                  | Piano          | piano         | tine                           |
| meditation-19           | lead        | Breathy flute organ               | Flute          | flute         | flute organ                    |
| mongolian-steppe-01     | lead        | Bowed reed melody                 | Viola          | viola         | reed                           |
| mongolian-steppe-02     | lead        | Open reed melody                  | Choir          | choir         | reed                           |
| mongolian-steppe-02     | hat         | Dry string-side pulse             | Shaker         | shaker        | string                         |
| mongolian-steppe-05     | lead        | Soft bell-edged keys              | Piano          | piano         | bell                           |
| mongolian-steppe-06     | air         | Light brushed pulse               | Shaker         | shaker        | brushed                        |
| mongolian-steppe-07     | lead        | Warm wooden organ song            | Cello          | cello         | organ                          |
| mongolian-steppe-10     | lead        | Single bowed string melody        | Choir          | choir         | bowed, string                  |
| mongolian-steppe-10     | bow         | Low square bow answer             | Viola          | viola         | square                         |
| music-box-08            | ripple      | Quiet tine ripples                | Piano          | piano         | tine                           |
| music-box-11            | arp         | Rocking wooden keys               | Harp           | harp          | keys                           |
| music-box-11            | answer      | Distant answering tines           | Piano          | piano         | tines                          |
| music-box-12            | arp         | Rocking wooden keys               | Guitar         | nylonGuitar   | keys                           |
| music-box-13            | answer      | Distant answering tines           | Piano          | piano         | tines                          |
| music-box-14            | arp         | Rocking wooden keys               | Guitar         | nylonGuitar   | keys                           |
| music-box-14            | answer      | Distant answering tines           | Piano          | piano         | tines                          |
| music-box-15            | arp         | Rocking wooden keys               | Harp           | harp          | keys                           |
| music-box-15            | answer      | Distant answering tines           | Piano          | piano         | tines                          |
| music-box-16            | answer      | Soft answering tines              | Piano          | piano         | tines                          |
| neo-soul-14             | reply       | Breath of strings                 | Choir          | choir         | strings                        |
| neo-soul-17             | lead        | Muted ribbon synth                | Saxophone      | saxophone     | synth                          |
| nordic-folk-02          | tick        | Dry brush                         | Shaker         | shaker        | brush                          |
| nordic-folk-04          | air         | Soft recorder voice               | Clarinet       | clarinet      | recorder                       |
| nordic-folk-05          | tick        | A little string brush             | Shaker         | shaker        | string, brush                  |
| okinawan-01             | bass        | Round low string                  | Bass           | fingerBass    | string                         |
| okinawan-01             | hand        | Soft hand drum                    | Woodblock      | woodblock     | hand drum                      |
| okinawan-02             | reply       | Warm string reply                 | Shakuhachi     | shakuhachi    | string                         |
| okinawan-03             | bass        | Low rounded string                | Bass           | fingerBass    | string                         |
| okinawan-03             | hand        | Palm on the skin                  | Woodblock      | woodblock     | skin                           |
| okinawan-04             | lead        | Warm reed line                    | Shakuhachi     | shakuhachi    | reed                           |
| okinawan-05             | string      | Bright string answers             | Shakuhachi     | shakuhachi    | string                         |
| okinawan-05             | hand        | Small low hand drum               | Woodblock      | woodblock     | hand drum                      |
| okinawan-06             | lead        | Bright picked melody              | Shakuhachi     | shakuhachi    | picked                         |
| okinawan-06             | hand        | Low hand drum                     | Woodblock      | woodblock     | hand drum                      |
| okinawan-06             | air         | Soft time brush                   | Shaker         | shaker        | brush                          |
| okinawan-07             | lead        | Pearled electric keys             | Koto           | koto          | electric keys                  |
| okinawan-07             | click       | Small wooden claps                | Woodblock      | woodblock     | claps                          |
| okinawan-08             | lead        | Bright struck-string lead         | Shakuhachi 1   | shakuhachi    | string, struck                 |
| okinawan-08             | reply       | Agile picked answers              | Shakuhachi 2   | shakuhachi    | picked                         |
| okinawan-10             | lead        | Crisp drawbar melody              | Koto           | koto          | drawbar                        |
| okinawan-10             | hand        | Low hand-drum bounce              | Woodblock      | woodblock     | hand-drum                      |
| pastoral-02             | lead        | Willow reed                       | Flute          | flute         | reed                           |
| pastoral-02             | strings     | Fiddle cushion                    | Choir          | choir         | fiddle                         |
| pastoral-04             | lead        | Soft flute organ                  | Flute          | flute         | flute organ                    |
| pastoral-04             | bass        | Quiet low strings                 | Bass           | fingerBass    | strings                        |
| pastoral-06             | bass        | Warm low strings                  | Bass           | fingerBass    | strings                        |
| pastoral-07             | lead        | Quiet reed                        | Piano          | piano         | reed                           |
| pastoral-07             | strings     | Woven strings                     | Choir          | choir         | strings                        |
| pastoral-08             | lead        | Wooden bell                       | Marimba        | marimba       | bell                           |
| pastoral-09             | strings     | Warm bowed bed                    | Choir          | choir         | bowed                          |
| pastoral-10             | answer      | Soft reed countermelody           | Piano          | piano         | reed                           |
| pastoral-10             | strings     | Sunlit strings                    | Choir          | choir         | strings                        |
| pastoral-12             | strings     | Open string bed                   | Choir          | choir         | string                         |
| pastoral-13             | bass        | Mossy low strings                 | Bass           | fingerBass    | strings                        |
| pastoral-14             | strings     | Low mist strings                  | Choir          | choir         | strings                        |
| pastoral-15             | strings     | Soft field strings                | Choir          | choir         | strings                        |
| pastoral-16             | answer      | Distant reed                      | Piano          | piano         | reed                           |
| pastoral-16             | strings     | Warm strings                      | Choir          | choir         | strings                        |
| pastoral-17             | lead        | Soft flute organ                  | Flute          | flute         | flute organ                    |
| pastoral-17             | strings     | Low bowed harmony                 | Choir          | choir         | bowed                          |
| pastoral-19             | strings     | Small string band                 | Choir          | choir         | string                         |
| pastoral-19             | bass        | Nimble low strings                | Bass           | fingerBass    | strings                        |
| pastoral-20             | strings     | Quiet bowed chords                | Choir          | choir         | bowed                          |
| persian-01              | ney         | Air through reeds                 | Viola          | viola         | reeds                          |
| persian-03              | santur      | Soft hammered strings             | Harp           | harp          | hammered                       |
| persian-04              | air         | Low reed shadows                  | Viola          | viola         | reed                           |
| persian-09              | lead        | Open reed caller                  | Viola          | viola         | reed                           |
| persian-09              | reply       | Bright hammered reply             | Oud            | oud           | hammered                       |
| polka-waltz-01          | strings     | strings                           | Choir          | choir         | strings                        |
| polka-waltz-03          | strings     | strings                           | Choir          | choir         | strings                        |
| polka-waltz-04          | strings     | strings                           | Choir          | choir         | strings                        |
| polka-waltz-05          | strings     | strings                           | Choir          | choir         | strings                        |
| polka-waltz-06          | strings     | Refrain strings                   | Choir          | choir         | strings                        |
| polka-waltz-07          | veil        | Bridge strings                    | Choir          | choir         | strings                        |
| polka-waltz-08          | lead        | Warm glass bells                  | Marimba        | marimba       | bells                          |
| polka-waltz-08          | canopy      | Opening string canopy             | Choir          | choir         | string                         |
| polka-waltz-09          | halo        | Harmonic string halo              | Choir          | choir         | string                         |
| polka-waltz-10          | veil        | Evening strings                   | Choir          | choir         | strings                        |
| reggae-02               | air         | Tape-soft strings                 | Choir          | choir         | strings                        |
| reggae-04               | air         | Bridge string glow                | Choir          | choir         | string                         |
| reggae-06               | hat         | Offbeat shaker                    | Hat            | hiHat         | shaker                         |
| reggae-07               | hat         | Offbeat shaker                    | Hat            | hiHat         | shaker                         |
| reggae-08               | hat         | Offbeat shaker                    | Hat            | hiHat         | shaker                         |
| reggae-09               | hat         | Offbeat shaker                    | Hat            | hiHat         | shaker                         |
| reggae-10               | hat         | Offbeat shaker                    | Hat            | hiHat         | shaker                         |
| reggae-11               | answer      | Chorus bell flecks                | Marimba        | marimba       | bell                           |
| reggae-12               | lead        | Bell caller                       | Marimba        | marimba       | bell                           |
| reggae-13               | lead        | Rounded brass pulse               | Clarinet       | clarinet      | brass                          |
| reggae-14               | glass       | Glass-chip replies                | Marimba        | marimba       | chip                           |
| reggae-15               | strings     | Rising string line                | Choir          | choir         | string                         |
| reggae-17               | lead        | Round toy bells                   | Marimba        | marimba       | bells                          |
| reggae-19               | chime       | Distant bell tag                  | Marimba        | marimba       | bell                           |
| reggaeton-04            | pad         | Still organ harmony               | Choir          | choir         | organ                          |
| reggaeton-05            | lead        | Letter electric piano             | Piano          | piano         | electric piano                 |
| reggaeton-05            | answer      | Velvet organ replies              | Choir          | choir         | organ                          |
| reggaeton-07            | lead        | Mellow organ hook                 | Choir          | choir         | organ                          |
| reggaeton-08            | lead        | Warm electric piano hook          | Piano          | piano         | electric piano                 |
| reggaeton-08            | pad         | Amber synth cushion               | Choir          | choir         | synth                          |
| reggaeton-09            | pad         | Open synth sky                    | String section | stringSection | synth                          |
| reggaeton-10            | pad         | Low soft synth                    | String section | stringSection | synth                          |
| samba-06                | bass        | Low string bass                   | Bass           | fingerBass    | string bass                    |
| samba-06                | reply       | Little bell replies               | Marimba        | marimba       | bell                           |
| samba-08                | bass        | Low string bass                   | Bass           | fingerBass    | string bass                    |
| samba-08                | reply       | Electric piano response           | Piano          | piano         | electric piano                 |
| slavic-folk-01          | bass        | Low strings                       | Bass           | fingerBass    | strings                        |
| slavic-folk-01          | brush       | Light brush                       | Tambourine     | tambourine    | brush                          |
| slavic-folk-02          | bass        | Low strings                       | Bass           | fingerBass    | strings                        |
| slavic-folk-02          | brush       | Light brush                       | Tambourine     | tambourine    | brush                          |
| slavic-folk-03          | bass        | Low strings                       | Bass           | fingerBass    | strings                        |
| slavic-folk-03          | brush       | Light brush                       | Tambourine     | tambourine    | brush                          |
| slavic-folk-04          | brush       | Light brush                       | Tambourine     | tambourine    | brush                          |
| slavic-folk-05          | brush       | Light brush                       | Tambourine     | tambourine    | brush                          |
| slavic-folk-06          | bass        | Low string bass                   | Bass           | fingerBass    | string bass                    |
| slavic-folk-06          | brush       | Dry rim brush                     | Tambourine     | tambourine    | brush                          |
| slavic-folk-07          | bass        | Low string bass                   | Bass           | fingerBass    | string bass                    |
| slavic-folk-07          | brush       | Dry rim brush                     | Tambourine     | tambourine    | brush                          |
| slavic-folk-08          | bass        | Low string bass                   | Bass           | fingerBass    | string bass                    |
| slavic-folk-08          | brush       | Dry rim brush                     | Tambourine     | tambourine    | brush                          |
| slavic-folk-09          | brush       | Dry rim brush                     | Tambourine     | tambourine    | brush                          |
| slavic-folk-10          | bass        | Low string bass                   | Bass           | fingerBass    | string bass                    |
| slavic-folk-10          | brush       | Dry rim brush                     | Tambourine     | tambourine    | brush                          |
| solo-keys-08            | reply       | Flute organ · answer              | Flute          | flute         | flute organ                    |
| solo-keys-15            | melody      | Electric piano — call             | Piano 1        | piano         | electric piano                 |
| solo-keys-15            | answer      | Organ — response                  | Harpsichord 1  | harpsichord   | organ                          |
| solo-keys-15            | bass        | Electric piano — bass             | Bass 1         | piano         | electric piano                 |
| solo-keys-15            | inner       | Electric piano — chord voice      | Piano 2        | piano         | electric piano                 |
| solo-keys-15            | upper       | Electric piano — upper chord      | Piano 3        | piano         | electric piano                 |
| solo-keys-15            | organ_bass  | Organ — bass                      | Bass 2         | doubleBass    | organ                          |
| solo-keys-15            | organ_inner | Organ — inner chord               | Harpsichord 2  | harpsichord   | organ                          |
| solo-keys-15            | organ_upper | Organ — upper chord               | Harpsichord 3  | harpsichord   | organ                          |
| south-african-01        | reply       | Guitar replies                    | Piano          | piano         | guitar                         |
| south-african-01        | kick        | Soft kick                         | Congas         | congas        | kick                           |
| south-african-01        | hat         | Shaker hat                        | Shaker         | shaker        | hat                            |
| south-african-02        | lead        | Mellow electric piano             | Piano          | piano         | electric piano                 |
| south-african-02        | kick        | Soft kick                         | Congas         | congas        | kick                           |
| south-african-02        | hat         | Shaker hat                        | Shaker         | shaker        | hat                            |
| south-african-03        | lead        | Warm drawbar organ                | Piano          | piano         | drawbar, organ                 |
| south-african-03        | kick        | Soft kick                         | Congas         | congas        | kick                           |
| south-african-03        | hat         | Shaker hat                        | Shaker         | shaker        | hat                            |
| south-african-04        | kick        | Soft kick                         | Congas         | congas        | kick                           |
| south-african-04        | hat         | Shaker hat                        | Shaker         | shaker        | hat                            |
| south-african-05        | kick        | Soft kick                         | Congas         | congas        | kick                           |
| south-african-05        | hat         | Shaker hat                        | Shaker         | shaker        | hat                            |
| south-african-06        | lead        | Reflective electric piano         | Piano          | piano         | electric piano                 |
| south-african-06        | kick        | Soft kick                         | Congas         | congas        | kick                           |
| south-african-06        | snare       | Rim-like snare                    | Djembe         | djembe        | snare                          |
| south-african-06        | hat         | Shaker hat                        | Shaker         | shaker        | hat                            |
| south-african-07        | guitar      | Electric piano replies            | Piano          | piano         | electric piano                 |
| south-african-07        | kick        | Round kick                        | Congas         | congas        | kick                           |
| south-african-07        | hat         | Shaker hat                        | Shaker         | shaker        | hat                            |
| south-african-08        | lead        | Soft glass bell                   | Marimba        | marimba       | bell                           |
| south-african-09        | lead        | Light organ melody                | Piano          | piano         | organ                          |
| south-african-09        | kick        | Small round kick                  | Congas         | congas        | kick                           |
| south-african-09        | hat         | Shaker hat                        | Shaker         | shaker        | hat                            |
| south-african-10        | kick        | Steady soft kick                  | Congas         | congas        | kick                           |
| suspense-06             | kick        | Muted kick                        | Timpani        | timpani       | kick                           |
| suspense-07             | kick        | Muted kick                        | Timpani        | timpani       | kick                           |
| suspense-08             | kick        | Muted kick                        | Timpani        | timpani       | kick                           |
| suspense-09             | kick        | Muted kick                        | Timpani        | timpani       | kick                           |
| suspense-10             | kick        | Muted kick                        | Timpani        | timpani       | kick                           |
| suspense-11             | kick        | kick                              | Timpani        | timpani       | kick                           |
| suspense-11             | snare       | snare                             | Toms           | toms          | snare                          |
| suspense-11             | hat         | hat                               | Shaker         | shaker        | hat                            |
| suspense-12             | lead        | Pocket reed organ                 | Piano          | piano         | reed organ                     |
| suspense-12             | kick        | kick                              | Timpani        | timpani       | kick                           |
| suspense-12             | snare       | snare                             | Toms           | toms          | snare                          |
| suspense-12             | hat         | hat                               | Shaker         | shaker        | hat                            |
| suspense-13             | kick        | kick                              | Timpani        | timpani       | kick                           |
| suspense-13             | snare       | snare                             | Toms           | toms          | snare                          |
| suspense-13             | hat         | hat                               | Shaker         | shaker        | hat                            |
| suspense-14             | kick        | kick                              | Timpani        | timpani       | kick                           |
| suspense-14             | snare       | snare                             | Toms           | toms          | snare                          |
| suspense-14             | hat         | hat                               | Shaker         | shaker        | hat                            |
| suspense-15             | lead        | Tine-key dancer                   | Piano          | piano         | tine                           |
| suspense-15             | kick        | kick                              | Timpani        | timpani       | kick                           |
| suspense-15             | snare       | snare                             | Toms           | toms          | snare                          |
| suspense-15             | hat         | hat                               | Shaker         | shaker        | hat                            |
| suspense-17             | lead        | Muted electric piano              | Piano          | piano         | electric piano                 |
| suspense-20             | lead        | Muted pulse reed                  | Cello          | cello         | reed                           |
| swing-big-band-02       | lead        | Solo bell                         | Marimba        | marimba       | bell                           |
| swing-big-band-02       | answer      | Answer reed                       | Trumpet        | trumpet       | reed                           |
| swing-big-band-03       | lead        | Solo epiano                       | Piano          | piano         | epiano                         |
| swing-big-band-05       | lead        | Solo organ                        | Piano          | piano         | organ                          |
| swing-big-band-06       | hat         | Swing ride hat                    | Hat            | hiHat         | ride                           |
| swing-big-band-07       | hat         | Swing ride hat                    | Hat            | hiHat         | ride                           |
| swing-big-band-08       | horn1       | Upper horn answers                | Harmonica      | harmonica     | horn                           |
| swing-big-band-08       | hat         | Swing ride hat                    | Hat            | hiHat         | ride                           |
| swing-big-band-08       | counter     | Low reed counterline              | Piano          | piano         | reed                           |
| swing-big-band-09       | hat         | Swing ride hat                    | Hat            | hiHat         | ride                           |
| swing-big-band-10       | hat         | Swing ride hat                    | Hat            | hiHat         | ride                           |
| synthwave-02            | lead        | Crystal FM keys                   | Piano          | piano         | fm                             |
| synthwave-03            | organ       | Digital reed response             | Choir          | choir         | reed                           |
| synthwave-07            | lead        | Pearlescent FM bells              | Marimba        | marimba       | bells, fm                      |
| synthwave-08            | lead        | Arcade FM keyboard                | Piano          | piano         | fm                             |
| synthwave-10            | lead        | Overdrive drawbar lead            | Piano          | piano         | drawbar                        |
| synthwave-12            | lead        | Crystal FM keyboard               | Piano          | piano         | fm                             |
| synthwave-14            | lead        | Neon drawbar hook                 | Piano          | piano         | drawbar                        |
| synthwave-17            | lead        | Festival FM bells                 | Marimba        | marimba       | bells, fm                      |
| synthwave-18            | lead        | Velvet drawbar lead               | Piano          | piano         | drawbar                        |
| synthwave-19            | lead        | Bright FM keys                    | Piano          | piano         | fm                             |
| tango-01                | s1          | Violas — lower chord              | Cello          | cello         | violas                         |
| tango-02                | s3          | Violins — upper chord             | Viola          | viola         | violins                        |
| tango-03                | s3          | Violins — upper chord             | Cello          | cello         | violins                        |
| tango-04                | s3          | Violins — upper chord             | Cello          | cello         | violins                        |
| tango-05                | reed        | Bandoneon-like answering organ    | Bandoneon      | bandoneon     | organ                          |
| tango-05                | s3          | Violins — upper chord             | Viola          | viola         | violins                        |
| thai-southeast-asian-01 | lead        | Wooden bell melody                | Marimba        | marimba       | bell                           |
| thai-southeast-asian-02 | lead        | Warm reed melody                  | Flute          | flute         | reed                           |
| thai-southeast-asian-02 | harmony     | Low warm reeds                    | Vibraphone     | vibraphone    | reeds                          |
| thai-southeast-asian-02 | pulse       | Soft hand-drum pulse              | Gong           | gong          | hand-drum                      |
| thai-southeast-asian-03 | lead        | Soft struck mallet                | Piano          | piano         | mallet                         |
| thai-southeast-asian-03 | glint       | Bell filigree                     | Marimba        | marimba       | bell                           |
| thai-southeast-asian-05 | lead        | Small reed pipes                  | Marimba 1      | marimba       | pipes, reed                    |
| thai-southeast-asian-05 | beads       | Bouncing wooden bells             | Marimba 2      | marimba       | bells                          |
| thai-southeast-asian-06 | reply       | Soft pi-like reed                 | Flute          | flute         | reed                           |
| thai-southeast-asian-06 | pulse       | Low hand-drum pulse               | Gong           | gong          | hand-drum                      |
| thai-southeast-asian-08 | reed        | Unhurried reed melody             | Flute          | flute         | reed                           |
| thai-southeast-asian-09 | keys        | Mellow wooden electric keys       | Piano          | piano         | electric keys                  |
| thai-southeast-asian-09 | bell        | Small upper bell turns            | Marimba        | marimba       | bell                           |
| thai-southeast-asian-10 | song        | Soft organ song                   | Vibraphone     | vibraphone    | organ                          |
| thai-southeast-asian-10 | bells       | Rounded ranat-like bells          | Marimba        | marimba       | bells                          |
| thai-southeast-asian-10 | pulse       | Soft frame-drum pulse             | Gong           | gong          | frame-drum                     |
| tropical-house-01       | answer      | Tine replies                      | Piano          | piano         | tine                           |
| tropical-house-02       | lead        | Soft ceramic bell                 | Marimba        | marimba       | bell                           |
| tropical-house-03       | lead        | Warm mallet tine                  | Piano          | piano         | tine, mallet                   |
| tropical-house-03       | answer      | Small bell replies                | Marimba        | marimba       | bell                           |
| tropical-house-05       | lead        | Light reed organ                  | Piano          | piano         | reed organ                     |
| tropical-house-06       | answer      | Soft amber bell                   | Marimba        | marimba       | bell                           |
| tropical-house-07       | lead        | Felt tine piano                   | Piano          | piano         | tine                           |
| tropical-house-08       | hook        | Bright wooden bell                | Marimba        | marimba       | bell                           |
| tropical-house-08       | piano       | Low tine answers                  | Piano          | piano         | tine                           |
| tropical-house-09       | lead        | Soft reed pulse                   | Brass section  | brassSection  | reed                           |
| tropical-house-10       | lead        | Clear little organ                | Piano 1        | piano         | organ                          |
| tropical-house-10       | lattice     | Small tine lattice                | Piano 2        | piano         | tine                           |
| turkish-04              | silver      | Hammered silver strings           | Glockenspiel   | glockenspiel  | strings                        |
| turkish-05              | song        | Mellow reed organ                 | Viola          | viola         | reed organ                     |
| turkish-07              | clarinet    | Lantern reed                      | Harp           | harp          | reed                           |
| turkish-07              | chords      | Reed chord breath                 | Oud            | oud           | reed                           |
| turkish-09              | snare       | Brushed tek                       | Bongos         | bongos        | brushed                        |
| turkish-10              | loom        | Steady reed figure                | Viola          | viola         | reed                           |
| vietnamese-01           | bau         | Silk-string lyric                 | Flute          | flute         | string                         |
| vietnamese-01           | bass        | Low string                        | Bass           | fingerBass    | string                         |
| vietnamese-01           | skin        | Soft hand drum                    | Gong           | gong          | hand drum                      |
| vietnamese-02           | bau         | Low silk-string reply             | Clarinet       | clarinet      | string                         |
| vietnamese-02           | bass        | Round low string                  | Bass           | fingerBass    | string                         |
| vietnamese-03           | bau         | Silk-string counterline           | Flute          | flute         | string                         |
| vietnamese-04           | bau         | Low silk-string theme             | Clarinet       | clarinet      | string                         |
| vietnamese-04           | bass        | Low string anchor                 | Bass           | fingerBass    | string                         |
| vietnamese-04           | skin        | Felt hand drum                    | Gong           | gong          | hand drum                      |
| vietnamese-05           | skin        | Small hand drum                   | Gong           | gong          | hand drum                      |
| vietnamese-06           | bass        | Low string foundation             | Bass           | fingerBass    | string                         |
| vietnamese-06           | pulse       | Soft hand drum                    | Gong           | gong          | hand drum                      |
| vietnamese-06           | brush       | Light seed brush                  | Shaker         | shaker        | brush                          |
| vietnamese-07           | skin        | Distant skin drum                 | Gong           | gong          | skin                           |
| vietnamese-07           | breath      | Soft brush                        | Shaker         | shaker        | brush                          |
| vietnamese-08           | bass        | Rounded low string                | Bass           | fingerBass    | string                         |
| vietnamese-08           | skin        | Gentle hand drum                  | Gong           | gong          | hand drum                      |
| vietnamese-09           | brush       | A little brushed pulse            | Shaker         | shaker        | brushed                        |
| warm-acoustic-01        | bass        | Soft acoustic bass                | Bass           | fingerBass    | acoustic bass                  |
| warm-acoustic-01        | kick        | Soft felt kick                    | Cajón          | cajon         | kick                           |
| warm-acoustic-01        | hat         | Fine brushed hat                  | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-02        | kick        | Soft felt kick                    | Cajón          | cajon         | kick                           |
| warm-acoustic-02        | hat         | Fine brushed hat                  | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-03        | bass        | Soft acoustic bass                | Bass           | fingerBass    | acoustic bass                  |
| warm-acoustic-03        | kick        | Soft felt kick                    | Cajón          | cajon         | kick                           |
| warm-acoustic-03        | hat         | Fine brushed hat                  | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-04        | lead        | Small parlour organ · flute stops | Flute          | flute         | organ                          |
| warm-acoustic-04        | kick        | Soft felt kick                    | Cajón          | cajon         | kick                           |
| warm-acoustic-04        | hat         | Fine brushed hat                  | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-05        | bass        | Soft acoustic bass                | Bass           | fingerBass    | acoustic bass                  |
| warm-acoustic-05        | kick        | Soft felt kick                    | Cajón          | cajon         | kick                           |
| warm-acoustic-05        | hat         | Fine brushed hat                  | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-06        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-06        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-07        | lead        | Soft tine piano                   | Piano          | piano         | tine                           |
| warm-acoustic-07        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-07        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-08        | lead        | Wooden bell melody                | Marimba        | marimba       | bell                           |
| warm-acoustic-08        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-08        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-09        | lead        | Hearth guitar — call              | Harp           | harp          | guitar                         |
| warm-acoustic-09        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-09        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-10        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-10        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-11        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-11        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-12        | bass        | Soft acoustic bass                | Bass           | fingerBass    | acoustic bass                  |
| warm-acoustic-12        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-12        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-13        | melody      | Felt electric piano               | Piano          | piano         | electric piano                 |
| warm-acoustic-13        | bass        | Soft acoustic bass                | Bass           | fingerBass    | acoustic bass                  |
| warm-acoustic-13        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-13        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-14        | bass        | Soft acoustic bass                | Bass           | fingerBass    | acoustic bass                  |
| warm-acoustic-14        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-14        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-15        | bass        | Soft acoustic bass                | Bass           | fingerBass    | acoustic bass                  |
| warm-acoustic-15        | kick        | Felt kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-15        | hat         | Soft shaker hat                   | Shaker         | shaker        | hat                            |
| warm-acoustic-16        | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-16        | hat         | Brushed hat                       | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-17        | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-17        | hat         | Brushed hat                       | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-18        | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-18        | hat         | Brushed hat                       | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-19        | lead        | Wooden bell melody                | Marimba        | marimba       | bell                           |
| warm-acoustic-19        | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-19        | hat         | Brushed hat                       | Shaker         | shaker        | hat, brushed                   |
| warm-acoustic-20        | kick        | Soft kick                         | Cajón          | cajon         | kick                           |
| warm-acoustic-20        | hat         | Brushed hat                       | Shaker         | shaker        | hat, brushed                   |
