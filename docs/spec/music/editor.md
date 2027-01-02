<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: editor

Part of [music.md](../music.md).

## Editor

`apps/music`, mounted in the page by `mountEditor(container, context) → EditorHandle`
(undo, redo, `saveFormats`, `exportFormats`/`exportAs` for WAV through
`context.exportFile`, `setLang`, `setTheme`, `setAi`). Every edit goes through
`applyMusicOps`; the editor's history holds the documents before and after each batch.

- **Score**: VexFlow 5 from `vexflow/core` only, with the Bravura font, one system per row
  of bars, laid out in the page's content box so no system runs past its edge. Every notes
  track has its own staff in each system (its clef chosen from its notes, its name at the
  start of each system, the beats of all staves lined up); clicking a staff edits that
  track. Auto tracks (pad, arpeggio, bass, drums) come from the chord symbols and are not
  on the staff in phase 1. Section names above their first bar, chord symbols above the
  beats. A bar that is one rest shows a whole-measure rest, hanging from the fourth line
  and centred. The score
  is document content: black on white paper in both themes. Systems render one per
  animation frame, and an edit re-renders only the systems it touched.
- **Schema 2 notation**: the score draws 32nds, 64ths, double dots, chords on one
  stem with accidentals per pitch, bracketed numbered tuplets and grace groups before
  their main note (a slash for acciaccaturas). Voices share a stave and formatter;
  voices 1 and 3 stem up and 2 and 4 down when there is more than one voice. There, a
  rest of an up-stem voice moves up and one of a down-stem voice down, by whole staff
  spaces (at least one), until its whole glyph clears every notehead of the other voices
  sounding during it and the rests already placed of voices stemmed its way (voice 1
  ends outermost above, voice 2 below), however far outside the staff that is; a
  whole-bar rest of a voice too. Two rests stemmed one way and set apart both show
  (`draws both rests of two voices stemmed one way that rest together`); a note that ends
  where a rest begins is not sounding during it, a tuplet's end too (`a rest after a
quintuplet does not meet the note that ended on its beat`). The staff's room reserves the
  moved rest, so it stays inside the drawing (`music spacing: a voice's rest moved clear
of the other voice stays inside the drawing`). A staff of one voice keeps its rests in
  place. The model keeps no rest position from a file, so imported rests follow the
  same rule. Grace
  notes take no cursor time; tuplets use their sounding ticks. Selection addresses
  each voice separately, with note indices inside the voice.
- **Bar context**: each bar uses its section's effective key, time signature and tick
  length. Changes show cancelling key naturals and the new time signature; a pickup
  reserves proportionally less rhythmic space and does not introduce a time signature,
  except the piece's opening pickup, which carries it as printed scores do (the full bar
  after it then shows none; trial, 2026-12-11). A bar is never narrower than its noteheads
  with the accidentals they show, so dense chords stay inside it (`music layout: a bar is wide
enough for the accidentals of its chords`).
  Tempo marks use quarter-note BPM, printed only where the tempo changes in a way a player
  needs (trial, 2026-12-11): a written tempo (a bar's `tempo` or a mid-bar `tempoAt`) shows
  when it differs from the last tempo shown by at least 8 % and holds for at least a bar
  (the next written tempo is a bar's length or more away); the rubato of a performance
  imported from MIDI or MusicXML (a tempo for every few beats) shows only its lasting
  changes. A ramp's target counts as shown once the ramp reaches it; a written tempo inside
  the ramp cancels it, as in playback (Arranger), so the target is never assumed. The
  opening mark (Show tempo on the score) is the tempo the piece starts at, the first bar's
  own `tempo` when it has one, and later changes are measured from it. Tests
  (`apps/music/tests/schema2-notation.test.ts`): `music notation prints only the tempo
changes a player needs`, `music notation opens with the tempo the piece starts at`, `music
notation shows a change after a ramp that a written tempo cut short`. Ramps show rit. or accel. with a dashed line,
  continued over system breaks. Dynamics sit below; staccato, staccatissimo, accent and
  tenuto on the notehead's side away from the stem, in the first space the head leaves
  free (inside the staff when that space is), or at the stem's end on a staff of several
  voices; marcato and fermatas above;
  hairpins end at the next mark in any voice of that track, as in Schema 2, and continue
  across systems. Schema 3 marks: slurs as curves from note to note in their voice
  (above for stem-down and below for stem-up notes; with several voices the first
  voice's above and the second's below; nested ones further out, over the notes they
  span, split at system breaks). A start left without an end in its track takes the
  next free, later end of its number, at most four bars on, on the other staff of its
  grand staff and is drawn
  from staff to staff (a MusicXML cross-staff slur arrives so). Two neighbouring tracks
  with a `part` (a MusicXML import gives each staff of a part of several staves its part's
  id, docs/format/gladmusic.md, Tracks) are one grand staff when the parts are the same and
  two parts otherwise, whatever their names, and their slur's end may then be up to twelve
  bars on. Tracks without a `part` keep the rule by name: a grand staff is two
  neighbouring tracks of one preset named as one instrument's hands
  ("Right hand" then "Left hand", with the same prefix) or, for a keys preset, "<name> 1"
  then "<name> 2" (a MusicXML import's names); two violins or two pianos stay apart;
  a start or end still without a partner (its other note deleted) is not drawn, while
  check still reports the open slur (score-model.md, Slurs). `hairpinText` as italic words below with a dashed line to
  the hairpin's end (continued over system breaks); new dynamics as their letters;
  tremolo slashes on the stem (a pair: strokes between the two stems); ornament signs
  above, with their accidental, and a trill's wavy line; pizz. and arco as text above;
  8va/8vb brackets with notes drawn an octave lower/higher; mid-bar tempos above their
  event; `words` in italics above and `rehearsal` boxed above the staff. Pedal marks use Ped. and * at the event's onset (change shows both).
- **Schema 4 notation**: the score draws voices 5 to 8 as voices 3 and 4 (odd voices
  stem up, even ones down, when the staff has more than one voice); staccatissimo and
  marcato with their own signs; an arpeggio as a wavy line before the chord (VexFlow's
  `Stroke`: a plain line for `up`, a line ending in a downward arrowhead for `down`;
  nothing for a single pitch); and a `pedalAt` mark under the staff at the x of its time,
  interpolated between the staff's neighbouring note starts (any voice), or the bar's
  end, as the playback cursor is. A notes track whose preset is a drum voice
  (`DRUM_PRESETS`) has a percussion staff: percussion clef, no key
  signature or accidentals, every note at its preset's place on the kit staff (One
  score) with the kit's notehead, a chord as one stroke. A bar longer than its time
  signature (a long `partial`) is laid out and filled by its own length.
  The score draws repeat barlines, volta brackets, segno, coda and jump texts.
- **Bravura** is `bravura.woff2` from `@vexflow-fonts/bravura` (SIL OFL 1.1), bundled as a
  hashed asset of our own origin and loaded only when the music editor opens. VexFlow's
  `Font.HOST_URL` (jsDelivr by default) is pointed at our origin before any render, and
  the font is loaded with an explicit URL, so nothing is requested from a third party.
- **Selection and keys** (in full: Note entry and editing): click a notehead to select
  that note (in a chord, that pitch only), click the stem to select the whole chord,
  Shift-click to extend to a range. ↑/↓ move the selected notes a step in the key; with
  Ctrl/⌘ an octave, with Shift a semitone. Number keys set the duration with **MuseScore's real defaults: 3 = 16th,
  4 = eighth, 5 = quarter, 6 = half, 7 = whole** (owner, 2026-10-23, through try-0a: the
  brief's list was one off). 1 = 64th and 2 = 32nd.
  `.` toggles one dot (including on 16ths and 32nds); a 64th refuses the dot and asks
  for a longer value. Imported double dots remain visible. `0` and Delete make a rest.
  S, < and > add a slur or hairpin (Editing marks). Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Ctrl+Y) undo and redo.
  The score is in the Tab order, then the chord symbols as one tab stop and the bar
  numbers as one tab stop (a roving tabindex: the stop is the last one focused, else the
  first selected bar, else the first; ←/→ and ↑/↓ move along the group, Home and End
  go to its ends, Enter or Space opens the chord or selects the bar), so a long score
  does not put hundreds of stops before the panel. Test
  (`apps/music/tests/editor.test.ts`): `chord symbols and bar numbers are one tab stop
each and arrows move along them`. Alt+↑/↓ switches notes tracks at the same musical
  position, and ←/→ starts or moves note selection across bars. Shortcuts run only on
  the score surface or editor body; native controls keep Space and Enter activation. A
  pointer click (mouse, pen or touch) on a toolbar or palette button gives focus back to
  the score unless the button moved focus itself (a menu, a popover, the chord editor),
  so the note keys and Space work right after picking a value with the mouse; a button
  pressed with the keyboard keeps focus, so keyboard users tab on through the palette.
  Test (`apps/music/tests/editor.test.ts`): `a pointer click on a palette button gives
focus back to the score, a keyboard press keeps it`.
- **Insert**: clicking a rest on the staff writes a note of the palette's value at the
  clicked pitch (the key signature's accidental applies) and selects the next event
  (Note entry and editing). N, which inserted a copy of the selected note, is retired.
- **Chords**: clicking above a bar opens its chord editor at that beat, with the diatonic
  chords of the key as suggestions. Confirming the current chord leaves the score clean.
  A chord symbol takes a press on at least 24 px of the screen, on a score zoomed out too
  (`apps/music/tests/theme.test.ts`).
  An unknown symbol is refused with a message.
  The toolbar's Add/Edit chord button and K open the selected bar and beat (beat 1
  for a bar selection); Escape closes the editor and returns focus to the score.
- **Bars and sections**: add, duplicate and delete from the toolbar and the bar's context
  menu; add, rename and delete sections; edit the form. The bar menu opens from a
  right-click on the staff or on the bar-number strip, and from a 500 ms touch press on
  the strip; it focuses its first item, ↑/↓ move through the items (wrapping), Home and
  End go to the first and last, Escape closes it and gives focus back to the score.
  The palette's "Shorter notes" menu (•••) closes on Escape and on a press outside it.
  Tests (`apps/music/tests/editor.test.ts`): `the bar menu takes arrow keys, Home, End
and Escape, and opens from the bar-number strip and a touch press`, `Shorter notes
closes on Escape and on a press outside`.
  The bar menu and the chord editor load right after the first open; when that load failed,
  their next use loads them again, and says so if it fails too
  (`apps/music/tests/late-parts.test.ts`: `a bar menu that could not load says so and loads at
the next use`).
- **No native tooltip on the score**: the score surface carries the keyboard summary
  (`keyboardShortcuts`) as its accessible description (`aria-describedby`), not as a
  `title`, so no tooltip covers the staff while notes are placed. Test
  (`apps/music/tests/editor.test.ts`): `the score has no tooltip and describes its keys
to assistive technology`.
  Bar toolbar actions use the explicitly selected bars and are disabled without one;
  with a range of bars selected each acts on the whole range, as one undo step: Add bar
  adds as many empty bars after it, Duplicate copies it as a block after it
  (`duplicateBar` with `toBar`; a range across sections copies each section's part),
  Delete removes every bar of it. The selection is kept: after Add bar or Duplicate it
  is the new bars, after Delete the bar that took the range's place (the last bar when
  the range ended the score). With bars selected, Delete, Backspace, 0 and the palette's
  rest button clear them as Ctrl/⌘+X does (`clearBars` with the chord symbols, every
  notes track), without copying. Tests (`apps/music/tests/editor.test.ts`): `the toolbar's
bar commands act on the whole selected range and keep a selection`, `Delete clears the
selected bars as cut does, without copying`.
- **Top row** (owner, 2026-11-17): the File row's menu buttons, menus and toolbar buttons
  are the SVG family's (shell.md, Editor families): no border box at rest, the kind colour
  for a pressed one, menus with the File menu's surface and rows. Music's toolbar buttons
  keep their text labels beside their icons (narrow screens below), so they take the
  shared look rather than the 28 px square, except the transport's Play/Pause, Stop and
  Loop (Transport below): no border at rest, `--hover` on hover, the
  kind colour on its 14 % fill when pressed (Accompaniment, Play while playing, Loop,
  Metronome, Marks, Suggest chords); a pressed button's label and icon take the kind's hover
  shade (`--kind-music-accent-hover`), which reaches 4.5:1 on that fill in both themes where
  the plain accent does not in dark (3.9:1). Test: `a pressed toolbar button's label reaches
4.5:1 on its kind fill in both themes` (`apps/music/tests/theme.test.ts`). The groups (view, transport, marks, bars) are parted
  by the shared 16 px divider (`.gladoffice-tool-separator`); Keyboard shortcuts left the
  row for the status bar (owner request, 2026-11-20). Library, right after quick access, is
  the shared library button (shell.md, Editor families › Library button), whose look was
  lifted from Music's. The row keeps its wrapping on desktop.
  Test: `the top row takes the SVG family's buttons and dividers`
  (`apps/music/tests/ui2.test.ts`).
- **Toolbar on narrow screens**: at 760 px and below the toolbar hides its text labels,
  so every toolbar button also carries an icon (16 px inline SVG, like the rest of the
  toolbar). A button whose label is hidden keeps its translated label as its accessible
  name (`aria-label`) and its translated tooltip.
- **Panel**: per track the preset, every preset parameter (sliders), gain, pan, reverb send,
  mute and solo, as compact mixer rows with the rest behind Track settings, and a section's
  level and mute through Mix for (Tracks in the panel); the master (reverb, drive, gain, limiter, and "Gentle compression" with
  its amount, a slider shown while it is on; turning it off stores 0, turning it on
  stores the default 1); song settings (title,
  composer: the song's `composer` authors, shown joined with `"; "` and split at `;` when
  changed, the other authors kept, one `setMeta {authors}`; acceptance `the Song tab's
composer field edits the composer authors and keeps the others`; key, time signature, pickup, Show tempo on the score, the changes at the
  selected bar); the Marks tab (Editing marks). The Tracks tab adds, deletes, copies and
  reorders tracks (Tracks in the panel).
