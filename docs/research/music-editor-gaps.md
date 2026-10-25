# Music editor: feature gaps against mainstream editors

Date: 2026-10-25. Scope: GladOffice music editor (`apps/music`, `packages/music-core`) against MuseScore 4 (MS), Flat.io (Flat), Noteflight (NF), Soundtrap and BandLab (browser DAWs), GarageBand (GB), and Sibelius and Dorico (Sib/Dor, reference only).

## Method and caveats

- Read: `docs/spec/music.md` (Editor, Full score, Editing marks, Agent surface), `apps/music/src/strings.ts`, the op catalog in `docs/spec/music.md` and `packages/music-core/src/ops.ts`, and the music entries in `TODO.md`.
- No accounts were used. Sources are public handbooks, help pages, blogs and reviews. Each row cites at least one URL.
- MuseScore rows cite the public handbook at `https://handbook.musescore.org/` (sitemap: `https://handbook.musescore.org/sitemap.md`). Apple rows cite `https://support.apple.com/guide/garageband-ipad/`.
- Noteflight's guide (`https://noteflight.com/guide`) and BandLab's help centre could not be fetched (error page and connection reset). Noteflight and BandLab claims therefore rest on blog and review pages and are marked "(secondary)". Soundtrap claims come from review pages. Dorico and Sibelius claims come from trade news (Scoring Notes) and are marked "(secondary)".
- A few cells say "common knowledge" where no fetched page confirmed a detail. Treat those as unverified before using them in a decision.
- "Do we have it" values: yes, partial, no, planned (the owner's pre-launch list in the task brief), later-planned (the owner's after-launch list, `TODO.md` line 400).
- "We have" is judged from the spec, not from running the app. The ops in `ops.ts` are broader than the UI (for example `transpose`, `add_tuplet`, `insert_grace`, `set_track_pattern` with overrides are ops, but the UI offers them only partly). Where the op exists but the UI does not, the cell says "op only".

Abbreviations: Impact H/M/L. Effort S (days), M (1-3 weeks), L (more). Phase: BL = before launch, AL = after launch, LT = later, NFU = not for us.

## 1. Note input

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Click a staff position to put a note (mouse) | MS, Flat, NF, Sib, Dor | yes (click a rest turns it into a note; click pitch) | H | done | done | https://handbook.musescore.org/basics/entering-notes-and-rests.md |
| Computer-keyboard note entry: press A-G for the pitch, number keys for the length | MS, NF, Flat | partial (digits set length, arrows move pitch, N inserts a copy; no letter-name entry) | H | S | BL | https://handbook.musescore.org/basics/entering-notes-and-rests.md |
| Note-input mode with an input cursor that advances after each note (step-time) | MS, Flat, NF, Sib, Dor | partial (N inserts a copy and steps on; no explicit input mode) | H | M | BL | https://handbook.musescore.org/basics/entering-notes-and-rests.md |
| Add a note to a chord (Shift+letter, Alt+1-9 interval) | MS, NF, Sib | partial (chord is data and drawn; UI to stack a pitch is unclear) | M | S | BL | https://handbook.musescore.org/basics/entering-notes-and-rests.md |
| Accidentals before or after entry (sharp, flat, natural, respell) | MS, all notation editors | partial (arrows with Shift move by semitone; no explicit accidental or respell) | M | S | AL | https://handbook.musescore.org/notation/pitch/respell-pitches.md |
| Ties by keystroke (T) | MS, NF, Flat | partial (ties exist in the model; UI for ties across bars is out of scope for phase 1) | H | M | BL | https://handbook.musescore.org/basics/entering-notes-and-rests.md ; spec "Out of scope for phase 1" |
| On-screen piano keyboard for entry | MS (P key), Flat, GB, Soundtrap | planned | H | M | BL | https://handbook.musescore.org/basics/entering-notes-and-rests.md |
| MIDI keyboard input (Web MIDI) | MS, Flat, NF (paid), Soundtrap, BandLab, GB | later-planned | M | M | AL | https://handbook.musescore.org/basics/entering-notes-and-rests.md ; https://blog.flat.io/flat-vs-musescore-2026 ; NF user guide via https://notes.noteflight.com/ (secondary) |
| Real-time entry against a metronome (play it in) | MS, Flat (MIDI), NF, Soundtrap, BandLab, GB | later-planned | M | L | AL | https://handbook.musescore.org/basics/alternative-note-input-methods.md |
| Rhythm-only entry, then re-pitch | MS | no | L | M | NFU | https://handbook.musescore.org/basics/alternative-note-input-methods.md |
| Insert mode (push later music forward) | MS | yes (N inserts with the push/cut rule) | M | done | done | https://handbook.musescore.org/basics/alternative-note-input-methods.md |
| Rests by key (0) | MS, all | yes | H | done | done | https://handbook.musescore.org/basics/entering-notes-and-rests.md |
| Tuplets by key (Ctrl+3 etc.) | MS, NF, Flat, Sib, Dor | partial (op `add_tuplet`; the spec does not name a UI control) | M | S | BL | https://handbook.musescore.org/notation/rhythm-meter-and-measures/tuplets.md |
| Grace notes in the UI | MS, NF, Flat | partial (op `insert_grace`; UI not specified) | L | S | AL | https://handbook.musescore.org/notation/expressive-markings/grace-notes.md |
| Multiple voices: enter and edit voices 2-4 | MS (4), Sib (4), Dor (many) | partial (data and drawing up to 8; click-edit of voices 2-4 is open in `TODO.md`) | M | M | AL | https://handbook.musescore.org/basics/working-with-multiple-voices.md |
| Percussion entry from a drum palette | MS, NF, Flat | partial (drum staff drawn; click picks a treble pitch, a known open bug) | M | S | BL | https://handbook.musescore.org/idiomatic-notation/percussion/inputting-percussion-notation.md |
| Drum grid / step sequencer | Soundtrap (Patterns), BandLab (Drum Machine), GB (Drummer, Smart Drums) | later-planned | M | M | AL | https://www.apkmirror.com/?p=5628068 (secondary, BandLab) ; https://support.apple.com/guide/garageband-ipad/use-drummer-chs9692b2133/ipados |
| Piano-roll view for entering and editing | GB, Soundtrap, BandLab, MS (Play events panel, common knowledge) | later-planned | M | L | AL | https://support.apple.com/guide/garageband-ipad/edit-notes-in-regions-chsf2f99dfe/ipados |
| Guitar tablature staff | MS, NF (paid), Flat, Sib, Dor | no | L | L | NFU | https://handbook.musescore.org/idiomatic-notation/guitar/creating-a-tablature-staff.md |
| Slash / rhythm-only notation, chord-chart style | MS, Dor | no | M | M | LT | https://handbook.musescore.org/alternative-notation/slash-notation.md |