- **Transport**: a Play/Pause toggle, a separate Stop button, loop, a position scrubber, the metronome and count-in
  (Metronome in the transport), the tempo (a BPM field). A score that makes no sound
  (its Form, arranged as Play arranges it, holds no event in any track: no note, no drum
  hit, no accompaniment of a chord) neither plays nor exports audio: Play and the audio exports (WAV, MP3, Ogg, M4A, FLAC)
  say "There are no notes to play yet." (`nothingToPlay`) in the status line instead of
  running seconds of silence. The tab's Play (shell.md, Playback control on the tab) says
  the same, and the export handle (Batch Convert, an agent) fails with those words.
  Tests: `an empty score says so instead of playing silence`
  (`apps/music/tests/editor.test.ts`), `an empty score exports no silent audio`,
  `the tab's Play says an empty score has no notes instead of playing silence`
  (`apps/music/tests/import-export.test.ts`). Playback renders in a
  module Worker (same origin, `worker-src 'self'`) and plays through
  `AudioBufferSourceNode`s (Progressive playback below). Without a Worker the page renders
  itself, and loads the synthesizer (`@gladoffice/music-core/engine`) on that first render,
  off the editor's first open (quality.md, First-open time). After an edit the next render
  replaces the audio; playing continues from the same place, in the loop too. Render and Worker failures stop playback, clear the busy state, reject pending
  sample requests and WAV exports, and show a message explaining how to retry; a numeric
  setting out of range plays clamped to its range (format-ops.md, File format), and only a
  setting that is not a finite number blocks synthesis while the score stays open for
  correction.
  Play/Pause, Stop and Loop show no visible text, at any width (owner, 2026-11-20):
  everyone knows these three icons. Each is the toolbar's square icon button
  (`.gladoffice-tool-button`, 28 px; 44 px on a touch screen) with its state in its
  tooltip and accessible name: Play/Pause is “Play (Space)” or “Pause (Space)” as tooltip
  and “Play” or “Pause” as name, pressed while playing; Stop is “Stop”; Loop is named
  “Loop”, with `aria-pressed` and the loop tooltip. The width never changes, so the
  toolbar never reflows when playback starts. Play and Space toggle playback and pause;
  the shortcuts summary says so too (`keyboardShortcuts`: "Space: play or pause").
  Pause silences every current and scheduled source
  and metronome click, keeps the exact position, and leaves the cursor visible and
  draggable; Play resumes from that cursor. Stop returns to the song's start, or the
  active loop's start, and leaves the cursor visible and draggable there too.
  Pause, Stop and disposal cancel Play even while it awaits audio activation or the first render.
  Audio activation may take 5 s (a Bluetooth speaker wakes); after that Play stops and the
  status line says "The browser could not open a sound output. Connect speakers or headphones
  and try again." until the next Play. The wait (`openSound`, `@gladoffice/platform/sound-output`)
  and the words (`@gladoffice/ui/sound-output`, a lazy dictionary loaded on the failure) are
  shared with the Music library's preview and the Audio editor. Firefox without an output device never ends that wait by itself
  (measured 2027-01-01: `resume()` stays pending). Record of the MIDI keyboard ends its take with
  the same words, and Record melody says them in its dialog and releases the
  microphone. Tests: `music player says when the browser opens no sound output, and plays once
it does`, `a paused Play says nothing of a sound output that never opened`, `a failed Play's late
words are dropped once another Play was pressed`
  (`apps/music/tests/player.test.ts`), `a Play that fails says why, until the next Play`
  (`editor.test.ts`), `ends and says so when the browser opens no sound output`
  (`midi-in.test.ts`), `Record melody says when the browser opens no sound output, and releases
the microphone` (`hum-take.test.ts`).
  Tests (`apps/music/tests/editor.test.ts`): `Play/Pause, Stop and Loop are icon-only
square buttons named by their state`, `the Play button shows a spinner while sound is
preparing`; (`apps/music/tests/player-progressive.test.ts`): `music player pauses at its
position and resumes without overlapping sources`, `music player pause cancels pending
playback and count-in`; (`apps/music/tests/player.test.ts`): `music player cancels Play
waiting for audio activation (pause)`. Browser tests (`e2e/web/music.spec.ts`): `music Play and Space
pause and resume from the visible draggable cursor`, `music Stop leaves a draggable
cursor at the song or loop start`.
- **Selecting bars**: a strip of bar numbers runs above each system. A click on a bar
  number, or on a bar's empty area (away from every staff), selects that bar;
  Shift-click extends to a range; dragging along the strip selects the bars it crosses.
  Selected notes count as their bars. Notes and bars are never selected at once (owner,
  2026-10-25): selecting a note clears the bar selection, and selecting bars clears
  the note selection.
- **Clearing the selection** (owner, 2026-10-25): Escape, a press on an empty part of
  the page (outside every bar: the margins, the title, the space beside the systems)
  and a second plain click on a bar that is already selected clear the note and bar
  selection.