## 2. Editing, selection and clipboard

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Undo and redo of every edit | all | yes (one step per batch) | H | done | done | docs/spec/music.md "Editor" |
| Click and Shift-click range selection of notes | all | yes | H | done | done | https://handbook.musescore.org/basics/selecting-elements.md |
| Rubber-band (drag a box) selection of notes | MS, Flat, Sib, Dor | no (bar strip drag only) | M | S | BL | https://handbook.musescore.org/basics/selecting-elements.md |
| Select all / select to the end / select similar | MS, Sib, Dor | no | M | S | AL | https://handbook.musescore.org/basics/selecting-elements.md |
| Copy and paste a range of notes or bars | MS, NF, Flat, Sib, Dor | planned | H | M | BL | https://handbook.musescore.org/basics/copy-and-paste.md |
| Repeat the selection (R) | MS | no | L | S | AL | https://handbook.musescore.org/basics/copy-and-paste.md |
| Swap with clipboard | MS | no | L | S | NFU | https://handbook.musescore.org/basics/copy-and-paste.md |
| Selection filter (copy only notes, not marks) | MS | no | L | M | NFU | https://handbook.musescore.org/basics/copy-and-paste.md |
| Drag a note up or down to change its pitch | Flat, NF, MS | planned | H | S | BL | https://handbook.musescore.org/basics/editing-notes-and-rests.md |
| Drag a note left or right to change its place / duration | piano rolls (GB, Soundtrap, BandLab) | no | M | M | LT | https://support.apple.com/guide/garageband-ipad/edit-notes-in-regions-chsf2f99dfe/ipados |
| Pitch move by step, octave, semitone (arrow keys) | MS, all | yes | H | done | done | https://handbook.musescore.org/notation/pitch/transposition.md |
| Transpose a whole selection or song by interval, to a new key | MS, Flat, NF, Sib, Dor | partial (op `transpose` and `set_global` exist; UI to transpose a range is not in the spec) | H | S | BL | https://handbook.musescore.org/notation/pitch/transposition.md |
| Change the length of selected notes with number keys | MS, all | yes | H | done | done | https://handbook.musescore.org/basics/entering-notes-and-rests.md |
| Add, duplicate, delete bars | MS, all | yes | H | done | done | https://handbook.musescore.org/basics/adding-and-removing-measures.md |
| Insert several bars at once; delete a range of bars | MS | partial (selected bar range exists; bulk insert not specified) | L | S | AL | https://handbook.musescore.org/basics/adding-and-removing-measures.md |
| Key signature and time signature change at a bar | MS, NF, Flat, Sib, Dor | partial (op `set_bar`; no UI control specified except song-level settings) | H | S | BL | https://handbook.musescore.org/notation/pitch/key-signatures.md ; https://handbook.musescore.org/notation/rhythm-meter-and-measures/time-signatures.md |
| Tempo change at a bar, ramps (rit., accel.) | MS, NF, Flat, GB (tempo track) | partial (op and drawing; UI control not named) | M | S | BL | https://handbook.musescore.org/text/tempo-markings.md |
| Repeats, voltas, D.S., coda | MS, NF, Flat, Sib, Dor | partial (op and drawing; sections and form are our own model) | M | S | AL | https://handbook.musescore.org/notation/repeats.md |
| Clef change mid-song | MS, NF, Flat, Sib, Dor | later-planned | L | S | AL | https://handbook.musescore.org/notation/pitch/clefs.md |
| Pickup (anacrusis) bar | MS, NF, Flat | partial (model supports `partial`; UI not named) | M | S | BL | https://handbook.musescore.org/notation/rhythm-meter-and-measures/pickup-and-non-metered-measures.md |
| Palettes (drag-and-drop symbols) | MS, Sib | partial (Marks tab is a form, not a palette) | L | M | NFU | https://handbook.musescore.org/basics/using-the-palettes.md |
| Properties panel for fine positioning | MS, Dor | no | L | L | NFU | https://handbook.musescore.org/basics/properties-panel.md |
| Keyboard-shortcut customisation | MS, Sib, Dor | no | L | M | LT | https://handbook.musescore.org/customization/keyboard-shortcuts.md |

## 3. Tracks and parts

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Add, delete, duplicate, reorder tracks | all | planned | H | M | BL | https://handbook.musescore.org/notation/instruments-staves-and-systems.md |
| Choose an instrument per track (85 sounds) | MS (SoundFonts, Muse Sounds), Flat, NF, GB, DAWs | yes | H | done | done | https://handbook.musescore.org/sound-and-playback/musesounds.md |
| Auto accompaniment from chord symbols | GB (Drummer, Smart instruments, chord strips; secondary), Soundtrap, BandLab | yes (pad, arpeggio, bass, drums; pattern overrides are AI-only) | H | done | done | https://support.apple.com/guide/garageband-ipad/use-drummer-chs9692b2133/ipados |
| Pattern/style presets for accompaniment in the UI, per section | GB (Drummer presets), Soundtrap | partial (track default only; section and bar overrides need AI, `TODO.md` line 136) | H | M | BL | https://support.apple.com/guide/garageband-ipad/use-drummer-chs9692b2133/ipados |
| Convert an auto track to notes | MS (Realize chord symbols), Dor | planned | M | M | BL | https://handbook.musescore.org/text/chord-symbols.md |
| Show or hide staves; hide empty staves | MS, Sib, Dor | partial (Full score vs Melody score toggle) | L | S | AL | https://handbook.musescore.org/notation/instruments-staves-and-systems/showing-staves-only-where-needed.md |
| Extracted parts with their own layout (per instrument PDF) | MS, Flat, NF (paid), Sib, Dor | no | L | L | NFU | https://handbook.musescore.org/basics/parts.md |
| Transposing instruments, concert pitch toggle | MS, Flat, NF, Sib, Dor | no | L | M | LT | https://handbook.musescore.org/notation/pitch/transposition.md |
| Grand staff for piano | MS, NF, Flat, Sib, Dor | partial (full score splits an auto track at middle C; melody tracks use one clef) | M | M | AL | https://handbook.musescore.org/idiomatic-notation/keyboard.md |
| Audio tracks (record voice, import loops) | Soundtrap, BandLab, GB | no | M | L | NFU | https://www.musicindustryhowto.com/soundtrap-review/ (secondary) |
| Loop library of ready-made loops | Soundtrap, BandLab, GB | partial (library of about 1,100 pieces, not loops) | M | M | LT | https://schools.soundtrap.com/es/content/product/online-daw-features |
| Live-loops style clip grid | GB | no | L | L | NFU | https://support.apple.com/guide/garageband-ipad/live-loops-overview-chsca7ff9ced/ipados |

## 4. Notation and engraving

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Dynamics, hairpins | MS, all notation editors | yes | M | done | done | https://handbook.musescore.org/notation/expressive-markings/dynamics-and-hairpins.md |
| Slurs, articulations, fermata | MS, all | yes | M | done | done | https://handbook.musescore.org/notation/expressive-markings/slurs-and-ties.md |
| Ornaments, tremolo, arpeggio signs, pedal, 8va | MS, Sib, Dor, NF, Flat | yes | L | done | done | https://handbook.musescore.org/notation/expressive-markings/ornaments.md |
| Glissando, breath mark, caesura | MS, Sib, Dor | no | L | S | LT | https://handbook.musescore.org/notation/expressive-markings/breaths-and-pauses.md |
| Fingering numbers | MS, Sib, Dor, NF | no | L | S | LT | https://handbook.musescore.org/text/fingering.md |
| Key signatures including custom and minor modes | MS, Sib, Dor | partial (major/minor names; custom keys not stated) | L | M | NFU | https://handbook.musescore.org/notation/pitch/key-signatures.md |
| Beaming control, stem direction | MS, Sib, Dor | no | L | M | NFU | https://handbook.musescore.org/notation/rhythm-meter-and-measures/beams.md |
| Manual layout, spacing, positioning of elements | MS, Sib, Dor | no | L | L | NFU | https://handbook.musescore.org/formatting/positioning-of-elements.md |
| Page layout: page size, margins, title block, page breaks | MS, Flat, NF, Sib, Dor | no (one system per row, fits the page content box) | M | L | LT (needed for PDF export) | https://handbook.musescore.org/formatting/page-layout-concepts.md |
| Multi-measure rests, measure numbering | MS, Sib, Dor | no | L | M | LT | https://handbook.musescore.org/notation/rhythm-meter-and-measures/measure-numbering.md |
| Fretboard (guitar chord) diagrams over chords | MS, NF (secondary), Flat | no | M | M | AL | https://handbook.musescore.org/idiomatic-notation/guitar/fretboard-diagrams.md ; https://notes.noteflight.com/?p=2968 (secondary) |
| Cutaway scores, proofreading panel, cycle playback | Dor 6 (secondary) | no | L | L | NFU | https://www.scoringnotes.com/category/news/ |