- **Loop**: a toggle in the transport (tooltip: loop the selected bars, or the whole song
  when no bar is selected). The loop range is its own state, not the selection (owner,
  2026-10-25): turning Loop on takes the selected bars (selected notes count as their
  bars), or the whole song when nothing is selected. Afterwards clearing the selection
  or selecting notes leaves the loop where it is; a new bar selection while Loop is on
  moves the loop to those bars; an edit keeps it playing where it is (the same bars, the
  whole song growing with it). Turning Loop off removes the loop and its band. The
  looped bars show a band in the loop colour (`--music-loop`) along the top of the
  bar-number strip, above the staff, with rounded ends at the loop's first and last
  bar and a tooltip naming the bars; the selection keeps its own highlight, and the bar
  numbers keep their own colour (the loop green as text on the paper reached only
  2.5-3.5:1, UI sweep 2026-11-18). The score
  shows the form as written (One score), so a bar plays where the form first has it,
  and a range ends at its last bar's first time after that.
  Tests (`apps/music/tests/loop.test.ts`): `loops the selected written bars where the
form first plays them`, `loops the whole song when no bars are selected`, `wraps
playback inside the loop`, `maps a playing time to the written bar of the current pass`;
  (`apps/music/tests/editor.test.ts`) `the loop keeps its bars when the selection is
cleared and follows a new bar selection`, `a note click clears the bar selection and a
second click on a selected bar clears it`.
- **Playback cursor**: a line at the current position once Play, Pause, Stop or a seek
  establishes it, including while paused or stopped at zero. A newly opened score
  keeps the initial note-entry surface clear until the transport is used.
  Seconds map through `beatAt` and
  each expanded bar's `start` and `beats`; loop endpoints map back through `secondsAt`,
  including tempo ramps, fermatas, pickups and meter changes. VexFlow lines the staves' notes up by
  time, so every staff's note starts make the bar's time grid; a whole-bar rest is drawn
  centred and is left out of it; beat 1 of a bar with no note is where the notes start.
  Playback expands repeats; the cursor stands on the written bar of the current pass.
  During the sound tail it stays at the end of the last bar, including when paused.
  Tests: `at beat 1 of every bar the cursor is at the bar first note`,
  `keeps the cursor at the last bar during the sound tail`.
  Initial note-entry regression (`e2e/web/music-entry.spec.ts`): `writes a melody by
clicking, drags a note, adds a chord note, deletes and undoes`.
- **Check**: issues are listed under the score and their bars are marked. The status
  line's issue count is a button whose accessible description is the full list (the
  same text as its tooltip), so keyboard and screen-reader users reach it; a pitch
  outside an instrument's range is written as a note name ("Pitch E9 is outside
  Electric piano’s range A0–C8."), sharps for black keys. Test
  (`apps/music/tests/editor.test.ts`): `the issue count is a button that describes
every issue, with note names`.
- **Problems list** (owner decision #26, M-N7, 2026-11-14): the count opens a list
  (a popover above the status line, `aria-expanded` on the count) with one row per
  issue in the same words. A row with a place goes there and closes the list: an issue
  that names a note selects that note (switching to its track), one that names a bar
  selects the bar, and the score scrolls it into view; an instrument or mix setting out
  of range opens the panel's Tracks tab, a master or reverb setting its Master tab.
  Escape and a press outside close the list. Test (`apps/music/tests/editor.test.ts`):
  `the problems list opens from the count and a row selects its note or bar`.
  Issues carry structured code parameters and keep English fallback text for agent
  callers; both issue tooltips use the current dictionary, including locations and
  numeric ranges. Existing warnings, chord errors and full-score hints also follow
  live language changes. Overlays clamp to an 8 px viewport margin, flip above their
  anchor when needed and scroll internally when taller than the viewport.
- **Theme and language**: chrome takes the tokens and `--kind-music*`; 21 languages, live.
  Selection, cursor, loop, bar-number, issue and chord-hover feedback use semantic
  light/dark tokens; the paper, notation ink and paper edge stay fixed.
- **AI**: the toolbar entry opens the shell's shared agent dock through the music
  agent surface (see Agent surface).

### Progressive playback

Opening a long piece (the library's Canon: 4.5 minutes, six tracks) or changing a
track's instrument used to mean seconds of silence after Play: the Worker rendered the
whole piece before the first sample played. Now:

- **Preloading.** The player asks the Worker for the data files of the score's presets
  (`loadDataFor`) as soon as the score opens and as soon as a preset changes, before the
  render's debounce and before Play.
- **Quick or progressive.** An edit names the finished render the page holds (`have`), and
  the Worker sends only the spans that differ from it (`patch`), when they take at most 60 s
  of rendering with their warm-ups. Anything bigger, such as a score just opened, a mute
  over the whole piece or a new master setting, renders progressively
  (`MusicRenderer.progressive`): chunks in time order, the first one 1 s long, doubling
  up to 8 s, each posted as soon as it is ready. The Worker takes up newer requests
  between chunks, so an edit or a seek does not wait for a whole render.
- **Exact chunks.** A progressive render from the start equals the whole render to the bit,
  whatever its chunks (synthesizer.md, Incremental rendering).
- **What the page keeps.** The player holds the one copy of the finished sound: 32-bit samples,
  or 16-bit ones for a piece over ten minutes (`PackedSound`: each 1,024 samples scaled by
  their own peak, so a sample is off by at most 1/65,534 of the loudest one among them, and by
  as much again for each later edit in the same 1,024). A patch is written into it, and so is a new
  render of the same length. An export gets a copy.
- **From the play position.** When playback wants sound later in the piece (Play after
  a seek, an edit while playing), the Worker first renders from there: the reverb and
  the compressor start at rest 1.5 × the reverb's tail plus 1 s earlier, which matches
  the full render to below −90 dB, like an incremental edit. The exact render from the
  start waits meanwhile, then goes on where it was and replaces those samples; of a piece
  over ten minutes it renders only what is before that place, as the segments after it are no
  longer held. WAV and the other exports always wait for that. A place the exact render
  reaches within such a warm-up is left to it.
- **Playing chunks.** The player plays as soon as the render covers 0.5 s from the play
  position (with a loop: the whole loop), in nodes scheduled back to back on
  the context's sample clock (the `AudioContext` runs at the render's 44.1 kHz, so they
  join sample for sample). Filling a node's buffer can take a slow machine longer than the 30 ms
  it is scheduled ahead: a start of its own (Play, a seek) then begins once the buffer is there,
  and a node that joins what already sounds goes in where its sound is by then, so it never
  sounds into the node after it. The finished render of a piece of at most a minute plays from one
  buffer. A longer one plays in nodes of at most 30 s: when one ends, the next is scheduled
  up to a minute ahead, so a background tab or a busy page does not interrupt it. A loop of at
  most a minute is one looped node over the loop's own sound, silent where the loop goes on past
  the piece's last sound. A longer loop plays in the same parts as a long piece, round after round:
  a part ends on the loop's last sample and the next begins on its first. It holds at most a
  minute and a half of sound beside the piece (2027-01-01; one node for the whole of a 24-minute
  piece held 512 MB). While a new render of the whole piece is made, such a loop goes on from the
  old one, which is kept beside it until then.
  Tests (`apps/music/tests/player-progressive.test.ts`): `a long loop`, with `of a piece of 300 s,
from 20.00003 to 170.5 s, plays from parts that join sample by sample, round after round`, `keeps
the sound it has until a new render of the whole is there` and `goes on in the loop after a page
that slept through its parts`; `a loop of a piece of 635 s from 664 to
672 s is silent past its end`, `a machine that fills a buffer slowly still hears one part after
the other`, `a long count-in leaves no gap after the first node, and a node
copies its samples once`, `an edit that keeps the length of the sound takes the new speed`, `music
player schedules at most a minute of a piece of 1500 seconds ahead`, `music player puts an edit
into the render it has, and plays on`; (`packed-sound.test.ts`) `packed sound is within a
16-bit step of the loudest sample around it, however it is written`. A new render takes
  over from the old audio at the same place once it covers the playhead; until then the
  old audio plays on. The place is the same second after an edit, and the same bar and beat
  after Undo and Redo, the person's own as well as the dock's Before and After (ai.md, Hear an
  AI edit before it is kept). Test (`apps/music/tests/mount.test.ts`): `the person's own Undo
and Redo keep the bar, as Before and After do`.
- **Feedback.** While Play is on and there is no audio at the play position yet (the
  first render, an instrument change, a seek far ahead, a render that falls behind),
  the Play button shows a busy state: a spinner in place of its icon, in the same square
  button, `aria-busy`, and the name and tooltip “Preparing sound…”. Sound starts by itself
  when it is ready; pressing the button again pauses at the pending position. Play is never silent without this indication.
- **Targets.** From Play to sound under 300 ms with the data files cached, and under
  about 1 s on first use (Performance).

### Seeking

- **Scrubber.** The transport has a position slider (`role=slider`, name “Playback
  position”, `aria-valuetext` “m:ss of m:ss”) next to the clock, which shows the elapsed
  and the total time. Clicking or dragging it seeks; Left and Right (or Down and Up)
  step 1 s, Page Down and Page Up 10 s, Home and End go to the start and the end.
- **Dragging the cursor.** In the score the playback cursor line has a grab handle a
  few pixels wide; dragging it along a system moves the position to the bar and beat
  under the pointer (the inverse of the cursor's grid, `tickAtX`), and the seek happens
  on release. The bar-number strip, where a click selects bars, is above the staves and
  keeps its rules. A bar the form plays more than once seeks to the
  time it plays nearest to the current position.
  While dragging, a small translated label near the pointer shows the destination's
  written bar number and whole beat (1-based, in that bar's meter), for example
  “Bar 12 · beat 3”. It follows the same time mapping and loop clamp as the released
  seek, updates as the pointer moves and disappears on release. The grab handle stays
  13 px wide with its existing height. Browser test (`e2e/web/music.spec.ts`):
  `music cursor drag shows the destination bar and beat near the pointer`.
- **Seeking while playing** continues from the new place; **seeking while stopped** sets
  where Play starts, and the cursor shows there. Stop still returns to the start (or
  the loop's start), keeping the cursor visible and draggable. Inside an active loop
  a seek is clamped to the loop.
  A seek stops and disconnects every source of the previous playback, including
  chunks scheduled ahead and sources awaiting a render handover. Repeated seeks and
  late render replies keep only the latest position playing; Stop silences all
  current and scheduled sources. Finished sources are disconnected and released.
  Tests (`apps/music/tests/player-progressive.test.ts`): `music player seeks without
overlapping sources after rendering ahead`, `music player keeps only the latest seek
while a render is pending`, `music player cancels every source during a render
handover (stop)`, `music player releases each chunk only after it ends`, `music player
keeps count-in and loop clicks audible and silences them on seek and stop`.
  Browser test (`e2e/web/music.spec.ts`): `music scrubber replaces all previous audio
and Stop silences every source`.
- **Rendering.** A seek to a place the render does not cover yet asks the Worker to
  render from there first (Progressive playback), so sound starts there about as fast as
  from the start.

### Note entry and editing

Writing a melody is as direct as in Flat (owner, 2026-10-25): pick a value, click the
staff, and the next place is ready for the next note. Every action is one batch of existing ops
(`setNote`, `deleteNote`, `transpose`, `addTuplet`, `removeTuplet`, `addBar`), so it is one
undoable step in the history the agent shares (`apps/music/src/entry.ts` builds the
batches; each op is tried on a scratch copy so the next op addresses what the previous
one left).

- **Note palette**: a strip under the toolbar, always visible: the voice (1 to 4), whole, half, quarter, eighth and 16th notes, a small
  overflow menu with the 32nd and the 64th, the dot, the rest, the tie, the triplet and
  a speaker toggle for play on entry. Every button has a translated name and a tooltip
  with its key, and sharp and flat buttons. The palette holds the **input value** (a
  quarter at the start); selecting a note shows its value.
- **Palette buttons act on the selection** (owner, 2026-10-25): a value button with
  notes selected changes every selected note to that value by the bar-integrity rules
  below (a range is written again from its first event, each event with the new value:
  shorter leaves rests where the range was, longer consumes what follows, a note
  crossing the bar line is split and tied); with a rest selected it splits the rest
  (Rest + value); with nothing selected it only sets the input value for the next
  entry. The dot, rest, sharp and flat buttons likewise act on the selection when there
  is one (the dot toggles on the first selected event's value and applies it to all).
- **Rest + value**: with a rest selected, picking a value splits the rest into rests of
  that value, in the meter's beat groups: a beat in simple meters, a dotted quarter in
  6/8, 9/8 and 12/8. A value shorter than a group fills each group and leaves its
  remainder as the largest rests (a quarter in 6/8: quarter, eighth, quarter, eighth); a
  longer value starts on a group. A value as long as the rest (or longer) leaves it: a
  whole rest with a whole note stays one whole rest.
- **Ghost note**: with a rest selected (input mode), hovering over the staff at a rest
  of the edited voice (or, with a note selected, at that note away from its heads) shows a translucent note of the input value at
  the line or space under the pointer, with ledger lines as needed and a small pitch
  label ("E5"). The key signature's accidental applies.
- **Click to write**: the first click on a rest selects it (input mode, as in Flat);
  with a rest selected, a click at a rest writes a note of the input value there, at
  the ghost's pitch. On touch the first tap on a rest selects it and a second tap on
  that selected rest writes (owner decision #8, M-D19, 2026-11-14): a tap on any other
  rest only selects that one, so a stray tap while scrolling or browsing a piece never
  writes a note; after a note is written the next rest is selected (auto-advance), so
  a tap there writes the next note. What is left of the rest becomes rests of the input value in the
  meter's groups, and the next event is selected (**auto-advance**), normally a rest of
  the same value, so the user clicks note after note. Shift-click extends the selection
  instead.
- **Chord note**: with a note selected, a click above or below it (not on a head) adds
  that pitch to its chord. Shift+A–G does the same with the letter nearest above the
  note. On touch, a long press (500 ms) at a note's column adds the chord note.
- **Drag to change pitch**: any written note can be dragged up or down without being
  selected first; a ghost with the pitch label follows, and the drop moves the note by
  diatonic steps in the key with `moveNotes {steps}`, so a chromatic note keeps its
  offset from the key signature. Dragging a notehead of a chord moves that pitch only
  (`moveNotes` with the ref's `pitch`); dragging its stem, or a head while the whole
  chord is selected, moves the whole chord.
- **Single notes in chords** (owner, 2026-10-25): a click on a notehead of a chord
  selects that note (pitch) only; a click on the stem selects the whole chord; the
  rubber band and Shift-click select whole events, as before. On touch a tap on a head
  selects that note, and a second tap on the same head widens the selection to the
  whole chord. With one chord note selected: Delete, Backspace and 0 remove only that
  pitch (`deleteNote {pitch}`; the last pitch left becomes a rest as before); ↑/↓ (and
  Shift, Ctrl/⌘, the accidental keys) and dragging move only that pitch (`moveNotes`
  with `pitch`; a key move steps over the chord's other pitches instead of landing on
  them); copy and cut take that pitch as a one-note clip (a cut removes only that
  pitch). With the whole chord selected, Delete makes a rest and the moves transpose the
  chord, as before. Alt+Shift+↑/↓ moves the selection to the next higher or lower note
  of the same chord (from the whole chord: its top or bottom note). Ctrl/⌘+↑/↓ already
  moves the selection an octave (MuseScore's binding) and Alt+↑/↓ switches tracks, so
  the chord walk takes Alt+Shift. The status line names the selected pitch. Every edit
  is one undo step. A move (keys, the accidental buttons, a drag) that would take a note
  from inside its instrument's range (the preset's `range`) to outside it is refused with
  "That note would be outside the playable range." (`pitchOutOfRange`) and changes
  nothing; a note already outside may still be moved, so it can be brought back. Test
  (`apps/music/tests/editor.test.ts`): `a move out of the instrument's range is refused
with a message`.
- **Bars always stay full** (Bar integrity): Delete, Backspace and 0 turn the selected
  notes into rests of the same length. A shorter value leaves rests (in the meter's
  groups); a longer one consumes the following notes and rests. A note that would cross
  the bar line is split there and tied into the next bar, as many bars as it needs.
  Writing or lengthening past the last bar of the last section adds a bar, in the same
  step.
- Composition and AltGraph input never enter notes or rests (`Typing enters no note or rest`).
- **Keyboard** (the score focused; a key with Ctrl/⌘ or Alt is left to the browser
  unless listed):

  | Key                              | Action                                                                                                                                                                                   |
  | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | 1–7                              | input value, MuseScore's numbers: 1 = 64th, 2 = 32nd, 3 = 16th, 4 = eighth, 5 = quarter, 6 = half, 7 = whole                                                                             |
  | .                                | dot on / off                                                                                                                                                                             |
  | A–G                              | write that note at the selection (a rest: the input value; a note: its pitch only), in the octave nearest the previous note, then advance                                                |
  | Shift+A–G                        | add that letter's pitch to the selected note's chord, the nearest above its top note (MuseScore)                                                                                         |
  | ↑ / ↓                            | move the selected notes a step, diatonic in the key (owner, 2026-10-25; MuseScore's ↑/↓ move a semitone, here that is Shift+↑/↓); Ctrl/⌘ an octave; the new pitch sounds (play on entry) |
  | # (or + or =) / -                | sharpen / flatten by a semitone. MuseScore's `b` is not used: B is a note name here, so - flattens                                                                                       |
  | ← / →                            | select the previous / next note or rest, across bar lines; Shift extends the selection                                                                                                   |
  | Alt+Shift+↑ / ↓                  | select the next higher / lower note of the same chord (from the whole chord: its top / bottom note)                                                                                      |
  | 0, Delete, Backspace             | rests of the same length; with one chord note selected, only that pitch goes                                                                                                             |
  | T                                | tie to the next note (a rest there takes the pitch; a different pitch is refused); again unties                                                                                          |
  | Ctrl/⌘+3, R                      | triplet from the selected event, as in MuseScore; inside a triplet, back to plain notes. Browsers may keep Ctrl+3 for their tabs, so R does the same                                     |
  | V                                | the next voice, 1 to 4 and round; Shift+V the one before                                                                                                                                 |
  | L                                | write lyrics from the selected note (Lyrics entry)                                                                                                                                       |
  | K                                | add or edit the chord symbol at the selected beat (MuseScore: Ctrl/⌘+K, which browsers keep; C, the app's old key, is now a note name)                                                   |
  | S, <, >                          | slur, crescendo, diminuendo (Editing marks)                                                                                                                                              |
  | Ctrl/⌘+Z, Ctrl/⌘+Shift+Z, Ctrl+Y | undo, redo                                                                                                                                                                               |
  | Ctrl/⌘+=, Ctrl/⌘+−, Ctrl/⌘+0     | zoom in, zoom out, Fit width (up to 100 %); Ctrl/⌘+Alt+1 100 % (Zoom and system spacing)                                                                                                 |
  | Space                            | play / stop                                                                                                                                                                              |
  | Escape                           | clear the note and bar selection                                                                                                                                                         |
  | Ctrl/⌘+A                         | select every bar (never the page's text)                                                                                                                                                 |

  The keys follow MuseScore's conventions without an input mode (owner, 2026-10-25);
  mouse and touch stay Flat-style and modeless. With nothing selected, → and A–G start
  at the first event of the track.
  The view follows the selection: whenever the selected event changes (a click, ←/→, an
  entry advancing to the next event) or a bar selection starts, the score scrolls just
  enough (`block: 'nearest'`, smooth unless reduced motion) to show the selected event
  (for bars, the first selected bar). The playback cursor scrolls only when it reaches
  another system, so the two never fight over the same moment. Test (`apps/music/tests/ui2.test.ts`):
  `the score scrolls the selected event into view when the selection moves`.
  Undo and redo (Ctrl/⌘+Z; Ctrl+Y, Ctrl/⌘+Shift+Z) work wherever focus is in the
  editor, not only on the score: after a toolbar or panel button, a menu or a click on
  an empty part of the page, as the Undo and Redo buttons do (owner report, 2026-11-11).
  A text field (a track name, the chord symbol) keeps them for its own text. Test for
  Ctrl/⌘+A (`apps/music/tests/editor.test.ts`): `Ctrl or Command A selects every bar`.
  N (insert a copy) is retired: auto-advance and A–G cover it.
  **Keyboard shortcuts help** (owner decision #26, M-N9, 2026-11-14; moved by the owner's
  request, 2026-11-20): the shared Keyboard shortcuts button in the status bar, the last
  control before the zoom group's Zoom out (editors.md, Keyboard shortcuts button), opens
  the shared list: the `keyboardShortcuts` summary (the text the score gives assistive
  technology) split at its separators (semicolons in Latin, CJK and Arabic, Japanese 、,
  Korean commas) and each part at its first colon into keys and name, in two columns
  (`src/shortcut-rows.ts`, loaded with the list on first use). Escape and its close button
  close it. Tests: (`apps/music/tests/editor.test.ts`) `the shortcuts button is the last
control before Zoom out and opens the list`; (`apps/music/tests/shortcut-rows.test.ts`)
  `the shortcut summary splits into keys and names in every language`.

- **Selection**: click a note, Shift-click to extend, or drag a box over the staff
  (rubber band, mouse and pen) to select the notes of one voice it touches. The
  selection can be deleted and transposed. Ctrl/⌘+C, X and V copy, cut and paste
  (Clipboard): a copy writes the JSON clip (`application/vnd.gladoffice.music-clip+json`,
  also as plain text) and its MusicXML (`application/vnd.recordare.musicxml+xml`); a
  cut is the copy and `deleteNotes` in one step; a paste reads our JSON, else MusicXML
  from another application, else the editor's last copy, and runs `paste` at the
  selected event (a bars clip at its bar). The MusicXML reader is not in the editor's first
  open: it loads with the first such paste (`import-score.ts`, `onUseAfterOpen`, so an
  offline copy holds it), which lands where the selection was when it was made; if the reader
  does not load, nothing is pasted and the status line says "That change could not be made."
  Our own clip pastes at once. Tests (`apps/music/tests/paste-musicxml.test.ts`): `lands where
the paste was made, though the selection moved while its reader loaded`, `says so and changes
nothing when its reader does not load`, `leaves the reader alone for the editor's own clip,
which pastes at once`; (`tools/tests/check-web-build.test.mjs`) `Music first open holds no
MusicXML reader and no ZIP code`. Selected bars without notes copy as a bars
  clip of every notes track. A paste that runs past the end of the section keeps what
  fits and says so in the status line: "The paste stopped at the end of the section;
  the rest of the clip was left out." (`pasteCut`). Test
  (`apps/music/tests/editor.test.ts`): `a paste cut at the end of the section says what
was left out`. These shortcuts reach the native clipboard in Chromium,
  Firefox and WebKit and return keyboard focus to the score after the operation.
  **Paste as new bars** (owner decision #26, M-N4, 2026-11-14): Ctrl/⌘+Shift+V and the
  bar menu's "Paste as new bars" insert the clip as new bars after the selected bar (the
  last bar of a bar range, the selected note's bar, the bar the menu opened on) instead
  of writing over what is there. As many empty bars as the clip needs are added (a bars
  clip: its bar count; a notes clip: its length over that bar's length, rounded up) and
  the clip is pasted into them from their first beat, as one undo step (`addBar` ops,
  then `paste`); the new bars are selected. This is how "copy these bars to the end" is
  one step. The paste op's own `insert` mode is not used for it: it inserts before a
  bar and cuts a notes clip at the bar line. The menu item reads the system clipboard
  where the browser lets it (`navigator.clipboard.readText`), and pastes nothing when that holds no
  clip of ours; where the browser refuses, it takes the editor's last copy, unless the window lost the focus or a field's text was copied since: something newer may
  then be on the clipboard, and an older copy is never pasted for it. With nothing to paste
  the status line says "Copy notes or bars first, then paste them." (`pasteNothing`), which
  then helps too. Test (`apps/music/tests/paste-musicxml.test.ts`): `pastes the last copy, but
never one that may be older than the clipboard`. Test (`apps/music/tests/editor.test.ts`): `paste as new bars
inserts the clip after the selected bar instead of overwriting`.
- **Voices 2 to 4** (2 from the start, 3 and 4 since 2026-12-31): the palette's voice buttons,
  V (the next, 4 then 1) and Shift+V (the one before) choose the voice that clicks, taps and keys
  write into, in the staff and the piano roll; a selected note gives way to what the other voice
  has at its time. A bar without the voice offers a full-bar rest there to write into. A click on
  a note of any voice, an imported staff's 5 to 8 too, switches to it. Writing, moving, values,
  ties, triplets, chords, marks and the clipboard are voice 1's, through the same ops with
  `voice`, one undo step each; the assistant, the CLI and MCP have them already.
  - Under the pointer the nearest head counts, then the nearest stem; where two voices meet at one
    place (a unison, a shared stem) it is the edited voice's. A band takes the edited voice's
    notes when it touches any, else those of the first voice it touches.
  - Where another voice's head is in the way of a click, the letter keys write the note.
  - Delete, Backspace, 0 or the Rest button on rests of a voice above 1 that holds only plain rests
    in that bar takes the voice out of the bar (`deleteVoice`), else its rests would stay in the
    score for good. A voice with a note or a mark there stays, and voice 1 always does.
  - No new op, format field or string. Moving notes from one voice to another is not part of this.
    Size budget: 100 source lines more; no first-open budget rises.
  - Tests: (`apps/music/tests/voices.test.ts`) `two taps write into voice 3 of a bar without it,
and a drag moves its note alone`, `a band over several voices selects the notes of the edited
one`, `the note under the pointer`; (`apps/music/tests/entry.test.ts`) `writes, moves, lengthens
and deletes in voices 2 to 4 and leaves the others alone`, `V goes round the four voices, and back
with Shift`, `a voice of only rests leaves its bar, never voice 1 or one with a note or a mark`;
    (`apps/music/tests/commands.test.ts`) `music voices 2 to 4`; (`e2e/web/music-entry.spec.ts`)
    `voice 3 is written, moved and taken out of a bar with the mouse, voice 1 kept`.
- **Play on entry**: a written, chorded, dragged or moved note sounds for 0.6 s with the
  track's instrument (rendered in a separate render Worker from a one-beat score). The
  speaker toggle turns it off; the choice is kept per browser in
  `localStorage['gladoffice-music-play-on-entry']` (`on` / `off`, wrapped in try/catch).
- **Phone layout**: at 760 px and below the side panel is a bottom sheet that starts
  collapsed to its tab strip, so the score gets most of the screen; a tab, its handle
  (an expand button with `aria-expanded`) or the Marks button opens it, up to 60 % of
  the height, and the handle collapses it again. Where 60 % would leave little more than
  the tabs, as with the piano keyboard open, it takes up to 168 px, and in a window at most
  760 px high the keys are 96 px high, not 128. In the status bar a
  long note name takes lines of its own above the key, the time and the zoom. E2E
  (`e2e/web/music-phone-listen.spec.ts`): `music phone: the Marks panel shows its note above
the piano keyboard`.
- **Desktop: select first, kept** (owner decision #8, M-N12, "try first, then pick with
  evidence", 2026-11-14). Both rules were tried against the review's observations
  (the Alpha music usability review of 2026-11-13, findings 1.2, 1.6 and 8.3) as
  scenarios on the one rule
  function the score uses (`restClickWrites`, `apps/music/src/entry.ts`):
  - writing a first melody of n notes by mouse: "first click writes" takes n clicks,
    "select first" n + 1 (one click more, once, and the status line names the selected
    rest at once);
  - selecting a rest to split it (Rest + value), to paste at it, to set its chord beat
    or to start a Shift-click range: "first click writes" cannot select a rest with the
    mouse at all (every click writes), "select first" takes one click;
  - a click on a library piece only to look at it or start playback there: "first click
    writes" changes the piece (the edit 8.3 saw on touch), "select first" does not;
  - the second note landing at the wrong pitch (1.2) came from the banner moving the
    staff, fixed by the overlay banners, not from the rule.
    So the desktop keeps "the first click selects, a click at a rest then writes": one
    extra click per melody against a mouse that can never select a rest and accidental
    edits. Test (`apps/music/tests/entry.test.ts`): `a click at a rest writes only once a
rest is selected; on touch only a second tap on the selected rest writes`.
- **Touch**: tap to select, tap the selected rest again to write, drag a note to move it (the page does not scroll
  while a note is dragged), long press for a chord note. The palette wraps on narrow
  screens and its buttons keep at least the control height.
- **Hit areas**: on a desktop pointer every control is at least 24 px in its smaller
  dimension and the standard ones 28 px: the bar-number strip 24 px high with 11 px
  numbers, chord symbols at least 24 × 24, track names, the play-order chips' remove
  buttons, sliders and the scrubber 24 px, Mute and Solo 28 × 28, the drum steps 24 px
  high, chord and expression chips, the Sound disclosure and checkbox and radio rows
  28 px, the playback cursor's handle 24 px wide. Every select, field and slider in the editor, the
  Transpose popover's Interval included, is the shared form control (the editor's root
  has `gladoffice-form`; selects and fields 28 px; shell.md, UI consistency). On a
  coarse pointer (`@media (pointer: coarse)`, one block at the end of `music.css`)
  the toolbar and palette tools, panel tabs, toggles, chips, steps, selects, fields,
  menu rows and the bar-number strip grow to 44 px. Test
  (`apps/music/tests/theme.test.ts`): `music controls meet the desktop hit-area sizes
and grow to 44 px on touch`.

Tests (`apps/music/tests/entry.test.ts`): `splits a rest into rests of the picked value
by the meter's beat groups`, `a value as long as the rest leaves it`, `writes a note
and selects the next rest of the same value`, `adds a bar when writing past the last
bar`, `adds a chord note above or below the selected note`, `steps through the notes of
a chord`, `a shorter value leaves
rests and a longer one consumes what follows`, `writes into voice 2 of a bar that has
none yet`, `a value for a selected range rewrites
each event with it, bars staying full`, `a note crossing the bar line is split
and tied`, `drags a note by diatonic steps in the key`, `ties to the next note and
fills a rest after it`, `maps keys to entry actions`, `picks the octave nearest the
previous note`; (`apps/music/tests/editor.test.ts`) `keyboard-only entry writes a
melody end to end and every action is one undo step`, `arrows move the selected note
and the selection, palette buttons act on the selection`, `copies, cuts and pastes the
selection through both clipboard types`, `a single chord note is deleted, moved and
copied alone, the whole chord as before`, `the palette has labelled
buttons and remembers play on entry`; (`e2e/web/music-entry.spec.ts`) `writes a melody
by clicking, drags a note, adds a chord note, deletes and undoes`, `music Ctrl+Z and
Ctrl+Y undo and redo wherever focus is in the editor, except in a text field`
(`e2e/web/music-track-names.spec.ts`), `a click on a chord's
head selects that note, the stem the chord; an empty click clears; the loop band
stays`.

### One score

The staff view shows the form as written, with repeat signs, voltas and
jumps. Playback expands the repeats.

- **Notes tracks** are drawn and edited as described in Note entry and editing.
- **Accompaniment** (auto tracks: pad, arpeggio, bass and drums) is drawn in the same
  score from the arranger's events (`arrange()`): each written bar shows what the form
  plays the first time it reaches that bar; a bar the form never plays is rests.
  Simultaneous notes are one chord; a note lasts until the next one starts, the bar line
  splits it with a tie (kept only into the bar that follows in the written score), and
  lengths that are not one note value are written as tied notes. A staff whose notes go
  both well below and well above middle C (lowest under G3 and highest over E4,
  spanning more than two octaves) is a grand staff, split at middle C; otherwise the
  clef follows the range. The drum tracks merge onto one percussion staff, labelled
  Drums, with a percussion clef and no key signature: kick on the bottom space (F4),
  snare on the third space (C5), hi-hat above the top line (G5) with an x notehead, ride
  on the top line (F5) and crash above the staff (A5) with x noteheads; another drum
  preset sits on E5.
- Accompaniment staves use a lighter **document ink** (`#5c5c5c`, fixed, not a chrome
  token), so the score and its exports look the same in both themes.
- Changing chords, patterns or the form redraws the accompaniment at once.
- Clicking an accompaniment note selects its bar and shows a hint: "Generated from the
  chords and pattern. Change the chords or the pattern, or convert this track to notes to
  edit it." The hint offers **Convert to notes**, which runs the core `freezeTrack` op
  (the drum kit freezes every drum track), one undo step.
- **Show accompaniment tracks**: a toolbar toggle, on by default, hides or shows the
  accompaniment staves. It is remembered per document in this browser
  (`localStorage['gladoffice-music-accompaniment:<file id>']`, `on` / `off`, wrapped so a
  blocked storage only loses the memory); the old `gladoffice-music-view:<file id>` key
  is no longer read. The editor exposes the state (`EditorHandle.showAccompaniment()`)
  for the PDF and image export.
- A score with only auto tracks just shows them.
- Systems break by the page width and never run past the page.
- Tests (`apps/music/tests/full-score.test.ts`): `music score draws auto tracks with the
arranger's pitches at each written bar's first pass`, `music score merges drums onto one
percussion staff`, `music score respects silenced bars and ties held chords`, `music score
fits every system in the page`, `music score hides accompaniment when the toggle is off`;
  `music editor shows accompaniment by default and remembers the toggle per document`
  (`apps/music/tests/mount.test.ts`).

### Files of a newer version

A `.gladmusic` of the same `schema` and a higher `minor` (format-ops.md, File format ›
Versions) opens with what this version does not know left out, and the status line says
"This song was made with a newer GladOffice and is read-only here. Use Save As to keep a
copy you can edit." (`newerFile`). Every edit is refused with the same line, the AI's
too (`MusicController.readOnly`). The file is never saved over: the editor asks the
shell for `onSaveAsFirst`, so the tab's first Save opens the save picker, and a recovery
copy is the file's own bytes. The Save As writes this version's file (schema 2.0 to 2.2,
without what was left out); once it is written (`saved`), the tab edits that copy normally.
Acceptance (`apps/music/tests/mount.test.ts`): `a file of a newer minor version opens
read-only until Save As`.

A `.gladmusic` package with sampled instruments (reserved for Beta; music.md, Instrument
sounds as data) opens its score the same way, read-only until Save As, with "This song
uses sampled instruments, which this version cannot play yet. It is read-only here; use
Save As to keep a copy without the samples." (`sampledFile`) in place of `newerFile`, so
the samples are never saved away.

The Master tab (`MasterPanel.svelte`) ends with **Keep the instrument sounds in the file**
(`keepSounds`, off for a new song; `setMaster {keepSounds}`; music.md, Instrument sounds
as data). It is checked when a track keeps its voice. A track's sound sliders show the
kept voice's parameters when it keeps one.

The same refusal holds while the file is edited in another window (shell.md, Same file in
several windows: `EditorHandle.setReadOnly`, `MusicController.lockedElsewhere`), Undo and Redo
included, with the general "That change could not be made." in place of `newerFile`; Edit
here lifts it. Acceptance (`apps/music/tests/read-only.test.ts`): `a score open in another
window refuses edits, Undo and Redo`.

### New song

New Score opens a starter, not an empty page (owner, 2026-10-23): eight bars in C major,
4/4, chords C – G – Am – F twice, the default pad, arpeggio, bass and drum tracks
playing, and an empty melody track, so Play makes music at once and only the melody is
left to write (`apps/music/src/starter.ts`). Test: `starts a new song from a starter
that plays: chords and accompaniment, no melody` (`apps/music/tests/mount.test.ts`).

- **New-song card** (owner, 2026-12-07; it replaces the empty-melody banner): a new song
  (the starter; never an opened file, an import, a library piece or the example song)
  opens with a small card over the middle of the score area, in the pattern of the Image
  editor's start card (image-editor.md, Start card and canvas size). It holds a heading
  "New song" (`newSong`); the accompaniment choices as buttons, "No accompaniment"
  (`style_none`) and each style that fits the meter (Accompaniment styles), Pop marked
  chosen (`aria-pressed`) as the starter's own band; then "This song has no melody yet.
  Click on the staff to write one, or type A–G." (`emptyMelody`) with **Open the example
  song** and **Music library…**; and the shared dialog close button
  (`gladoffice-dialog-close`, `@gladoffice/ui/dialog-frame.css`) named Close (`close`).
  Choosing a style runs `setAccompanimentStyle` (one undo step; the chosen one, already
  in place, runs nothing) and closes the card; ×, Escape, Open the example song, Music
  library… and any edit (the first note written, a change in the panel) close it too,
  leaving the song as it is, so Pop is the chosen style while it shows. A letter A–G
  typed on the card closes it and goes to the score, which writes the note. Focus moves to the
  chosen style when the card opens, also when the shell hands the editor the focus, and
  back to the score when it closes from the card.
  Whether it shows is the editor's state, never stored. Tests
  (`apps/music/tests/new-song.test.ts`): `a new song opens with the new-song card, an
opened file never`, `a style chosen on the new-song card applies in one undo step and
closes the card`, `the new-song card closes with ×, Escape and the first note, focus
back on the score`. E2E (`e2e/web/music-entry.spec.ts`): `the new-song card offers the
accompaniment, closes with Escape and the staff stays put`.
- **Suggest chords banner**: it lies over the top edge of the score area instead of
  taking a row above it, so the staff never moves under the pointer when it appears or
  goes, and ends with the shared × (owner, 2026-11-24), which is Cancel: it drops the
  preview with the banner. Tests (`apps/music/tests/ui2.test.ts`): `the suggestion banner
overlays the score instead of pushing it down`, `the suggestion banner closes with its ×
button`.

- **One name** (owner decision #38, 2026-11-14): a new document is "Untitled song" in
  the tab (the shell's `untitled_music`), the page title and the saved file
  (`untitledTitle`); "score" is not used for it. A song not yet saved as a file of its
  own (a new song, an import, a library piece, the example song) reports its tab name
  without the extension, as a new document in the other editors is named ("Canon in D",
  "tune"); an opened or saved `.gladmusic` file keeps its file name, extension included
  (shell.md, Tabs › Names), also when the shell restores it with unsaved edits after a crash
  (the shell says the tab is `named`; release suite, 2026-12-21: the restored tab lost its
  extension as the editor mounted). Saving still writes `<name>.gladmusic`. Test
  (`apps/music/tests/mount.test.ts`): `an unsaved song's tab name has no extension, an
opened file keeps its file name`; E2E `music: an unsaved edit survives a browser crash`
  (`e2e/web/data-safety.spec.ts`).
- **The example song** is Pachelbel's Canon from the music library (owner, 2026-10-25;
  `classical-pachelbel-canon`, fetched through `@gladoffice/music-library/files` from our
  own origin when asked for, never bundled). It opens in its own tab named after its
  title, unsaved; a failed fetch says so and leaves the editor as it was. New documents
  still start from the C major starter. The File menu keeps **Open the example song**.
- **Music library**: the toolbar has a library button (label "Library", tooltip "Open a
  piece from the music library") beside the File menu, which asks the shell for the
  library view as File › Music library… does. Home's Music card opens that view
  through its piece-count button (music-library.md, Shell). The toolbar icon lives
  beside its only user in `apps/music/src/music-library-icon.ts`.

### Tracks in the panel

The Tracks tab manages the tracks with the core track ops (Tracks), each one undoable
step (owner, 2026-10-25):

- **Add**: at the top of the tab, above the tracks (owner, 2026-11-14, #27: a long track
  list no longer hides it at the bottom), "New track" (Notes, or an accompaniment role: Pad,
  Arpeggio, Bass line, Kick, Snare, Hi-hat) and "Instrument" (Default instrument, or any
  preset) and **Add track** run `addTrack` (`kind`, `role`, `drum`, `preset`). A new
  Notes track gets the next free numbered name ("Melody 2", "Melody 3": the stored
  English name, shown translated with its number), becomes the edited track with its
  first event selected, so the score scrolls to its staff. Typing a letter on a track
  whose instrument's range centres below middle C (cello, bass instruments) starts near
  that centre rather than in the treble octave. Test (`apps/music/tests/ui2.test.ts`):
  `a new notes track gets a numbered name, is selected and starts in its instrument's
octave`. Test (`apps/music/tests/ui2.test.ts`): `Add track sits at the top of the
Tracks tab, above the tracks`.
- **Mixer rows** (owner, 2026-11-14, #27, M-N5: every setting of every track open made
  the tab about 1700 px long for the starter's seven tracks). Each track is one compact
  mixer row of two 28 px lines in the 300 px panel (one line cannot hold six usable
  controls at that width): the grip, the name, Mute, Solo and a **Track settings**
  disclosure (aria-expanded); under them the instrument (a select), the level and the pan
  (sliders named Level and Pan, their value in the tooltip). The disclosure opens the
  rest: Move up, Move down, Duplicate, Delete, the Name field, the reverb send, the
  accompaniment pattern (arpeggio speed, lowest note; a drum's steps are in the Drum grid) and the Sound
  parameters; every track starts closed. Tests (`apps/music/tests/ui2.test.ts`): `each
track is a compact mixer row: name, instrument, level, pan, mute and solo, the rest
behind Track settings`.
- **Mix for** (owner, 2026-11-14, #28): a select above the rows, Whole song (the default)
  or a section by name. With a section chosen, each row's Level and Mute are that track's
  level and mute in that section (`setSectionMix`; the level reads from −24 to +12 dB,
  0 = the track's own level); the instrument, pan, solo and the other settings stay the song's,
  as solo is song-wide (Score model, Section mix). A deleted section falls back to Whole
  song. An accompaniment track's speed and lowest note (`TrackPattern.svelte`, 2026-12-31) are
  that section's too: they show what plays there, a change writes the section's override
  (`setTrackPattern` with `section`), and **↺ Same as the whole song** (`likeWholeSong`) under
  them takes it away. A track silenced in the section says No accompaniment above that button;
  a change lets it play again, as in the Drum grid. A lowest note outside 12 to 100, or an emptied
  field, is put back. Tests: `Mix for a section sets that section's level
and mute, one undoable step each` (`apps/music/tests/ui2.test.ts`); `with a section in Mix for,
speed and lowest note are that section’s, and ↺ takes them back`
  and `an emptied or impossible lowest note is put back and writes nothing`
  (`apps/music/tests/panel-controls.test.ts`).
- **Drum grid** (2026-12-31): a disclosure under Mix for (`drumGrid`), closed at first, for a
  song with an auto drum track (`DrumGrid.svelte`, loaded after the first open). One row per
  drum track, one button per 16th of the bar, 16 to a line. A press goes loud (1), soft (0.5),
  off; a hit a style wrote at 0.75 or more counts as loud, any other as soft, and a soft hit is
  half filled. Each press is one undo step, `setTrackPattern`. With Whole song in Mix for it
  edits the tracks' own rows, which it does in place of the steps Track settings had; with a
  section it shows what plays there and writes that section's override, and **↺** (Same as the
  whole song, `likeWholeSong`) on a row with an override takes it away. A drum silenced in
  the section is an empty row, and a press lets it play again. A pattern of a single bar
  (the assistant and the CLI write them) plays over both and is not shown. The grid is one Tab stop: the arrow
  keys, Home and End move in it, and time runs left to right in every language. Tests
  (`apps/music/tests/drum-grid.test.ts`): `a press in the drum grid goes loud, soft and
off, one undo step each`, `with a section in Mix for the grid edits that section alone, and ↺
takes it back`, `the drum grid is one Tab stop with arrow keys`.
- **Delete**, **Duplicate**, **Move up** and **Move down** buttons on every track run
  `deleteTrack` (refused for the last track; the status bar says that undo brings it
  back), `duplicateTrack` and `moveTrack`. A grip (⠿) drags a track onto another
  one's header to put it there; the buttons are the keyboard way.
- **Convert to notes** (`freezeTrack`) stays on the accompaniment hint (One score).
- **Written for** (2026-12-30): under the clef, a select sets the key the part's player reads
  (`setTrackTranspose`; format-ops.md, Tracks › Written key): **As it sounds**, the usual
  transposing instruments by the note their written C sounds and the semitones, as "B♭ (−2)",
  and an imported part's own. The staff's key signature and notes move at once; nothing else does.
- **Tablature** (decision 2026-12-31; format-ops.md, Tracks › Tablature): under Written for, a
  select puts tablature under the staff: **None**, guitar, guitar in drop D and DADGAD, bass, bass
  with 5 strings, ukulele, mandolin (`setTrackTab`); a file's own tuning shows as its strings.
  **Capo (fret)** stands under it while it is on. Its lines stand under the staff's words, pedals
  and dynamics, 12 px apart, with TAB at each line's start and the fret numbers under their notes;
  a held note has none. Rhythm is read from the staff. PDF, PNG, SVG and the score video draw the
  same. A click on a number selects that note (of a chord: that note alone), as a click on its head
  does; it is not dragged, and a click beside the numbers selects the bar, for no pitch can be read
  there. The Marks tab has **String** for the one selected note: Automatic (the rule's) or a string
  that plays it, with its fret (`setNote` `strings`). It loads with the panel's late parts.
  Tests (`apps/music/tests/tab.test.ts`, `music tablature on the score`): `numbers stand under
their notes on their strings, a held note has none`, `the tablature is below the lyrics and moves
the next staff down`, `a click on a number is its note, beside it the bar`, `Tablature, Capo and
String are one undo step each`; `apps/music/tests/score-export.test.ts`: `the PDF shows the
tablature's numbers`.
- **Clef** (owner decision #5, 2026-11-14): a notes track's settings have a **Clef**
  choice under its Name: Automatic (chosen from the notes or the instrument,
  Tracks › Clef), Treble, Bass, Alto and Tenor (`setTrackClef`, one undo step). A
  drum voice's track has none.
- **Clef from here** (decision 2026-12-31): a row of the bar menu. It opens the same four clefs and
  **As before** below it, for the staff that was right-clicked, else the current track, whose name
  it shows when the song has several such staves; the bar's own change is marked. A choice is one
  undo step (format-ops.md, Tracks › Clef changes). On a drum or accompaniment staff it is disabled.
- **Mute and Solo** show icons (owner, 2026-12-07): Mute Lucide's `volume-off` (a speaker
  with a slash, the mute icon everywhere in the app: Audio's tracks, the video viewer and
  the show's Mute toggle too), Solo Lucide's `user`; they are named Mute and Solo for assistive
  technology (`aria-label`), and a pressed one keeps its accent fill. Move up, Move down,
  Duplicate and Delete in a track's settings show Lucide's `arrow-up`, `arrow-down`, `copy`
  and `trash-2`, as in the design editors' panels. A muted track's name on the score is
  dimmed (opacity, no colour of its own). An accompaniment track's **Lowest note** shows
  the note's name ("A3") beside its number. Test (`apps/music/tests/ui2.test.ts`): `mute and solo are named in
full, a muted staff is dimmed and the lowest note shows its name`.
- **Rename** (owner, 2026-11-02): double-clicking a track's name in its header, or
  pressing Enter or F2 on the focused name, turns it into a text field holding the name
  as shown; the track's settings also have a **Name** field under its buttons. Enter or
  leaving the field commits `setTrackName` (one undoable step; an unchanged or blank
  name commits nothing, even when the name has trailing spaces), Escape restores the name and commits nothing.
- **Track names** shown (`trackName`, `apps/music/src/names.ts`): a stored name is shown
  as stored, except the default names of new scores (Melody, Low melody, Pad, Arpeggio,
  Bass, Kick, Snare, Hat) and a curated list of standard part names the library uses
  (Violin, Viola, Cello, Double bass, Flute, Piccolo, Oboe, English horn, Clarinet,
  Bass clarinet, Bassoon, Contrabassoon, Horn, Trumpet, Trombone, Bass trombone, Tuba,
  Timpani, Percussion, Triangle, Cymbals, Bass drum, Snare drum, Harp, Celesta, Piano,
  Harpsichord, Organ, Guitar, Continuo, Solo violin, Solo cello, Right hand, Left hand,
  Pedal, Voice, Soprano, Alto, Tenor, Bass on a choir preset, Soprano and alto, Tenor
  and bass, Chords, Primo right hand, Primo left hand, Secondo right hand, Secondo left
  hand) and the instrument names library tracks are renamed to after re-orchestration
  (music-library.md, Track names after re-orchestration: a preset's own label, such as
  Electric piano, Marimba, Choir, Cajón, Congas, Shaker, String section, shown as that
  preset's label), which show in the interface language; such a name followed by part numbers
  ("Violin II", "Horn 3", "Flute 1, 2", "Right hand 2") shows the translated part with
  the same numbers. A name someone typed is shown as typed when it is not on the list;
  typing a listed name ("Violin") gives the listed name's translation, as for the
  default names.

### Accompaniment styles

(Owner, 2026-11-14, #34, M-N11.) A style sets the band's patterns at once: the arpeggio,
the bass line and the drum rows, as `setTrackPattern` ops on the tracks' defaults, one
undoable step. `ACCOMPANIMENT_STYLES` and `accompanimentStyleOps(doc, style)` live in
`packages/music-core/src/styles.ts`, so the editor and outside agents share them.

- **Styles**: Pop (the starter band's own patterns, `defaultTracks()`), Ballad, Rock,
  Disco, Bossa nova, Latin, Funk, Reggae and Country, written for 4/4, Waltz for 3/4, 6/8
  ballad for 6/8 and 5/4 groove for 5/4 (the last six 2026-12-30). A style is offered when
  the song counts the same unit and its beats divide the style's or the style's divide them
  (the 4/4 ones but Reggae also in 2/4, Waltz in 6/4, 6/8 ballad in 3/8 and 12/8); with no style that
  fits (7/8) only No accompaniment is offered. The bass repeats in a longer bar, as a drum
  row does. An arpeggio step of velocity 0 is a rest, so a style can play off the beat.
- **No accompaniment** (owner, 2026-12-07): the choice `none` deletes every auto track in
  one undoable step (each as `deleteTrack` does), keeping the notes tracks and the chord
  symbols. It fits every meter; a score of auto tracks alone is refused, as a score keeps
  one track.
- **What changes**: every auto track's default pattern by its role (arpeggio order, rate and
  accents; bass hits; pad patterns have nothing but their register and stay), drum rows by
  the drum track's part (its preset `kick`, `snare` or `hat`; other drum voices keep
  theirs). Registers (`low`, `rootLow`) and a drum row's `pitch` stay as they were. A drum
  row is the style's row repeated or cut to the bar's 16ths (`barSteps`). Section and bar
  overrides, instruments and the mix are kept.
- **One section** (owner, 2026-12-07, item 4): `setAccompanimentStyle {style, section}`
  writes the style as that section's pattern overrides instead of the defaults
  (`setTrackPattern` with `section`; format-ops.md): each auto track the style changes gets
  its styled pattern, built from its section override when that is a pattern, else from its
  default; a track the style leaves alone (a pad, another drum voice) that the section had
  silenced inherits again, so a style undoes the section's No accompaniment. `none` with a
  section keeps the tracks and silences every auto track there: a `null` section override,
  the score's existing silence (Score model), not the section mix's mute, so Mix for keeps
  its own mute and level; the section's bar overrides of auto tracks go, as a bar's own
  pattern would still play. In a section with patterns of its own the select also offers
  **Same as the whole song** (`likeWholeSong`, 2026-12-31), which takes them all away in one
  step (`setTrackPattern` `"inherit"` per track). A style keeps the bar overrides; a style that changes none of
  the band (a pad alone) is refused, saying so, so no empty undo step is kept. Other sections and the defaults are untouched.
  A song whose Form, arranged as Play arranges it, holds no note and no accompaniment event
  is silent for Play and audio export (Transport, `isSilent`): a bar override added back
  after No accompaniment sounds, a section left out of the Form does not. A score with a
  written note answers without arranging; an accompaniment-only one is arranged once on the
  main thread at its first Play after an edit. That costs 5–9 ms for 1,024 bars and seven
  tracks (measured 2026-12-10, load ~60), so Play does not share the render Worker's
  arrangement: the Worker protocol would change for no felt gain.
- **Drum fills** (2026-12-31): a switch under the select, **Drum fills** (`drumFills`), for a
  song with an auto kick, snare or hi-hat; it runs `setGlobal {fills}` and is kept in the song
  (`global.fills`, 2.2), off unless chosen. The fill is played, not written: `drumRow`
  (`packages/music-core/src/drum-fill.ts`) ends the row of each of the three in a section's
  last bar, every time the form plays it, and in the bar a Fine or a coda ends it with, so it
  follows a new style, an edited row and bars added
  later. It takes the bar's last eight 16ths, six in a compound meter, four in a bar under
  four quarters: the snare grows to the loudest hit of its own row, the kick marks its start, the
  hi-hat rests. The song's last bar has none, as nothing follows. A bar's own pattern plays as
  written, a silent row stays silent, and other drum voices play on. A drum track cannot be
  frozen (`freezeTrack`) while the song's last section also plays earlier or a section ends at a
  Fine, as a bar then differs by pass; the refusal names the bar. Without `fills` every song plays as before.
- **Intro and ending** (2026-12-31): two buttons under the Song tab's sections, **Add intro**
  (`addIntro`) and **Add ending** (`addEnding`), for a song with an auto track; without a chord
  symbol they are disabled. Each is one undo step, `addSection {name, generate: 'intro' |
'ending'}`, and makes an ordinary section that is edited, moved and deleted like any other;
  the notes tracks rest in it. The **intro** goes first in the sections and the form: the last four
  bars the form's first section plays, as their end leads to the section's start. The **ending**
  goes last: the last two bars played, the second slowing to 80 % of the tempo, then a bar of the
  home chord (the last chord when its root is the key's, else the key's own triad), on which the
  pads and one bass note are held, the kick and hi-hat strike once and the rest is silent. A
  chord held into the first bar is written there, and so are a key, a meter and a tempo other
  than the song's. The ending's tempo is the one played last, and a short bar stays short. A
  style of the source section alone is copied. Refused with a reason: no auto
  track, no chord in those bars. Code: `packages/music-core/src/ops/generate-section.ts`.
- **Tracks tab**: an **Accompaniment style** select (`accompanimentStyle`) above Mix for,
  its first option "Choose a style…" (`chooseStyle`), then No accompaniment (`style_none`)
  and the styles that fit (`style_<id>`); choosing one
  runs the op `setAccompanimentStyle {style}` (format-ops.md, Op catalog), which the agent
  and `music apply` share, and the select goes back to its first option. It is shown
  whenever the score has an auto track, whatever the meter. With a section chosen in Mix
  for, the choice applies to that section alone (`section`: One section above).
- Tests (`packages/music-core/tests/styles.test.ts`): `every accompaniment style sets the
band's patterns, keeping registers, overrides and other drum voices`, `styles are offered
by meter and their drum rows fit the bar`, `every style fills each bar of its own meter and
of one twice as long, and no more`, `setAccompanimentStyle sets a style's patterns and
refuses one that does not fit`, `setAccompanimentStyle none deletes every auto track and
keeps the notes and chords`, `a style for one section writes that section's overrides and
none silences it`, `drum fills end every section but the last in what the kit plays, and
change nothing else`, `a drum fill takes a beat of a short or compound bar and stays in the
bar`, `a drum fill comes where a jump ends the section`, `drum fills are saved in the song and
need version 2.2`, `an ending takes what is played last: the tempo, a held chord, a short bar`, `an intro is the band on the first section's last
four bars, before it`, `an ending repeats the last two bars, slows and holds the home chord`,
  `an ending in a minor key goes home to its minor chord, and to the song's own colour of it`,
  `an intro or ending needs a band and chords, and places itself`; (`apps/music/tests/ui2.test.ts`):
  `Drum fills in the Tracks tab is one undoable step, shown for a kit alone`, `Add intro and Add ending in the Song tab add a section each, one
undoable step`, `an
accompaniment style sets the band's patterns in one undoable step`, `No accompaniment in the
Tracks tab removes the band in one undoable step`, `with a section in Mix for, the style
applies to that section alone`; (`apps/music/tests/new-song.test.ts`): `a song silenced in
every section by No accompaniment has nothing to play`, `a bar override after No
accompaniment plays, a section out of the Form does not`.

### Suggest chords

The toolbar's **Suggest chords** button (tooltip: "Suggest chords from the melody, for the
selected bars or the whole song") runs the harmonizer, rule-based, no AI (owner,
2026-10-25; `apps/music/src/suggest.ts`). It is shown whenever the score has a notes
track, with or without an auto (accompaniment) track: an imported melody (MusicXML,
MIDI, ABC) has none, and the chord symbols it writes need none (owner decision #26,
M-P12, 2026-11-14).

- **Scope**: the selected bars (bars picked on the strip, or the bars of the selected
  notes), one `harmonize` op per section span; with nothing selected, the whole piece:
  per section, one `harmonize` from the first to the last bar where the edited notes
  track has a note, so bars before and after the melody (and sections without one) keep
  their chords.
- **Preview**: the suggested chords replace the bars' chord symbols on the score in the
  selection colour (chrome feedback, never exported), and a banner says "The suggested
  chords are shown in colour." with **Accept** and **Cancel**. Nothing changes until
  Accept, which applies the ops as one undo step; the accompaniment follows the new
  chords at once (it is drawn and played from them). Any edit or Cancel drops the
  preview; with no melody to work from the status bar says so.

### Metronome in the transport

The transport has a **Metronome** toggle and a **Count-in** menu (No count-in, 1 bar,
2 bars) (owner, 2026-10-25). Both are this browser's preferences
(`localStorage['gladoffice-music-metronome']` `on`/`off` and
`['gladoffice-music-count-in']` `0`/`1`/`2`, wrapped in try/catch), never the document's
(Metronome and count-in).

- The player takes the clicks from the core (`metronomeClicks` over `arrange()`, the
  click sound `clickSamples`) and schedules them under the playing audio a quarter
  second ahead, so they follow tempo changes, loops and seeks, and turning the metronome
  on or off while playing takes effect at once. It does not keep a whole-piece click
  buffer (`renderMetronome` stays for exports that ask for the click): for a long piece
  that buffer would double the audio memory.
- **Count-in**: Play (not a seek or an edit) first plays the count-in's clicks, in the
  first bar's meter at the opening tempo, then starts the score; the cursor waits at
  the play position meanwhile. The count-in plays whether the metronome is on or not.
  Seeking cancels any pending count-in and starts directly at the new position;
  Stop cancels both the score and all clicks.
- Tests: `music metronome counts in before the score and clicks each beat while
playing`, `music metronome schedules clicks inside a loop as it wraps`
  (`apps/music/tests/player.test.ts`).

### Piano keyboard

The palette's **Piano keyboard** toggle (`aria-expanded`) shows a keyboard under the
score, C2 to C7, scrolled so middle C is near its start; it scrolls sideways on narrow
screens, where its keys are larger (40 px white keys). The choice is kept per browser
(`localStorage['gladoffice-music-piano']`). A key writes its pitch at the cursor with the
note-entry model: on a rest the palette's input value, on a note its pitch only, then
auto-advance, and play on entry sounds it; with nothing selected it starts at the
track's first event. Shift+click adds the pitch to the selected note's chord. Keys are
buttons named by their pitch as the key spells it ("C#4"), C keys labelled. Chrome
tokens only.

### MIDI keyboard

Where Web MIDI is available, **MIDI keyboard** beside **Piano keyboard** starts off
for every song. Its first press loads the input code and requests ordinary MIDI access.
Refusal turns it off. With no inputs it stays on and reports that in the status bar
until one connects. All inputs and channels work. Nothing is sent to devices.

The first key writes and advances like the on-screen piano. Overlapping keys add
pitches to that note without moving the cursor. Release all keys to start another
note. Step entry ignores velocity. A background tab, a focused dialog or text field,
a read-only song and a melody take block entry.

Tests in `apps/music/tests/midi-in.test.ts` include
`MIDI access is never asked for before the press`, `a key writes at the cursor and advances`,
`keys held together make one chord`, `note-on with velocity 0 ends a note`,
`an input plugged in later is heard`, `refusal says so and turns the toggle off` and
`turning it off or closing the song stops listening`.

### Practice speed

A select after the count-in plays the song at 50 to 100 % of its tempo with the pitch kept:
`atSpeed` (`@gladoffice/music-core/practice`) scales every tempo and the synthesizer renders
the notes again. It belongs to the open tab: it is not saved, not undoable, and an audio export
renders the song at its own tempo. Only the player knows the speed. Its position, length and
loop stay in the seconds of the song as written, so the clock, cursor, piano roll, loop and
Recording work unchanged, and a change of speed while playing goes on from the same beat. The
metronome and count-in follow the speed. The reference recording is silent below 100 %. A
song whose slowest tempo, in the sections it plays, would fall under 10 BPM plays as slow as
that allows, all of it alike. A take is timed by what sounds, also while a new speed renders.

Tests: `packages/music-core/tests/practice.test.ts` and `practice speed` in
`apps/music/tests/player-progressive.test.ts`.

### Recording

While the MIDI keyboard is on, **Record** follows Stop, with the grid the take snaps to
(1/8, 1/16 or 1/32, kept in this browser). It plays the song from the selected bar, or from
the start, with the metronome and at least one bar of count-in; the stored metronome choice
does not change, and Loop goes off. Record again, Pause, Stop or the song's end writes the
take as one undo step into the track and voice edited at its start, beside the notes already
there. Escape drops it, as does opening another song. While it runs the song is locked (key
times need the song as it plays): edits, Undo, Loop, seeking and the practice speed wait, and
closing the tab asks first.

A key's place is what was heard when it was pressed: the event's own time against the audio
output's, never a frame's. `takeNotes` (`@gladoffice/music-core/record-take`) follows tempo
changes, snaps starts and lengths to the grid (at least one step), joins keys pressed within
35 ms into a chord and writes a repeated bar once, from its last pass. A note in the last half
step of the count-in belongs to the first beat. A held note ends where the written bars stop
following one another. Notes that a tuplet refuses are left out and counted in the status bar.
There is no guess of triplets, and the assistant and CLI have `addNotesAt` for the same result.

Tests: `packages/music-core/tests/record-take.test.ts` and `Record` in
`apps/music/tests/midi-in.test.ts`.

### Piano roll

Every song opens on staves. Piano roll loads on first use and shares the notes track,
voice, event or chord pitch selection, bar range, loop and history. The ruler follows
written bars left to right. Playback follows the current pass. The roll has its own
horizontal zoom (40 px per quarter at 100 %) and shows only nearby bars and notes.
Fit width uses the first section, capped at 100 %. Lyrics entry returns to the staves.
Click a note to select its first event, Shift to extend, or drag over a range in one
voice. Double-click or double-tap empty space to enter the palette value, snapped down
to a sixteenth or the shorter input grid and clipped at the section end. Drag to move
by grid steps and semitones, drag the end to resize, or press Escape to cancel.
Delete, Backspace, 0 and pitch arrows edit whole sounding notes, including ties.
Each edit uses one batch of `addNotesAt` or `reshapeNotes`.

Tests in `apps/music/tests/roll.test.ts` and `roll-view.test.ts` include
`entry snaps down within a bar and stops at the section end`,
`the toolbar's first open does not load the roll`,
`the toggle shows the roll and back with the same selection`,
`a double click writes a note and undo takes it out`,
`dragging a tied note moves it whole`, `dragging the end changes the length`,
`Delete removes a tied note whole` and
`the roll keeps the notes in the page few on a long song`.

### Curves

A button under the roll's keys shows a lane there (off at first) with a
track's level or pan over time (score-model.md, Curves). Its own selects choose any track,
accompaniment tracks too, and which of the two; it starts on the edited track. A press adds a
point on the roll's grid, a drag moves it, between its neighbours and with its value shown, a
double-click or Delete removes it. By keyboard, Enter adds a point at the selected bar and the
arrows move the focused one. Each change is one `setTrackCurve` batch for the bars it touches.
The lane shows every written bar once, so where the form repeats or jumps the line drawn between
two bars is not always the one played. The lane is `CurveLane.svelte` of `packages/ui`, which
Audio draws too. Tests: `packages/ui/tests/curve-lane.test.ts`, `the lane under the roll shapes
any track` in `roll-view.test.ts` and `e2e/web/track-curves.spec.ts`.

### Transpose

The toolbar's **Transpose** button opens a small dialog: **Whole song** or
**Selection** (the default when notes or bars are selected) and an interval, "Up: minor
second" to "Up: octave" and "Down: minor second" to "Down: octave". **Apply** is one
step: the whole song runs `transposePiece` (notes, chord symbols and keys); selected
notes run `transpose {semitones}` over their range; selected bars run `transpose` over
those bars of every notes track (chords and keys stay).

**Note values** (owner decision, 2026-12-03): a small second section of the same dialog,
"Note values: **Double** / **Halve**", with the same Whole song / Selection choice. A
button applies at once, as one undo step: the whole song runs `stretchRhythm {factor}`
(factor 2 or 0.5), the selection runs it over the selected bars (bars clicked, or the
bars of the selected notes), every notes track together, one op per span, the last span
first so the bar numbers of the others hold. The time signature and the tempo stay; the
music is re-barred (`stretchRhythm` in format-ops.md, Song ops). The bar selection then
follows the stretched bars (from the same bar, as many as the stretch made or merged in
the spans' sections), with the bar commands working on it; a note selection is cleared,
as its notes have moved; and undoing the stretch clears the selection it made, so a
following Delete never reaches bars the selection no longer means; with Selection
checked and nothing selected any more (an Undo while the dialog is open), Apply, Double
and Halve are disabled, never applied to the whole song instead. A refusal keeps the
dialog open and says why in it (`role="alert"`): "Some notes are already as short as
they can be written (64ths), so the note values cannot be halved." (`noteValuesTooShort`),
"A tuplet would cross a bar line. Change the tuplet first." (`noteValuesTuplet`), or
"The note values cannot be changed here." (`noteValuesRefused`). The dialog loads on its
first use, with its words (the late dictionary), so the editor's first open does not
carry it; it is on Music's `onUseAfterOpen` list (apps/web/src/shell-registry.ts), so the
offline download has it for a first use without a network. **Late ops** (2026-12-30): `stretchRhythm`, `addNotesAt`,
`reshapeNotes`, `respellNotes` and `setTrackCurve` are not in the first open either:
music-core loads them on use (`loadLateOps`, in the dialog's chunk, which the piano roll and
the MIDI keyboard share). Whoever sends one (those parts, the bar menu, Record melody, the AI
panel, the command line) loads them before; one sent earlier is refused with "send it again". The Marks and Master
tabs and the problems list (`music-late`) load right after the first open. music-core declares
its only module with a side effect (`sideEffects`), so its readers of other formats stay out of
the first open. Tests
(`apps/music/tests/ui2.test.ts`): `music transpose dialog doubles or halves note values
for the whole song or the selection`, `music transpose dialog says why note values
cannot be halved`; (`apps/music/tests/note-values.test.ts`): `music note values stretch
the later spans of a section first, each span once`, `music note values keep the
selection on the stretched bars`; (`apps/music/tests/editor.test.ts`): `doubling the note
values of selected notes leaves nothing selected`.

### Song settings: key, time, pickup and tempo

- **Tempo lives in the transport** (owner, 2026-10-25): the BPM field there is the
  song's tempo (`setGlobal {bpm}`); the Song tab has no tempo field. A value outside
  20–300 (`BPM_RANGE`), or none, is refused: the field shows the song's tempo again and
  the status line says "Tempo must be between 20 and 300." (`tempoRange`). Test
  (`apps/music/tests/editor.test.ts`): `the tempo field refuses a value out of range,
names the limits and shows the tempo in use`. **The written tempos follow**
  (owner decision, 2026-12-03; until then the field changed the song's tempo only): a
  new tempo scales every tempo written in the score (bar tempos, ramps, mid-bar tempos)
  by the same ratio, new over old, as `setGlobal {bpm}` does (format-ops.md, Song ops),
  in the same undo step, so a piece with a ritardando or a faster middle section keeps
  its shape. Test (`apps/music/tests/editor.test.ts`): `the tempo field scales the
written tempos with the song's tempo as one undo step`. The score shows no
  opening tempo mark unless **Show tempo on the score** (Song tab, off by default) is
  on; ramps always show, and tempo changes written in bars (`tempo`, mid-bar tempos)
  show where a player needs them (Bar context above). The
  choice is remembered per document in this browser
  (`localStorage['gladoffice-music-tempo-mark:<file id>']`) and the PDF and image
  exports follow it (`ScoreExportOptions.tempo`, default off; the CLI's `music render`
  too).
- **The title in place** (owner decision #26, M-N8, 2026-11-14): a double click on the
  score's title opens a text field in its place, as large and bold as the title; Enter
  or leaving it sets the title (`setMeta {title}`, one undo step), Escape keeps the old
  one, and a blank or untouched field keeps the original title, including its spaces.
  The Song tab's Title field stays.
  Test (`apps/music/tests/editor.test.ts`): `a double click on the title renames the
song in place`.
- **Key and time signature** of the song stay in the Song tab (`setGlobal`). A time
  signature change (here or at a bar) that leaves fewer notes, because they no longer
  fit the shorter bars (Bar integrity), says so in the status line: "Notes that no
  longer fit the new time signature were removed: 6. Undo brings them back."
  (`timeSigRemoved`). Test (`apps/music/tests/ui2.test.ts`): `a time signature change
that removes notes says how many`.
- **Pickup (anacrusis)**: None, or 1 to n−1 beats of the time signature ("1/4", "2/4",
  …) for the first bar of the first played section (`setBar {partial}`).
- **Changes at bar N**: with a bar selected, its key change, time signature change
  (each "No change" or a value) and tempo change (empty is none), through `setBar`;
  and its repeat signs (owner decision #5, M-N2, 2026-11-14): **Start repeat** (a check
  box, `repeatStart`), **End repeat** ("None", or the times the passage plays, 2 to 4:
  `repeatEnd`) and **Ending** (the volta: the passes that play the bar, typed as "1" or
  "1, 2"; empty is none: `ending`). A volta that is not a list of pass numbers 1 to 16
  is refused with "Write the passes as numbers, such as 1 or 1, 2." (`endingInvalid`)
  and the field shows the bar's ending again. Every change is one undo step, and the
  score, playback and the exports follow (they already draw, play, import and export
  repeats). Test (`apps/music/tests/ui2.test.ts`): `music song tab writes repeat signs
and voltas at the selected bar`.

Tests (`apps/music/tests/ui2.test.ts`): `music tracks: add, duplicate, reorder and
delete as undoable steps`, `music suggest chords previews in colour and accepts as one
undo step`, `music suggest chords covers the selected bars only and shows for a melody
without auto tracks`, `music transpose: the whole song by an interval, or the selection`,
`music piano keyboard writes notes at the cursor and adds chord notes with Shift`,
`music song tab sets the pickup, changes at a bar and the tempo mark toggle`, `music
score hides the tempo mark unless Show tempo is on`, `music Open example opens
Canon in D from the library`.

### Editing marks

The schema 3 marks (Schema 3: performance marks) can be edited by hand, not only by the
AI tool (owner, 2026-10-24). The panel has a fourth tab, **Marks**, next to Tracks,
Master and Song; the toolbar's **Marks** button opens it. Its icon is an accent `>`
over a staccato dot (owner, 2026-10-25), not an arc, so it is not mistaken for the
Tie button's arc. It works on the melody
score's note selection, so it moves to the bottom with the panel on narrow screens and
takes the chrome tokens in both themes.

Every control builds `setExpression` ops (`apps/music/src/marks.ts`), the same op the
AI tool uses, and applies them as one undoable step. A refused or empty change explains
itself in the status bar. The controls show the marks of the first selected event, so
selecting a marked note and choosing another value (or None) changes or removes it;
there is no separate hit-testing of marks.

- **On the selected notes** (one voice, the first to the last selected event):
  - **Slur**: Add slur starts a slur on the first note and ends it on the last, with the
    lowest number 1–16 the track does not use (else one not open over the selection);
    it needs two events. Remove slur removes every slur that starts or ends on a
    selected event, both of its ends, and open starts there.
  - **Dynamic**: None, pppp–ffff on the first event; an accent (sf, sfz, sffz, fz, rf,
    rfz, fp, sfp, sfpp, fzp) on every selected note.
  - **Hairpin**: None, crescendo or diminuendo wedge, or the words cresc. / dim. with a
    dashed line, from the first event to the last (`hairpin: 'end'` there unless the
    last carries a dynamic). None clears hairpins in the selection.
  - **Ornament**: None, trill, trill with wavy line, turn, delayed turn, inverted turn,
    delayed inverted turn, mordent, inverted mordent on every selected note; the
    auxiliaries come from the key, as `setExpression` does.
  - **Tremolo**: None, 1–3 slashes, or unmeasured (three slashes, `unmeasured`) on every
    selected note.
  - **pizz. / arco**: None, pizz. or arco from the first event on.
  - **Octave line**: None, 8va or 8vb from the first event, with `end` on the voice's
    next event (none at the end of the score); marks inside the new bracket are
    removed. None removes the marks in the selection and the `end` after it.
- **At the position** (the first selected event, or the first event of a selected bar):
  - **Expression text**: free text (at most 120 characters) or a preset (dolce,
    espressivo, cantabile, marcato, solo, morendo, written in Italian in every
    language) added to the event's `words` once; × on a word removes it.
  - **Rehearsal mark**: the typed text, or the next letter after the track's last
    rehearsal letter (A, B, …, Z, AA); Remove clears it.
- **Keys** (MuseScore's defaults, no clash with the keys above): **S**
  adds a slur over the selection, or removes it when exactly that slur is there; **<**
  and **>** add a crescendo or diminuendo hairpin over it.

Tests (`apps/music/tests/marks.test.ts`): `music marks: a slur runs from the first
selected note to the last with a free number`, `music marks: remove slur takes both ends
of every slur touching the selection`, `music marks: S toggles the slur over exactly the
selection`, `music marks: tremolo and ornaments go on every selected note, rests
skipped`, `music marks: a level dynamic marks the first note, an accent every selected
note`, `music marks: pizz. and arco mark the first selected note`, `music marks: 8va
spans the selection and ends on the next event`, `music marks: a hairpin or text
crescendo spans the selection`, `music marks: expression words and rehearsal marks at
the first selected note`; `music marks tab edits the selection through undoable ops`
(`apps/music/tests/editing.test.ts`); browser: `music marks: slur, trill and pizz. are
saved and undone` (`e2e/web/music-marks.spec.ts`).

### Lyrics entry

Owner decision, 2026-11-13 (Alpha; report M-B2, M-N1): the user writes lyrics by hand,
note by note, as in MuseScore. Lyrics already live in the model (Lyrics and blended
chords): every syllable is one `setLyric` op through `controller.apply`, so it is one
undo step in the history the agent shares, it is saved, exported and drawn by the score
exactly as the lyrics the AI writes or MusicXML brings. The pure logic (where the field
goes next, which `syllabic` a syllable gets, the op) is in `apps/music/src/lyrics.ts`;
the field (`LyricsField.svelte`) is part of the score view, placed at the lyric line
the drawn staff reports (`DrawnStaff.lyrics`).

- **Starting**: with a note selected, **L** (no modifier) or **Lyrics** in the Marks tab
  (a button, under the marks "At the position") opens the lyrics field at that note, in
  verse 1 (or the verse last edited in this session). With a rest, a grace note or the
  continuation of a tie selected, or nothing selected, it opens at the next note that can
  take a syllable (a sung note: not a rest, not a grace note, not tied from the note
  before) in the edited voice, from the selection (a selected bar: its first event) or
  from the start of the track, and at the track's last sung note when none follows. A
  track without such a note says so in the status bar ("No notes to put words under.",
  `lyricsNoNotes`).
- **The field** is a single-line text input on the score, centred under the note at its
  verse's lyric line (the line `drawLyrics` uses, so the typed word sits where it will be
  drawn), in the score's serif at the lyric size, scaled with the zoom. It shows the
  note's current syllable of that verse, selected, so typing replaces it. The note it is
  on is shown selected, and the score scrolls to keep it in view. Its accessible name says
  where it is: "Lyrics, verse 1, bar 3, note 2" (`lyricField`), so a screen reader
  announces each move; the status line shows the same place. Selecting a note with the
  mouse or a tap while the field is open moves the field there. When the systems break
  again while it is open (a resize, a zoom, Ctrl/⌘+0), the field follows its
  note to its new system and keeps what was typed and the caret.
- **Keys in the field**:

  | Key             | Action                                                                                                   |
  | --------------- | -------------------------------------------------------------------------------------------------------- |
  | Space           | write the syllable as the end of its word and go to the next sung note                                   |
  | - (hyphen)      | write the syllable as a part of a word (a dashed link to the next syllable) and go to the next sung note |
  | _ (underscore)  | write the syllable holding over the next note (`extend`, a melisma line) and go to the note after that   |
  | Tab / Shift+Tab | write the syllable and go to the first sung note of the next / previous bar                              |
  | Shift+Space     | write the syllable and go back to the previous sung note                                                 |
  | ↓ / ↑           | write the syllable and go to the next / previous verse of the same note (verses 1–8)                     |
  | Enter, Escape   | write the syllable and leave; the note stays selected and the score has focus again                      |

  "Write the syllable" means one `setLyric {section, bar, note, track, voice, verse,
text, syllabic, extend}` when the syllable changed (its text, `syllabic` or `extend`),
  and nothing when it did not. Enter and Tab keep an untouched syllable's
  word boundaries even when the previous syllable is missing. An empty
  field removes the note's syllable of that verse (`text: null`). `syllabic` follows from
  how the user ends the syllable and from the syllable before it in the verse: a hyphen
  makes it `begin`, or `middle` when the previous sung note's syllable of the verse is
  `begin` or `middle`; Space, Tab, Enter or Escape make it `end` after a `begin` or
  `middle`, otherwise a whole word (no `syllabic`). A syllable written over one with a
  hyphen keeps its hyphen (and a held one its `extend`) when it is left with ↓ / ↑, Tab,
  Shift+Tab, Shift+Space, Enter or Escape. Space,
  hyphen or underscore at the very start of an empty field only moves on (a hyphen or
  underscore marks the previous syllable: a hyphen makes it `begin`/`middle`, so a word's
  last syllable (`end`) becomes `middle` again, an underscore sets its `extend`; "previous" is the nearest earlier sung note with a
  syllable in the verse). Moving on past the last sung note of the track, or Shift+Tab
  in its first bar, stays on that note, the caret after its text, so a word typed on joins the
  written syllable instead of replacing it (`apps/music/tests/editor.test.ts`: `a word past the
last note joins the last syllable instead of replacing it`). Text longer than 40 characters (the
  model's limit, a line of Chinese for instance) is written as a pasted line,
  spread over the notes from this one (format-ops.md, `setLyrics`); what finds no note is left
  out, so the track's last note keeps the first 40, and the status line says so (`lyricsCut`:
  `pasted words that find no note are named in the status line`).
  The keys that pick an input method candidate (Chinese, Japanese, Korean) only pick it:
  while composing, and Safari's commit key after it (`isComposing` false, `keyCode` 229),
  Enter and Space neither end the syllable nor move the field.
  Enter, Escape and a press outside the score close the field even when the syllable
  cannot be written (its note has become a rest meanwhile, as an agent's edit through the
  live surface can do); other keys that are refused keep the field where it is.

- **Right-to-left syllables** (2026-12-03): the field has `dir="auto"`, so Hebrew, Arabic
  and Persian are typed and shown right to left. The keys work as in the table: a hyphen
  splits an Arabic-script word between notes, and the score adds the joining tatweels when
  it draws the word (Score model, Right-to-left lyrics); the field writes the text as
  typed, with no tatweels added.
- **Touch and the on-screen keyboard**: the field is a real `<input>` (`inputmode="text"`,
  `enterkeyhint="next"`, autocapitalise and autocorrect off), so a phone's keyboard opens
  for it and its Enter key leaves. On-screen keyboards often send no key codes for Space
  and hyphen (`key` "Unidentified"), so the field also acts on its `input` events: a
  space, hyphen or underscore typed or pasted into it ends the syllable as the key would,
  and a pasted phrase ("Twin-kle twin-kle") is written over the following notes as
  `setLyrics` does, in one undo step (its first syllable ends or continues an open word
  before it; syllables past the track's last sung note are left out). Tapping a note
  while the field is open moves the field there (writing what was typed); tapping a rest
  or an empty part of the score, or pressing anywhere outside the score, writes the
  syllable and leaves.
- **Undo**: each written syllable is one undo step. Ctrl/⌘+Z inside the field undoes the
  field's own typing, as in every text field; once the field is closed it undoes the
  syllables, last first.
- **Verses**: up to 8, as in the model; ↓ from a verse with no syllables after it on the
  score opens the next verse anyway, and an empty new verse is not stored until a
  syllable is written.
- **Lyric versions** (owner decision, 2026-12-03; format-ops.md, Lyric versions): the
  Marks tab has a **Lyrics version** list under the Lyrics button (a native select, like the
  tab's other lists), showing the version the score shows ("English", or "English · Party
  words" when it has a name; the language's name in the interface language, from
  `Intl.DisplayNames`). It lists the song's versions, then **New version…**, **Rename…** and
  **Delete version**. Choosing a version shows it: one `selectLyricVersion` op, so the
  version shown is always the song's default, the one saved as the default and the one
  exports write (one undo step, like every edit). **New version…** opens a small form under
  the list with **Language** (the 21 interface languages, by name) and an optional
  **Name**; Apply adds a version that copies the shown one (`addLyricVersion {lang, name,
copyFrom}`) and shows it, in one undo step. **Rename…** opens the same form for the shown
  version (`renameLyricVersion` on that version; choosing another version closes the form).
  Applying an untouched rename keeps the version and adds no undo step.
  A version whose id is an action's word (`delete`) is a version like any other.
  **Delete version** removes the shown version and its words (`deleteLyricVersion`, one undo
  step) and shows the default that follows. A song without versions shows the menu with
  only **New version…**; the lyrics field writes into the shown version, and the first
  syllable typed into a song without versions first adds one in the interface language
  (`zh-Hant` for Traditional Chinese), in the same undo step. Strings: `lyricsVersions`,
  `lyricsNewVersion`, `lyricsRenameVersion`, `lyricsDeleteVersion`,
  `lyricsVersionLanguage`, `lyricsVersionName` (English until translated). Tests
  (`apps/music/tests/lyric-versions.test.ts`): `the Lyrics menu lists the versions and
choosing one shows it in one undo step`, `New version copies the shown words in the chosen
language`, `Rename and Delete act on the shown version`, `the first syllable of a song
without words adds a version in the interface language`, `the score draws the default
version alone`, `lyric languages and labels follow the interface language`, `a version whose
id is an action word is chosen, and Rename stays on its version`.
- **Not in scope**: lyrics on rests or grace notes (the model refuses them), lyrics of
  the auto tracks, and editing several syllables at once (a selection of many notes
  starts at its first).

Tests (`apps/music/tests/lyrics.test.ts`): `music lyrics entry: space ends a word and
moves to the next sung note, skipping rests, grace notes and tied notes`, `music lyrics
entry: hyphens make begin, middle and end syllables`, `music lyrics a hyphen on an empty
field after a word's last syllable makes it middle`, `music lyrics entry: underscore
holds the syllable over the next note`, `music lyrics entry: tab goes to the next bar's
first sung note, shift+tab to the previous bar's`, `music lyrics entry: an empty field
removes the syllable and an unchanged one writes nothing`, `music lyrics entry: a pasted
phrase fills the following notes in one step`, `music lyrics entry: verses move with the
arrow keys`, `music lyrics entry: the keys that pick an input method candidate neither end
nor move`; (`apps/music/tests/editor.test.ts`) `L opens the lyrics field at the
selected note and every syllable is one undo step`, `the lyrics field is named by its
verse, bar and note and Escape returns focus to the score`, `the lyrics field acts on
input events without key codes (on-screen keyboards)`, `Enter, Escape and a press
outside close the field when its note has become a rest`, `typed letters survive a
re-break of systems while the lyrics field is open`; browser
(`e2e/web/music-lyrics.spec.ts`, Chromium): `music lyrics: type words under a melody
with space, hyphen and tab, see them drawn, undo and redo`, `music lyrics: the Marks tab
button opens the field on a phone-sized window`.

### Zoom and system spacing

Owner decision, 2026-11-13 (Alpha; report M-B3, M-D3, M-N3).

- **Spacing from the content**: the editor no longer puts every staff 152 px from the
  next with 144 px above the first and 152 px below the last. The layout gives each
  staff of a system the room its own content needs, from the data, before drawing (the
  pure `staffSpacing` in `apps/music/src/layout.ts`, so it costs no second drawing):
  - above a staff: its highest note, stem and the marks above it (articulations,
    ornaments, words, tempo, 8va, voltas and rehearsal marks), plus the chord symbols and
    a section's name over the first staff and the staff's name in a multi-staff system (the
    first staff's name on a line of its own over the chord symbols: `music the first staff's
name stands clear of the chord symbols in every system`);
  - below it: its lowest note and stem, its dynamics and hairpins, its pedal marks, and
    one line per lyric verse (the lyric lines of Lyrics on the score);
  - at least the room to write two ledger lines above and below the staff (where the
    ghost note can go), and 14 px clear between one staff's lowest mark and the next
    one's highest, as print spacing keeps.
    A staff of notes inside the staff with no marks then takes about a third less height
    than before, and a staff with high notes, several verses or many marks takes more, so
    staves never overlap. The system's height follows (`SystemSpec.staffTops` and
    `height`, which print spacing already uses). Print spacing (Score PDF and image) keeps
    its measured second drawing; the editor's estimate is its first drawing.
- **Long scores**: systems are drawn one per frame, and a score of more than 60 draws only
  those within 1,500 px of the view, as they come near, and takes the drawing away as they
  leave. The others have their height, bars and staff lines from the layout, without notes or
  staff names, so the page's length, the bar numbers, the chord symbols, the selection of bars
  and the view that follows the music work in the whole score; a selected note's system is
  scrolled to, drawn, and then shows it. Clicks wait for the drawing. Print and the exports draw
  for themselves. With every system drawn once, the 242 of Beethoven's Ninth (fourth movement)
  made a million elements, 24 s of long tasks and 2.5 GB in the first minute; now 1.2 s and up
  to 1.5 GB (development server, 2027-01-01). Tests (`apps/music/tests/near-systems.test.ts`): `a
long score draws the systems near the view only, and places the bars of all`, `an edit of a long
score draws what is near, one system a frame`, `a shorter score keeps every system drawn`;
  (`near-systems-view.test.ts`) `bar numbers, the selection and the cursor reach the systems of a
long score not drawn yet`. A
  system of many staves (the Ninth's 36 took one task of 0.3 s) is drawn off the page, some 24 ms
  a frame, staff by staff (`systemSteps`), and put on it whole, with its places; until then the old
  drawing stays. Systems of ordinary scores are whole in one frame, as before. A drawing whose
  system leaves the view is given up; one whose bars an edit changes is finished first, so quick
  typing still shows: `a system of many staves is drawn over several frames and shown when it is
whole`, `a system the view only passes is not drawn to its end`, `edits faster than a system is
drawn still show, one after the other`; (`notation.test.ts`) `the drawing of a system can rest before
and after the notes of every staff of a bar` (2027-01-01). The layout of the whole score, which each edit makes anew, is not
  kept (`near-systems-memory.test.ts`: `an edit of a long score does not keep the layout it was
drawn from`). What is kept is each bar's staff events with their times, its width (but for
  words, whose look depends on their neighbours') and the spacing of the system it starts, each
  held by the bar itself, so an edit reads and measures again only the bars it changed and the
  systems that differ. A song with accompaniment or a tablature is read anew, as those follow
  from the whole song (2027-01-01). The result is the one a score never laid out before gives:
  `apps/music/tests/layout-edits.test.ts`, a hundred seeded edits, undo included, on each of five
  scores, and `a bar is as wide as its words are drawn, when only the next bar changes how they
join`. The check of a score and the times of its bars (`arrangeTime`: all the cursor and a loop
  need of the arranger) are worked out once for the whole editor, and the check, too, reads again
  only the bars an edit changed or moved (format-ops.md, Check; `an edit checks the notes of the bars
it changed, and of no other`); the seeded edits compare it with a
  check of the whole score. A score is laid out once as it
  opens, at its fit zoom.
- **Zoom**: the score zooms from 50 % to 200 %. Zooming scales the drawn music (CSS
  `zoom` on the page, so the notation, its overlays and the lyrics field scale together
  and pointer positions are divided by the zoom) and lays the systems out again for the
  page's width divided by the zoom, so at any zoom the systems fill the width and never
  run past it: zooming in puts fewer bars on a line, zooming out more. The zoom is view
  state: not saved in the file and not an undo step.
- **Controls**: the status bar ends with the key and time labels and the shared zoom group
  (`@gladoffice/ui/svelte/ZoomGroup.svelte`, as in Docs, Sheets, PDF and the artboard
  editors): Zoom out, the slider (50 % at the left end, 100 % at the centre tick, 200 %
  at the right), Zoom in, the editable percentage (clamped to 50–200 %) and **Fit width
  (up to 100 %)**, a toggle (owner decision, 2026-11-20, in place of the earlier Fit width
  & height button and the plain fit a score opened with). Zoom out and Zoom in step ten
  points. Below 640 px the slider is hidden, as in the other editors. The key and time
  labels sit on the bar's middle, level with the zoom group (owner request, 2026-11-20).
  On a phone the zoom group can wrap onto its own line.
- **Fit width (up to 100 %)** is the group's fit button as a real toggle (`aria-pressed`,
  pressed in the selection colour, tooltip "Fit width (up to 100 %) (Ctrl+0)"). While it is
  selected the zoom is the smaller of 100 % and the zoom at which a full page (1,100 px at
  100 %, the paper's widest) fits the score area's width, in whole percents and never below
  50 % (`fitWidthZoom`, `apps/music/src/zoom.ts`): a wide window shows the score at 100 %,
  a narrower one shows the same full-page systems smaller. It is recomputed on open (with
  or without a score) and whenever the score area resizes. Every score and every new song
  opens with it selected; it is not remembered between sessions. Any manual zoom (Zoom in
  or out, the slider, a typed percentage, Ctrl/⌘+wheel, a pinch, Ctrl/⌘+= or −, Ctrl/⌘+Alt+1)
  deselects it and the zoom then stays through resizes; clicking it selects it again (or,
  pressed, deselects it), and so does Ctrl/⌘+0. Its label is in the editor's late
  dictionary (`apps/music/src/late/`), loaded with the zoom group, never in the first open.
- **It never swings** (bug fixed 2026-11-20, the batch36 dry run: Canon in D's fit jumped
  between 93 % and 95 % for ever on a resize, as each fit of the tallest system moved the
  scrollbar and so the width the next fit measured): the fit reads the width alone, the
  score keeps its scrollbar gutter (`scrollbar-gutter: stable`), so a scrollbar never
  changes that width, and a resize whose fit is two points or less from the zoom leaves the
  zoom as it is (choosing the fit applies it exactly).
- **Nothing moves while it opens** (2026-11-27, mobile CLS 0.162 in the batch37
  Lighthouse check, docs/perf.md): the page (title, systems, "Loading the score…") is
  drawn only once the score area has a size, so it first shows at the fit zoom, never at
  100 % for a frame before the fit shrinks it (and it stays when the area later has no
  size, a hidden tab); and until the zoom group has loaded, the
  status bar keeps its room (`.music-zoom-room`, the group's width with or without the
  slider), so the bar's text never wraps onto more lines and pushes the panel up when the
  group arrives. Acceptance: `the score is drawn once its area has a size, and the zoom
group has its room from the start` (`apps/music/tests/editor.test.ts`), `a new song on a
phone opens without layout shifts` (`e2e/web/startup-performance.spec.ts`).
- **Keys** (wherever focus is in the editor or on nothing, except in a field, which keeps
  them, and a modal dialog): Ctrl/⌘+= (or +) zooms in, Ctrl/⌘+− zooms out,
  Ctrl/⌘+0 selects Fit width (up to 100 %) (above; Ctrl/⌘+Alt+0, the others' Fit width,
  too), and Ctrl/⌘+Alt+1 zooms to 100 % (by key code `Digit1`), as in the artboard and PDF
  editors.
  They match the key codes too (`Equal`, `Minus`, `NumpadAdd`, `NumpadSubtract`,
  `Digit0`, `Numpad0`), so they work on any layout, and they keep the browser from
  zooming the whole page. They are the shared `editorZoomKey` (`@gladoffice/ui/zoom-keys`,
  docs/spec/editors.md, Zoom keys), loaded with the zoom group and read on the window's way
  down (capture), so a control that keeps its keys on their way up never swallows them.
  Plain +, = and − stay the sharpen and flatten keys.
- **Wheel and pinch**: Ctrl/⌘+wheel anywhere in the editor zooms the score in steps (a
  mouse notch is one step) and a trackpad pinch (Chromium's ctrl+wheel with small
  fractional deltas) zooms smoothly, with the shared `createZoomWheelClassifier`; over the
  score the point under the pointer stays. The browser never zooms the page from inside
  the editor (bug fixed 2026-11-20: only the score listened, so Ctrl+wheel over the
  banner above a new song's score, the toolbar or the status bar zoomed the whole page).
  On touch, two fingers pinching on
  the score zoom it (the browser's own page zoom is not used: `touch-action: pan-x pan-y`
  on the score), around the point between the fingers. A one-finger drag still scrolls,
  writes or drags notes as before. A pinch never edits: the first finger's press is
  dropped when the second lands, and no finger of the pinch writes a note at a rest, drags
  a notehead or adds a chord note by a long press (a press follows only its own pointer).
- **Keeping the place**: a zoom keeps the selected note in view, or else the point under
  the pointer or between the fingers, or else the top of the view.

Tests (`apps/music/tests/layout.test.ts`): `music spacing: a staff is as far from the
next as its notes, lyrics and marks need`, `music spacing: high notes, verses and dynamics
push the next staff down so nothing overlaps`, `music spacing: a twelve-staff system of
plain notes is at least a third shorter than with fixed spacing`; (`apps/music/tests/zoom.test.ts`)
`music zoom steps ten points within 50–200 %`, `music zoom lays systems out for the width
divided by the zoom`, `music Fit width fits a full page to the width, at most 100 % and at
least 50 %`, `music plain +, = and − stay the sharpen and flatten keys, never zoom
keys`; (`apps/music/tests/editor.test.ts`) `music status bar zoom group reads zoom out,
slider, zoom in, percentage and Fit width (up to 100 %), selected`, `music Fit width
settles after a resize: a scrollbar that comes and goes never swings the zoom`, `music Ctrl+wheel anywhere in the
editor zooms the score and never the page`, `music pinch: a second finger writes, adds or
drags no note`; (`apps/music/tests/editor-keys.test.ts`) `music zoom keys work wherever focus
is in the editor, even where a control keeps its keys`; the keys themselves: `@gladoffice/ui`'s `tests/zoom-keys.test.ts`;
browser (`e2e/web/music-zoom.spec.ts`, Chromium): `music zoom: the status bar and
Ctrl+wheel zoom the score, clicks still write at the right pitch` (Ctrl+wheel over the
banner and the status bar too), `music zoom: Fit width (up to 100 %) is selected on open,
stays at most 100 % and still through resizes, a manual zoom deselects it and Ctrl+0
selects it again`, `music zoom: two-finger
pinch zooms the score on touch`.

### Phone listen layout

(Owner, 2026-11-14, #33, M-N10: on a phone the editor's chrome left one and a half staves,
and a stray tap on a rest wrote a note into a piece the user only wanted to hear.)

- **When**: a window at most 639 px wide when the editor opens (the phone width of the
  other editors' layouts) opens a score that has notes in the listen layout. A new song (no
  notes yet) and wider windows open in the editing layout as before; resizing the window
  later does not switch layouts.
- **What shows**: the toolbar's File menu and Library button, the transport (Play/Pause,
  Stop, Loop, the scrubber, the clock and the metronome) and an **Edit** button
  (`editScore`), and the score at Fit width (up to 100 %), as every score opens (Zoom), with
  the status bar. Hidden: the score-view toggle, the tempo field, the marks, bar and chord
  commands, the note palette, the panel and the piano keyboard (the root element has the
  class `listening`; CSS hides them, so nothing is mounted twice).
- **No accidental edits**: taps and clicks on the staff, the chord area and the bar numbers
  write nothing, move nothing and open neither the chord editor nor the bar menu; of the
  editor's keys only Space (play and pause) works; pasting does nothing.
- **Edit** switches to the editing layout for the rest of the session: one control, no way
  back short of reopening (owner: "one control to switch to editing").
- Tests (`apps/music/tests/ui2.test.ts`): `a phone-sized window opens a score in the listen
layout, which cannot edit it until Edit`, `a new song on a phone opens for editing`.
  E2E (`e2e/web/music-phone-listen.spec.ts`): `music phone opens a score to listen, Edit
switches to editing`.

### Agent surface

Music has no AI button of its own (owner design, 2026-12-05: an editor's AI lives in the
agent dock; shell.md, Agent dock). The shell's AI button opens the dock for the Music tab;
its Send reads the score's selection as it is at that moment: the surface's `inspect`
without a `selectionId` captures the selected notes and the run is scoped to them, with the
selection chip's label (track, section, bars) in the context. Music adds no chips of its
own. All edits use the existing `music_apply` tool below.

The surface (its tools, the op catalogue's guide and the score text) is not in Music's first
open (quality.md, First-open time): it loads with the first agent call
(`apps/music/src/agent/lazy.ts`, `lazyAgentSurface`), and is on Music's `onUseAfterOpen`
list for an offline first use; a failed load is tried again on the next call.

Acceptance (`apps/music/tests/mount.test.ts`): `music has no AI button of its own`, `the
dock's Send in Music reads the selected notes when it is sent`;
(`apps/music/tests/agent-lazy.test.ts`) `loads the surface with the first agent call, tries
again after a failed load and disposes it with the editor`;
(`apps/music/tests/hum-first-open.test.ts`) `Music's editor reaches
no agent surface and no ABC or MIDI converter statically`. The batch undo test is `music surface applies
ops as one undoable step` (`apps/music/tests/surface.test.ts`). Mocked-provider browser
acceptance: `the dock in Music answers with music tools` (`e2e/web/music.spec.ts`).

Created with `createAgentSurface` only when `context.agentSessionId` is present, domain
`music`:

- `music_read {section?}`: the score as compact text (meta, global, form, the lyric versions
  with their ids, languages, names and the default (`Lyric versions (default en): en (en), de
(de, "Fest")`, or `none`), whether the instrument sounds are kept in the file, tracks with
  their settings, each section's bar changes, chords and notes) plus the check issues. The
  song's metadata is the line `Metadata: {…}` under the title, the fields `setMeta` takes
  (format-ops.md, Song metadata; none, no line); `music_apply {setMeta}` sets them through
  the editor's undoable path like every op (AI parity, owner decision 2026-12-03; acceptance
  `music surface sets the song metadata as one undoable step and reads it back`,
  `apps/music/tests/surface.test.ts`). The CLI and MCP `music_read` print the same text.
  One notation (owner, 2026-11-25): the strings are the file's own (`docs/format/gladmusic.md`).
  A bar's line is `  bar 3 | C G@3 tempo=90`, the bar string as the file writes it
  (nothing after the number when the bar has none); under it each notes track's events in
  the bar as the file writes them (`    melody: E5/8;3:2/8 D5/8 C5/8 B4/4 A4/4 r/4 v2: G4/2. r/4`,
  the event grammar: `@0.8` velocities, `;mf`, `;staccato`, `;(1`, `;lyric[en]=Twin-`, …), and
  pattern overrides as pattern strings (`    pad in this bar: pad low=48`; a section's
  and a track's pattern too). Pitch spelling follows the bar's key. `setBarNotes` takes
  the event text back (format-ops.md, Op catalog).
  The prompt describes 32/64, double dots, voices and the new op groups; the catalog
  remains the single source for op fields.
- `importScore` in the song group replaces the open score with one MusicXML, MXL,
  MIDI or ABC file of up to 16 MiB through File › Import's converter. Send it alone with
  `file: "attachment:0"` (or its run attachment ID). The dock confirms replacement.
  Undo restores the previous score. An invalid file or an edit during import leaves
  the current score intact. MusicXML staff counts must be positive integers. Conversion
  checks the score limits of 64 tracks and 4,096 measures before expanding them.
  The CLI takes a local score path in the same field. Mixed import batches are refused
  even in best-effort mode. For an import, MCP requires a new output file. The CLI
  accepts a new output file or an explicit `--force` to replace the saved score.
  Acceptance: `imports an attached score and restores the previous score with Undo`
  (apps/music/tests/surface.test.ts).

- `music_apply {ops}`: one batch of `applyMusicOps`, one undo step. Every op of the
  catalog: notes, expression marks, lyrics, clipboard (`paste`, `deleteNotes`,
  `clearBars`), harmony, structure, tracks (add, delete, copy, move, freeze), sound
  (instruments, mix, patterns, master) and song. Its step summary in the dock says what
  changed, in the interface language, from the score before and after: "Added 2 bar(s)",
  "Deleted 1 bar(s)", "Wrote 4 bar(s) in Melody" (or "in 2 tracks"), "Changed the chords
  in 1 bar(s)", else "Changed the score"; never op names (`music step summaries say what
changed in plain words, in the interface language`).
  While bars are left to write, its result also lists `emptyBars`: for the notes tracks
  whose notes the batch changed, the most bars after a track's last note, to the end of the
  score (the score's sections in order). The run budget treats such an edit as still
  composing, as a deck with empty pages (ai.md, Run budget; owner, 2026-11-14, #21).
  Acceptance (`apps/music/tests/surface.test.ts`): `music_apply lists the bars still to
write after the written notes`.
- `music_check {}`: the checker's findings as JSON (`code`, `severity`, section, bar,
  note, track, message), the same list `music_check` gives outside agents. With
  `sound: true` also `sound`, the rendered score in figures (synthesizer.md, Sound
  measurements), or `soundError` when it cannot be measured.
- `music_harmonize {section, bar?, toBar?, track?, voice?}`: chord suggestions from the
  melody with their degree, score and alternatives, without changing the score; the
  `harmonize` or `setChord` ops apply them.
- `guide {topic}`: the op groups' fields and rules.
- The workspace control's `music_library_search` and `music_library_open` are in the same
  dock (music-library.md › Agent tools); the prompt names them for "find a piece" requests.
- `scoreText` lives in `music-core` (`score-text.ts`), so the CLI's `music_read` gives the
  same text. A section's line names its id as such (`Section id "a", name "Verse" (8
bars)`): models used the name where ops take the id.
  A track's line ends with its clef when one is set (`; clef tenor`), so a model sees the
  clef `setTrackClef` set (owner decision #5, 2026-11-14). Test
  (`apps/music/tests/agent-read.test.ts`): `a track's line names its clef when one is set`.
- The prompt (real-model review, 2026-11-05) also says: at most 4 bars per `music_apply`
  call, then the next call; the whole song's tempo is `setGlobal` (a `setBar` tempo only
  for a change mid-song the user asked for); sections by id, never by name. The selection
  chip reads `Melody, Verse (section "a"): bar 1, notes 1–4` (or `bars 1–3, 9 notes`).
  Acceptance (`apps/music/tests/agent-read.test.ts`): `the score text names each section by
id so the model uses the id`, `the prompt keeps batches short and the tempo global`, `a
selection reads as track, section and bars, once`.
- The mix per section (real-model review, 2026-11-13: asked for a louder pad in one
  section, models raised it for the whole song; owner, 2026-11-14, #28): the prompt and the
  `setTrackMix` guide note say that op applies to the whole song, and that for one section
  `setSectionMix` lowers, raises or mutes a track there. `music_read` lists a section's
  mix under its line (`  mix in this section: kick muted, pad +4 dB`). Acceptance
  (`apps/music/tests/agent-read.test.ts`): `the prompt and the guide point one section's mix
to setSectionMix`; (`packages/music-core/tests/ops.test.ts`): `the score text lists a
section's mix`.
- Acceptance: `music surface checks the score and suggests chords without
editing` (`apps/music/tests/surface.test.ts`).
- Run undo undoes a run's batches while they are still the latest changes, and answers
  `not-latest` after a later edit, as Code & Text does. A run of the dock's assistant is one
  undo step once it ends, and can be heard before and after it before it is kept (ai.md, Hear
  an AI edit before it is kept).

### Shell

Kind `music`: `EditorKind`, `editorKinds`, `editors` (`gladmusic`), Home's card, `NEW_KINDS`,
the in-page loader, `editorSources`, prefetch, the tile glyph, the AI instruction editors,
the PWA `file_handlers`, the desktop `fileAssociations`, the MIME table and the kind
colours (decided by the agent, change if you disagree: a magenta, base `#C2185B`, accent
`#AD1457` / hover `#880E4F` light, `#F06292` / `#F48FB1` dark).