## 5. Lyrics, chords and text

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Lyrics under notes: syllables, hyphens, melisma, verses | MS, Flat, NF, Sib, Dor | planned (lyrics; branch `feat/music-voice` held back until after launch per `TODO.md`) | H | M | BL | https://handbook.musescore.org/text/lyrics.md |
| Chord symbols typed over bars | MS, Flat, NF, Sib, Dor | yes (with diatonic suggestions) | H | done | done | https://handbook.musescore.org/text/chord-symbols.md |
| Chord symbols on any beat in a bar, any quality | MS, NF, Flat | yes | H | done | done | https://handbook.musescore.org/text/chord-symbols.md |
| Chord suggestion from the melody | none of the above documents it for free; GB and BandLab have similar assist (secondary) | planned | H | M | BL | https://www.apkmirror.com/?p=5628068 (secondary) |
| Nashville numbers and Roman-numeral analysis | MS, Dor | no | L | M | LT | https://handbook.musescore.org/text/chord-symbols.md |
| Chord symbols that play back | MS, NF, our auto tracks | yes | H | done | done | https://handbook.musescore.org/text/chord-symbols.md |
| Staff text, expression text, system text | MS, Flat, NF, Sib, Dor | partial (`words` and rehearsal marks; no free system text) | M | S | AL | https://handbook.musescore.org/text/staff-system-and-expression-text.md |
| Title, composer, subtitle on the page | MS, Flat, NF | partial (title, composer in Song tab) | M | S | BL | https://handbook.musescore.org/text/header-and-footer.md |
| Copy lyrics to clipboard / paste lyrics from text | MS | no | L | S | AL | https://handbook.musescore.org/text/lyrics.md |

## 6. Playback

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Play, stop, tempo | all | yes | H | done | done | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Play from the selection or click position; seek by clicking a bar | MS, NF, Flat, GB | partial (seeking is planned) | H | S | BL | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Loop the selected bars | MS, Flat, NF, GB | yes | H | done | done | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Metronome and count-in | MS (metronome; count-in in note input, common knowledge), GB, DAWs | planned | H | S | BL | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Practice speed (slow down without changing the notated tempo) | MS ("Speed"), Flat (Soundslice-like practice; not confirmed), Soundslice | later-planned | H | S | BL (low cost, very high value for learners) | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Playback cursor and auto-scroll | MS, Flat, NF | partial (cursor yes; auto-scroll/follow not in the spec) | M | S | BL | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Play only chosen staves or bars without touching mixer | MS | partial (mute and solo exist) | L | S | NFU | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Swing / groove playback | MS, GB (Drummer swing), Dor | no | M | M | AL | https://handbook.musescore.org/sound-and-playback/swing-playback.md ; https://support.apple.com/guide/garageband-ipad/use-drummer-chs9692b2133/ipados |
| Hear notes while entering (preview sound on click or key) | MS ("hear notes while editing" setting), NF | unknown (not in the spec) | H | S | BL | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Low playback start latency | all | planned | H | M | BL | task brief |
| Playback of repeats and jumps | MS, NF, Flat | yes (form expanded) | M | done | done | https://handbook.musescore.org/sound-and-playback/playback-controls.md |
| Humanisation and per-note velocity edit | GB (velocity slider), Dor, Sib | no (velocity only through dynamics marks) | M | M | LT | https://support.apple.com/guide/garageband-ipad/edit-notes-in-regions-chsf2f99dfe/ipados |

## 7. Mixing and sound

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Per-track level, pan, mute, solo | all | yes | H | done | done | https://handbook.musescore.org/sound-and-playback/mixer.md |
| Reverb send and master reverb | MS (aux reverb), DAWs, GB | yes | M | done | done | https://handbook.musescore.org/sound-and-playback/mixer.md |
| Master compression, drive, limiter | DAWs, GB (master effects) | yes | L | done | done | task brief |
| Per-track effects (EQ, delay, chorus, compressor) | MS (VST), Soundtrap, BandLab, GB | no (instrument parameters only) | L | L | LT | https://handbook.musescore.org/sound-and-playback/mixer.md |
| Instrument sound parameters (sliders per preset) | GB (Touch Instruments controls), synths | yes | M | done | done | https://support.apple.com/guide/garageband-ipad/get-started-chsff8c943/ipados |
| Sampled/high-quality instruments (SoundFonts, Muse Sounds) | MS, Flat paid, NF | no (synthesized only; "SoundFont instruments" out of scope) | M | L | LT | https://handbook.musescore.org/sound-and-playback/soundfonts.md |
| Chiptune and game instruments | BandLab, DAWs | no (written down in `TODO.md` line 401) | L | M | LT | https://www.apkmirror.com/?p=5628068 (secondary) |
| Sound effects library | Soundtrap, BandLab | partial (22 effects for Slides) | L | done | done | task brief |
| Plug-in hosting (VST) | MS, Sib, Dor | no | L | L | NFU | https://handbook.musescore.org/sound-and-playback/working-with-vst-and-vsti.md |
| Vocal tuning, voice recording | BandLab, Soundtrap, GB | no | L | L | NFU | https://www.apkmirror.com/?p=5628068 (secondary) |

## 8. Views

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Score view | all | yes (melody and full) | H | done | done | https://handbook.musescore.org/navigation/the-user-interface.md |
| Zoom the score in and out | MS, Flat, NF, Sib, Dor | later-planned | H | S | BL (small, and on touch screens text is tiny) | https://handbook.musescore.org/navigation/navigating-your-score.md |
| Page view vs continuous (horizontal) scroll view | MS, NF, Flat | no (systems only) | M | M | AL | https://handbook.musescore.org/navigation/navigating-your-score.md |
| Navigator / timeline of the song | MS (Timeline), GB (Tracks view), DAWs | partial (bar strip and sections) | M | M | AL | https://handbook.musescore.org/navigation/timeline.md |
| Track (arrangement) timeline view with blocks per section | GB, Soundtrap, BandLab | no | M | L | LT | https://support.apple.com/guide/garageband-ipad/use-the-track-controls-chs175dc411/ipados |
| Piano roll view | GB, Soundtrap, BandLab | later-planned | M | L | AL | https://support.apple.com/guide/garageband-ipad/edit-notes-in-regions-chsf2f99dfe/ipados |
| Dark mode (score stays white) | MS, Flat, Sib (2026.2) | yes | L | done | done | https://www.scoringnotes.com/category/news/ (secondary) |
| Full-screen / presentation mode, tool hiding | MS | no | L | S | LT | https://handbook.musescore.org/customization/toolbars-and-windows.md |
| Workspaces and customisable toolbars | MS | no | L | M | NFU | https://handbook.musescore.org/customization/workspaces.md |

## 9. Import and export

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| MusicXML import and export (.xml, .mxl) | MS, Flat, NF, Sib, Dor | yes, with a deviation report | H | done | done | https://handbook.musescore.org/file-management/working-with-musicxml-files.md |
| MIDI import and export | all | yes | H | done | done | https://handbook.musescore.org/file-management/file-export.md |
| WAV, MP3 export | MS, Flat, NF, DAWs, GB | yes | H | done | done | https://handbook.musescore.org/file-management/file-export.md |
| Ogg (Opus) export | MS (needs external tool), few | yes | L | done | done | https://handbook.musescore.org/file-management/file-export.md |
| FLAC export | MS | in progress | L | S | BL | https://handbook.musescore.org/file-management/file-export.md |
| PDF export of the score (print) | MS, Flat, NF, Sib, Dor | in progress | H | M | BL | https://handbook.musescore.org/file-management/file-export.md |
| PNG / SVG image of the score | MS | in progress | M | S | BL | https://handbook.musescore.org/file-management/file-export.md |
| Direct print | MS, Flat, NF | no | M | S | AL (browser print of the PDF is enough) | https://handbook.musescore.org/file-management/file-export.md |
| MEI export | MS 4.2 | no | L | M | NFU | https://handbook.musescore.org/file-management/file-export.md |
| Import Guitar Pro, Capella, MuseScore native | MS, Flat (GP; secondary) | no | M | L | NFU | https://musescore.org/en/handbook/file-formats-0 ; https://blog.flat.io/flat-vs-musescore-2026 |
| Import a scanned score (PDF/photo to notes) | Flat paid, Soundslice (common knowledge) | no | M | L | NFU | common knowledge, unverified |
| Export stems / one track as audio | MS (mixer-based), DAWs, GB | no | M | M | AL | https://support.apple.com/guide/garageband-ipad/share-songs-chs39284d66/ipados |
| Export a ringtone / short clip | GB | no | L | S | NFU | https://support.apple.com/guide/garageband-ipad/share-songs-chs39284d66/ipados |
| Export a video with the score and audio | MS (needs FFmpeg) | no | L | L | NFU | https://handbook.musescore.org/video/exporting-video.md |
| Command-line / MCP access for outside agents | MS (command line) | yes (planned CLI/MCP domain is phase 2) | L | done | done | https://handbook.musescore.org/appendix/command-line-usage.md |
| Autosave and recovery | MS, Flat (cloud), NF | unknown (shell-level, not in music spec) | M | S | BL (verify) | https://handbook.musescore.org/file-management/backup-and-recovered-files.md |

## 10. Collaboration and sharing

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Real-time multi-user editing with live cursors | Flat, Soundtrap, GB (iCloud) | no | L for our audience (solo office users) | L | LT / NFU | https://flat.io/collaboration ; https://support.apple.com/guide/garageband-ipad/share-songs-chs39284d66/ipados |
| Comments on bars or notes | Flat | no | L | M | NFU | https://flat.io/collaboration |
| Version history, restore a past version | Flat | no (the shell may already offer file history; check) | M | M | LT | https://flat.io/collaboration |
| Share by link (view only) | Flat, NF, Soundtrap, MuseScore.com | no | M | M | LT; needs a server, conflicts with "no third-party requests" | https://flat.io/collaboration |
| Embed an interactive score on a web page | NF, Flat, MuseScore.com | no | M | M | LT | https://flat.io/en-AU/collaboration (secondary) |
| Publish to a community site | MuseScore.com, Flat | no | L | L | NFU | https://handbook.musescore.org/file-management/publish-to-musescore.com.md |
| Use the song in other GladOffice documents (slide background music) | none; our edge | partial (slide sounds exist, music file to slide is not stated) | M | S | AL | `TODO.md` line 117 |
| Library of ready pieces to open and adapt | MuseScore.com (secondary), Flat community, NF | yes (1,100) | H | done | done | task brief |

## 11. Accessibility

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Keyboard-only navigation of notes (arrows, Alt for tracks) | MS | yes | M | done | done | https://handbook.musescore.org/navigation/accessibility.md |
| Screen reader support for the score (announce the note) | MS (NVDA, VoiceOver, Orca) | partial (`selectionInfo` string exists; full ARIA model for notes unverified) | M | M | AL | https://handbook.musescore.org/navigation/accessibility.md |
| Braille music output | MS, Sib, Dor | no | L | L | NFU | https://handbook.musescore.org/navigation/braille.md |
| High-contrast and colour-blind-safe note colours | MS (note colours, common knowledge) | partial (tokens for light and dark; no high-contrast theme) | L | S | LT | https://handbook.musescore.org/customization/appearance.md |
| Note colour by pitch (Boomwhacker style) for learners | MS (common knowledge), NF | no | L | S | LT | https://handbook.musescore.org/customization/appearance.md |
| Reduced-motion respect for the cursor and animation | most web apps | unknown | L | S | AL | common knowledge |

## 12. Mobile and touch

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Responsive layout on a phone (toolbar icons at 760 px) | Flat, NF | yes | H | done | done | docs/spec/music.md "Toolbar on narrow screens" |
| Full note editing on touch (tap to place, drag to move) | Flat apps, NF, GB | partial (tap works; drag-to-pitch planned; no pinch zoom) | H | M | BL | https://blog.flat.io/flat-vs-musescore-2026 |
| Touch instruments (play keys, strings, drums with a finger) | GB | planned (on-screen keyboard) | M | M | BL (keyboard) / LT (others) | https://support.apple.com/guide/garageband-ipad/get-started-chsff8c943/ipados |
| Pinch-zoom and two-finger scroll in the score | Flat, NF | no | M | S | BL with zoom | https://blog.flat.io/flat-vs-musescore-2026 |
| Stylus / Apple Pencil handwriting recognition | Sib (Pencil, common knowledge), Dor iPad (not confirmed) | no | L | L | NFU | unverified |
| Native mobile app | Flat (iOS, Android), GB, MS (viewer only) | no (GladOffice has mobile app builds in the shell; the music editor runs in the web view) | M | M | AL | https://blog.flat.io/flat-vs-musescore-2026 |
| Offline use | MS, GB | partial (PWA shell; library pieces come from our domain) | M | S | AL (verify) | task brief |

## 13. AI

| Feature | Who has it | Do we have it | Impact | Effort | Phase | Source |
|---|---|---|---|---|---|---|
| Describe a change in words and have it applied | none of the notation editors above (BandLab SongStarter generates ideas) | yes (assistant, 1 undo step per batch) | H | done | done | https://www.apkmirror.com/?p=5628068 (secondary) |
| Generate a melody or song idea from a prompt | BandLab (SongStarter; secondary) | partial (assistant can compose through generic ops) | M | M | AL | https://www.apkmirror.com/?p=5628068 (secondary) |
| Split a recording into stems | BandLab Splitter | no | L | L | NFU | https://www.apkmirror.com/?p=5628068 (secondary) |
| Audio to notation / hum to score | Soundslice and others (common knowledge) | no | M | L | NFU | unverified |
| Suggested accompaniment style that matches the melody | GB Drummer, Soundtrap (secondary) | partial (chord suggestion planned) | H | M | BL | https://support.apple.com/guide/garageband-ipad/use-drummer-chs9692b2133/ipados |

## Reading the gaps

- The editor is strong where office users need it: instant playback with good instruments, auto accompaniment, a big library, chords, marks, and export to common audio formats.
- It is weak at the basic loop of writing a tune: the pitch-entry keys, ties across bars, copy and paste, transposing a range, zoom and a few bar-level controls (key, time, tempo, pickup) that exist as ops but not as obvious UI.
- Most "engraver" features (page layout, parts, positioning, tablature, plug-ins) are correctly out of scope.

## Top 10 we are missing, ranked by impact for our audience

1. **Copy and paste of notes and bars** (planned). Writing songs and adapting library pieces needs repeat and rearrange. Every editor reviewed has it. Source: https://handbook.musescore.org/basics/copy-and-paste.md
2. **Faster note entry: letter keys, an input cursor that advances, chord stacking, tie key** (partial). Clicking a rest per note is slow. MuseScore, Noteflight and Flat all offer keyboard entry. Source: https://handbook.musescore.org/basics/entering-notes-and-rests.md
3. **Ties across bars in the UI** (partial; out of scope in the spec). Syncopation and held notes over bar lines are common even in simple songs. Source: https://handbook.musescore.org/basics/entering-notes-and-rests.md
4. **Lyrics** (planned, branch held until after launch). Simple songs are often sung, and library pieces with words lose their text. Source: https://handbook.musescore.org/text/lyrics.md
5. **PDF export and print** (in progress). People hand sheet music to others; the audience is office users. Source: https://handbook.musescore.org/file-management/file-export.md
6. **Transpose a song or a range in the UI, and bar-level key, time and tempo controls** (ops exist). Singers need a different key; the ops are already built. Source: https://handbook.musescore.org/notation/pitch/transposition.md
7. **Zoom and pinch-zoom** (after-launch list). Small notation is unreadable on phones and laptops; cheap to add. Source: https://handbook.musescore.org/navigation/navigating-your-score.md
8. **Practice speed, metronome with count-in** (practice speed after launch, metronome planned). Learners adapting library pieces need slow playback; MuseScore has a speed control. Source: https://handbook.musescore.org/sound-and-playback/playback-controls.md
9. **On-screen piano keyboard plus drag-a-note pitch editing** (planned). Lets non-readers of notation enter a tune by ear and by touch, as GarageBand and Flat do. Source: https://support.apple.com/guide/garageband-ipad/get-started-chsff8c943/ipados
10. **Accompaniment style and pattern choice in the UI, per section** (partial; overrides need AI today). GarageBand's Drummer shows how much users value picking a feel without writing it. Source: https://support.apple.com/guide/garageband-ipad/use-drummer-chs9692b2133/ipados

Next in line: a MIDI keyboard (M impact, medium effort), rubber-band selection, swing playback, fretboard diagrams, share by link.
