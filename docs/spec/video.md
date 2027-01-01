<!-- SPDX-License-Identifier: Apache-2.0 -->

# Video (`.glad`, kind `video`)

Owner request, 2026-11-11 (TODO.md, "Video, a new kind on the artboard editor like Website
& App"). Video is a kind of document of the artboard editor (`packages/artboard`), as
Slides, Design and Website & App are: the same elements, templates, styles, Animate panel,
auto-animate, AI and background music picker, with a timeline under the canvas, audio
tracks and a video export with sound. It was built on the `beta` branch, merged into
`next` (2026-11-14), and ships in Alpha behind `FEATURE_VIDEO` (Feature switch, below).

Rules that shape every part: KISS; nothing of Video is in the shell's initial JavaScript
or in another editor's first open (the timeline, the audio tracks, the HyperFrames code
and anime.js are dynamic imports made only by a video document); no new dependency
without a licence check (MIT, Apache-2.0, BSD, ISC only; no GPL, LGPL, AGPL or MPL);
theme tokens only; a pointer cursor on every control; no third-party request.

## Feature switch

Owner decision, 2026-11-13 (Alpha scope): making new videos sits behind `FEATURE_VIDEO`
(architecture.md, Feature switches), on unless the build sets
`GLADOFFICE_FEATURE_VIDEO=off`. Video ships in Alpha with the switch on by default and no
"Preview" label (owner decision, 2026-11-14). With it off:

- Home has no Video card; `#/new/video`, `movie` and `clip` fall back like an unknown type
  (the Video viewer's `#/new/player` stays); the template gallery, the Home strip, template
  links and the workspace control's template search leave out every category that opens
  as a video (`video`, `mobile-video`, `social-story`); a HyperFrames composition opens as
  the file it is (Code & Text, the archive viewer) instead of a new video; the CLI's
  `design create --kind` and the MCP `design_create` have no `video` kind.
- Existing video documents (`.glad` with kind `video`) still open in the design editor
  with their timeline, play and export as before: Video is the design editor, so its code
  is shared and stays in the build. File › New in such a tab makes a design (the Video
  card is gone).

## 1. The document

- **Kind.** `DocKind` gains `'video'`. A video document is an `ArtboardDocument` whose
  pages are **scenes**, played one after the other. It saves as `.glad` like every design.
- **Scene length.** A scene's length is `Page.advanceAfter` (ms). In a video document it
  is exact: the scene lasts that long and animations still running are cut (other kinds
  keep their rule, editors.md, Video and animated GIF export). A scene without one lasts
  5000 ms. Limits: 500 ms to 600 000 ms; the whole video at most 30 minutes.
- **No clicks.** Triggers offered are With the page and Loop (the Animate panel's `video`
  category, which a video document always takes whatever template it came from). A click
  step in an opened file plays as an automatic step in its place in the order, with its
  own delay after the step before it starts.
- **Element time.** `ElementBase.time?: { start?: number; end?: number }`, ms on the
  scene's clock: the element is shown from `start` (absent: 0) until `end` (absent: the
  scene's end). Outside it the element is not drawn and makes no sound; its entrance
  effects count from `start` (the element's automatic steps play on a clock that starts at
  `start`), and an exit effect is unchanged. Only video documents read `time`; the other
  kinds ignore and keep it. `0 ≤ start < end`. The editor's own edits (the time bar, the
  inspector, the agent's ops) keep `start` and `end` at least 100 ms apart, but a file may
  hold a shorter window (a counter that changes every 70 ms) and keeps it (2026-11-17).
  - One rule (2026-11-17): an element is shown at `t` ms when `start ≤ t < end`
    (`shownAt`, `animation/timeline.ts`); `elementShown`, the sampler (the video export's
    frames, `render --time`) and the player's time steps (the editor's preview and the show)
    all take that window from the same `Timeline.times`, for every element kind (text,
    shape, picture, group, SVG asset, clip). Before, the file reader dropped a window
    shorter than 100 ms as malformed, so a video read from its file (a dropped `.glad`, a
    reopened document) drew that element for its whole scene: counters made of short
    timed texts came out stacked, while `render --time` (which reads the template's JSON
    directly) showed them right.
  - The clock that starts at `start`: each of the element's automatic steps starts `start`
    ms after the moment the page's chain of delays gives it (motion/principles.md, 1.9); every other
    step keeps its own start (the timeline builder places the steps by start and chains
    their delays again). A group's time holds for its children unless a child has its own.
    `end` does not move an exit; the element is simply not drawn from `end` on.
  - The engine: `buildTimeline` with `TimelineContext.video` (set by `pageContext` for a
    video document) plays clicks as automatic steps, moves the timed elements' steps and
    lists the timed elements in `Timeline.times`; the sampler (`sampleTimeline`) marks an
    element outside its time not drawn (`ElementState.out`), so the video export's frames
    leave it out. The camera and loops still start after the page's own sequence (a loop's
    element is simply not drawn outside its time).
  - The player: each timed element's time is compiled into steps of the camera's group
    (effect `time`), so the show, the timeline's preview and the exported HTML hide it
    with the player they have, which does not grow (it only makes these steps last). An
    element shows only inside its time whatever its effects (2026-11-13): one step takes
    its opacity away until `start` (it ends there and is gone), another from `end` on (it
    holds); both add to the opacity (composite add, −1 times the element's own), so they
    change nothing inside the time whatever their fill, and the player makes them after
    every other step (`win`), so no exit's, emphasis's or loop's frame shows the element
    outside its time (an exit's or an emphasis's first frame, held while it waits, and a
    loop used to show an element without an entrance before its start). The sampler
    skips them: it leaves the element out itself, so the video export, HyperFrames and
    Remotion (a clip or a sequence from its start) already showed it only inside its time. Reduced motion
    drops the camera's moves but keeps these steps (they are when an element shows, not
    motion), so a reduced show still hides an element outside its time.
  - A file's malformed `time` (a negative start, an end not after the start, another key) is dropped, the element kept.
- **Absolute starts** (2026-11-14). `ElementAnimation.at?: number`, ms on the scene's
  (page's) clock at which an automatic step starts, 0–1 800 000. A step with `at` starts at
  `at` exactly, whatever its `order`, `delay`, the chain before it and its element's
  `time.start` (an element whose time starts later is still not drawn before its start:
  the time-window rules above hold). Steps without `at` keep the chain; a step without
  `at` that follows one with `at` in the order counts its delay from that step's start
  (the chain restarts there), then its element's start applies as before. `at` wins over
  `sync` (the explicit time). It applies to `trigger: 'auto'` steps only: the parser drops
  it from other triggers and a malformed one, keeping the step; the template validator
  rejects it there. It is honoured wherever a timeline is built (`buildTimeline`, so the
  player, the preview, `render --time`, the MP4 and GIF exports, the HTML export and the
  HyperFrames and Remotion exports agree) in every document kind; the Video timeline and
  video authors write it. PowerPoint has no absolute start: its export rewrites the page's
  steps as a chain first (`toChain`, element times ignored as PowerPoint ignores them), and so does
  a save onto the original; click steps keep their clicks (`a save writes them as the chain Export writes, on a new page and a
changed one`).
  - **Reordering** (the Animations pane's move earlier or later, `moveStep`): on a page
    whose automatic steps use `at`, the moved group and the group it passes swap their
    starts (each group's steps keep their offsets from its start) and every automatic
    step takes its start as `at`, so the list order is the play order and no other step
    moves; a page without `at` reorders its chain as before. Acceptance
    (`animation/timeline.test.ts`): `moving a step with at swaps its start with its
neighbour's`.
  - Helpers (`video/retime.ts`, pure, for the timeline, template tools and the AI):
    `toAbsolute(page)` writes `at` on every automatic step (a click step becomes
    automatic, as a video plays it; a synced step keeps following) so each keeps its start;
    `toChain(page, { times })` removes every `at` and rewrites `order` and `delay` so each
    step keeps its start (`times: false`: element starts are not played, PowerPoint).
    `toChain` and the absolute starts it uses (`autoSteps`, `timedElements`) live in
    `animation/timeline-starts.ts`, imported only through `animation/timeline.ts` (so it
    shares that module's chunk), which `video/retime.ts` re-exports: the PowerPoint export is
    in Design's and Slides' first open, which carries no Video code (Feature switch).
  - Acceptance (`animation/timeline.test.ts`, `video/retime.test.ts`,
    `export/gladoffice-file.test.ts`, `packages/templates/src/motion-validate.test.ts`,
    `packages/pptx-artboard`): `a step with at starts at that time on the scene clock`, `at
ignores the element's time start and the chain`, `a chained step after an at step
counts from it`, `at wins over sync`, `at on a click or loop step is ignored`, `at
survives save and reopen`, `a malformed at or one on another trigger is dropped and the
step kept`, `the validator accepts at on auto steps`, `toAbsolute and toChain keep
every start`, `PowerPoint gets at steps as a chain`.
- **The fly-through** (owner decision, 2026-11-27, Alpha): a video may have a fly-through
  behind its scenes (`ArtboardDocument.flyThrough`), each scene a camera stop and the move
  between two scenes the arriving scene's transition; the preview, Play full screen and the
  exports draw it as the video export draws a deck's: [fly-through.md](fly-through.md), 2.7.
- **Film post** (2026-11-15). `ArtboardDocument.film` (motion blur in the MP4 and WebM
  export, on by default; one grade, vignette and grain over every frame; an opt-in bloom
  with keyframable gain, 2026-11-21) and `ElementBase.motionBlur: false`:
  [motion/film-post.md](motion/film-post.md) (bloom: 11.8).
- **Audio tracks.** `ArtboardDocument.audio?: AudioClip[]`, on the video's clock (across
  scenes):

  ```ts
  export interface AudioClip {
    id: string
    /** the lane it sits on */
    track: 'music' | 'sfx' | 'voice'
    /** a built-in sound's id (`@gladoffice/music-core/sfx`), or audio bytes as a data URL */
    src: SfxId | string
    name: string
    /** ms on the video's clock when it starts */
    start: number
    /** ms played (after `offset`); a looped clip repeats its source after `offset` to fill it, in the preview and the export */
    duration: number
    /** ms into the source where playing starts (trim) */
    offset?: number
    /** 0 to 1, absent 1 */
    volume?: number
    /** ms */
    fadeIn?: number
    fadeOut?: number
    loop?: boolean
    /** background music from the library: the piece's id (as `MediaElement.music`) */
    piece?: string
    /** the piece's score when it was added: a `.gladmusic` data URL (Score snapshot) */
    score?: string
    /**
     * a music clip dips while a voice clip plays (section 4, Ducking); music lane only. Absent:
     * the default dip (12 dB, 150 ms, 400 ms); `false`: never
     */
    duck?: false | { amount: number; attack: number; release: number }
    /** played this many times as fast, its pitch following (0.25 to 4, absent 1; section 4) */
    rate?: number
    /** a synthesized sound effect (below); `src` is "" and `piece` absent; sfx lane only */
    synth?: AudioSynth
  }
  export interface AudioSynth {
    recipe: 'tone' | 'noise' | 'pluck' | 'bell' | 'impact' | 'tick'
    /** the recipe's parameters (sound-effects.md, Recipes), each in its range */
    params?: Record<string, number | string | number[] | number[][]>
    /** whole number >= 0: the recipe's noise */
    seed: number
    /** the dry sound's peak, dBFS (-60 to 12) */
    gainDb: number
    /** -1 left to 1 right, absent 0 */
    pan?: number
  }
  ```

  Any number of clips: music, sound effects and voice have no count limit (owner
  decision, 2026-11-25, in place of the 64 clips of 2026-11-12). A file with more than
  10,000 clips is read as its first 10,000: a guard against corrupt files, not a limit
  the editor, the AI or a template ever meets. A clip's audio is at most 50 MB and the
  video at most 30 minutes. The three lanes are fixed (KISS: no
  adding, renaming or reordering of lanes); clips on one lane may overlap and are mixed.
  A page's background music (`MediaElement.music`), effect sounds (`ElementAnimation.sound`,
  `Page.transitionSound`) and media elements keep working in a video document and are
  heard in the preview and the export.

- **Synthesized sound effects** (owner decision, 2026-11-25). A clip with `synth` is a
  sound made from one of the `insertSynth` recipes (sound-effects.md, Placed and
  synthesized sounds) instead of audio bytes: a template's sound effects are such clips,
  one per sound, so no template carries recorded audio. Only the Sound effects lane takes
  one; `src` is `""` and `piece` absent. It is rendered by music-core's `renderSynth`
  (`@gladoffice/music-core/sfx-synth`) from `recipe`, `params` and `seed` at the player's
  rate, scaled so its peak is `gainDb` dBFS and panned by the placement's Pan law
  (sound-effects.md), wherever a built-in sound id is rendered: the preview, the video
  export (the app's and the CLI's MP4), the HyperFrames and the Remotion export (as a WAV
  file). `start` is its onset on the video's clock, `duration` its length; `offset`,
  `volume`, fades, `rate` and `loop` work as for any clip; `name` is what its maker called
  it, else the recipe's English name. Each distinct sound (recipe, params, seed, gain,
  pan) is rendered once per preview or export. The reader keeps a synth clip only when
  its recipe exists, `params` is an object, `seed` is a whole number 0 or more, `gainDb`
  from -60 to 12 and `pan` from -1 to 1 (`validSynthShape`,
  `@gladoffice/music-core/sfx-synth-shape`, small enough for Design's and Slides' first
  open); otherwise the clip is dropped, as any malformed clip. Each parameter's range (the
  checks `insertSynth` makes, `validAudioSynth`) is checked where the sound is rendered,
  with the recipe tables: a sound whose parameters its recipe refuses plays as silence. The
  template validator's test checks every template's parameters in full.
  `synthClipFromOp(op)` (`@gladoffice/audio-core/sound-clip`, pure) turns an `insertSynth`
  op `{recipe, params?, seed?, gainDb?, pan?, at, align?, name?}` into the clip's
  `{start, duration, synth, name}` with the op's placement rules (`align` onset, peak or
  end on `at` seconds; the seed by default from the op; `gainDb` -6); `vary` and
  `reverbSend` are refused, as a clip has no place for them.
  - **Performance** (measured 2026-11-25, `video/synth-clip.test.ts`, Node on the Linux
    box): a recipe renders in 3 to 33 ms (tick 3, pluck 7, noise 9, tone 11, bell 14,
    impact 33 ms at 48 kHz), so a 40 s video of 411 synthesized sounds, each its own
    seed, takes about 3 s to render whole. The preview therefore schedules the clips in
    the order they start, each as soon as its sound is rendered, giving the page back
    between renders (`yieldToMain`): the first clip is scheduled within a few ms of Play
    and every later one is ready before its start (all 411 within about 4 s); the export
    reads the 411 sounds in about 3 s and mixes the 40 s in under 1 s. The same op at
    the same seed is one render, so repeated sounds cost nothing more.
  - Acceptance (`video/synth-clip.test.ts`, `utils/template-sound.test.ts`,
    `agent/video-ops.test.ts`, audio-core `sound-clip.test.ts`): `a synth clip survives
the reader and a malformed one is dropped`, `a synth clip survives save and reopen`, `a
synth clip renders its recipe at its peak and pan`, `the preview plays a synth clip`, `the
export reads a synth clip once for every clip that sounds it`, `HyperFrames writes a synth
clip as a WAV`, `a template's synth clips come with fresh ids`, `design read shows scene
lengths, element times, motions with absolute starts and audio clips without bytes`,
    `a clip whose parameters its recipe refuses renders as silence`, `synthClipFromOp places the onset, the peak or the end on at`, `synthClipFromOp refuses
vary and reverbSend`, `411 synth clips schedule and mix within the budget`.
- **Score snapshot** (owner decision, 2026-11-25). Music in a document stays as it was
  when it was added, whatever later happens to the music library or the app:
  - **Adding library music stores its score in the document**: the piece's `.gladmusic`
    file, byte for byte as the library had it, as `AudioClip.score` (the Music lane, the
    in-app agent's and the CLI's `addAudioClip`, a template's music when a document is made
    from it) and as `MediaElement.music.score` (Add background music). Both are data URLs
    of `application/vnd.gladoffice.music+json`, which a `.glad` package keeps as a file
    `media/<hash>.gladmusic` (docs/format/glad.md, Media), so every clip of one piece
    shares one stored score. `piece` stays as the provenance (the library piece it came
    from). A background music score edited in the Music editor replaces it and is marked
    `music.edited: true` (the dialog says "(edited)").
  - **Playing and exporting** use the clip's own audio (`src`, the MP3 rendered when it
    was added), as before (the preview plays the samples that MP3 was encoded from while
    this session holds them: Templates with sound and captions, The music streams into
    the preview); whatever renders the music again (Add background music reopened
    with the page's music, Edit in Music, a template's music, the CLI) renders the stored
    score, and the library piece by its id only when the clip has no score (a template, a
    file written before this change). The sounds the score names do not
    drift either: music/synthesizer.md, Frozen sounds.
  - **Templates do not store scores**: a template's music stays `{piece, src: ""}`, so the
    template library stays small and follows library updates; the snapshot is taken when
    a document is made from the template (template-semantics.md, Sound and captions). The
    template schema has no `score`.
  - **Size** (measured 2026-11-25 over the 1,505 library pieces): a score is 18.6 KB raw
    at the median (mean 28.0 KB, 90th percentile 37.9 KB, largest 1.36 MB) and 2.4 KB
    deflated in the package (mean 3.0 KB, 90th percentile 4.0 KB, largest 86 KB); the
    clip's MP3 is far larger (192 kbit/s, 1.44 MB a minute), so the snapshot adds well under 1 %
    to a video with music. The editor holds it as base64 (a third more) while the
    document is open.
  - Acceptance (`video/template-music.test.ts`, `components/dialogs/BackgroundMusicDialog.test.ts`,
    `agent/video-audio.test.ts`, `export/glad-package.test.ts`,
    `packages/cli/tests/design-video.test.ts`): `adding library music stores its score in
the document`, `a document plays its stored score after the library piece changes`, `a
template refers to library music by id and a document made from it stores the score`,
    `two clips of one piece share one stored score`, `the CLI's addAudioClip and template
music store the score`.

- **Schema.** `.glad` stays schema 3; `kind: "video"`, `time` and `audio` are optional
  fields (`export/glad-schema.ts`). An older build opens a video document as a design.
- **Text sizes** (owner decision 2026-11-13, V-N1). New text in a video starts readable on a
  phone: T (quick insert) and "Add a little body text" at 96 px, "Add a subheading" at 144 px
  and "Add a heading" at 192 px, each at a 1080 px short side and scaled with the short side
  (so the same on 1920 × 1080 and on 1080 × 1920); a font combination's heading and supporting
  line take the heading's and the body's. The new text box in a video is 0.8 of the frame's
  width, centred, so these sizes keep whole words. A design and a deck keep their sizes (48 px
  for T at 1080) and their box widths.
- **Sizes.** New video: 16:9 (1920 × 1080). The video presets (`data/presets.ts`, category
  `video`, owner decision 2026-11-17): 16:9 1920 × 1080, 1:1 1080 × 1080, 4:5 1080 × 1350,
  4:3 1440 × 1080 and 21:9 2560 × 1080, each in both orientations through the Resize
  dialog's Portrait / Landscape switch (so 9:16 is 16:9 in portrait). Resize uses the
  editor's existing Resize, which offers a video only these sizes; a design never offers
  them ([presentation.md](editors/presentation.md), Size presets). `design create --kind
video --blank 9:16` still names a turned ratio.
- **The first screen of a new video** (owner decision 2026-11-14, V-N9). While a video
  has one scene and it is empty, the empty scene shows, under "Your scene is empty", the
  hint "Add text or drop a video. Scenes play one after the other; set their length on
  the timeline." (in place of a design's T and R keys; its text is at most 235 px wide, so it
  stays inside a 9:16 scene, owner decision 2026-11-21) and a small size chooser, "Video
  size": 16:9 Landscape (chosen in a new video), 9:16 Portrait and 1:1 Square, the three
  social shapes of the presets, so vertical video is one click away, and a **More** button
  that opens Resize with the video sizes (owner decision 2026-11-17), which also changes a
  video that already has content. A click resizes
  the video (one undo step, `editor.resizeDoc`, then the canvas fits it) and the chooser
  shows the new size as chosen; a size the three do not hold (4:5 from Resize) has none
  chosen. The chooser goes with the first element or the second scene. It is the video
  shared new-document chooser (`components/canvas/SizeChooser.svelte`, which a new design
  also shows with its own sizes), loaded only on that empty first page. The Ctrl+K line stays; on touch only the keyboard lines are left out.
  Acceptance (`components/canvas/SizeChooser.test.ts`): `a new video offers 16:9, 9:16 and
1:1 with 16:9 chosen`, `choosing 9:16 makes the video vertical in one undo step`.
- **Templates.** A template of the gallery categories `video`, `mobile-video` and
  `social-story` opens as a video document. The template library of a video document lists
  those three categories (Landscape Video, Mobile Video, Story) first, then Presentation
  (Presentations as videos, below), and a design's lists
  none of the three: they belong to Video alone (owner decision, 2026-11-14). Home's template
  shelf and the gallery open a template of these categories as a video, and show them only
  while `FEATURE_VIDEO` is on (architecture.md, Feature switches).
  Taking a template keeps a design a design and a video a video (as a deck stays a deck).
  A video never keeps its content in a template (owner decision, 2026-11-21): see
  Keeping content below. The AI's template search for kind `video`
  finds the video categories only; for kind `design` it finds none of them.
- **Every template of these categories moves** (owner decision, 2026-11-14): a Story
  without animation gets its `motion` from Auto-animate (the family choreographer,
  AUTHORING.md, Auto-animate), never from timings written by hand. Acceptance: `each editor
offers its own kinds of template` (`components/library/scope.test.ts`), `a video lists
the video templates and the presentations, a design none of them` (`video/model.test.ts`), `the video categories belong to kind video
alone` (`utils/pages.test.ts`), `kind design finds none of the video categories and kind
video finds only them` (`agent/templates.test.ts`), `every video template has motion`
  (`packages/templates/src/catalog.test.ts`).
- **Presentations as videos** (owner request, 2026-11-14; built 2026-12-31). A video takes a
  presentation template with each slide as a scene (`templateScenes`, `talk/scenes.ts`): the
  template is a talk nobody gave. The plan of the deck's own video (`planVideo`, five seconds a
  slide) says when each slide comes and when its clicks are, and what makes a video of a
  recorded talk (`talkScenes`; design-slide-tools.md, Record a talk) makes the scenes of it. So
  the video shows what an MP4 of the deck shows: each build has its start (`at`), a scene lasts
  until a second and a half after its last build and at least five seconds, and the
  transitions, their sounds, loops, cameras and a fly-through stay (its way to a slide comes
  before the slide's own time). A slide's timeline stands at its pause points as long as in the
  deck's MP4 (editors/design-animation.md, Animated presentations). The size is
  the template's, as with every template taken whole.
  - **A user's own deck** becomes a video by `deckVideo` (`video/deck-video.ts`; Batch convert and
    `convert --to video`, conversions.md 14) through the same scenes (`deckScenes`). A scene also lasts
    as long as its slide takes to read (four words or seven CJK characters a second and two seconds a chart,
    3.5 to 12 seconds, never less than its builds, and a text that comes late stays as long as it takes to read) unless the slide has its own time. A deck in which nothing moves gets
    Auto-animate's entrances and transitions. Acceptance: `video/deck-video.test.ts`.
  - The result is an ordinary video template, so Use this template, Replace the whole design, Add
    this page and New file (which opens a video) are the same code (`templateFor`,
    `utils/take-template.ts`), and so is the in-app agent's `apply_template`. The CLI and MCP do
    the same in `design apply-template` on a video and `design create --kind video
--template <presentation>`. The template search for kind `video` still finds the
    video categories only; `--category presentation` finds the decks.
  - One page of it (Add this page) takes no camera's way: the video it joins has no
    fly-through. What a click on another element starts stands there from the first frame, as in
    the MP4.
  - Known limit: a loop starts after the last build (loops follow the automatic sequence, and
    a scene's clicks are in it), in the deck's MP4 after the automatic ones; a page camera's move
    takes the scene's length.
  - In the library, All shows the video templates first, then the presentations.
  - Tests: `each slide is a scene as long as the deck's own video shows it`, `keeps every slide, a
timeline with a hold at its pause points and a loop`, `a fly-through takes its way before
the slide begins`, `what another element's click starts stands there, as in the deck's own
video`, `a clip a timeline starts with its own Play still plays` (`talk/talk-video.test.ts`), `a presentation in a video turns each slide into
a scene, whole, one page or as a new file` (`components/panels/templates.test.ts`), `a video's
library has its own kinds first, then the presentations` (`components/library/scope.test.ts`),
    `apply_template turns the slides of a presentation into the scenes of a video`
    (`agent/surface-templates.test.ts`), `a presentation template makes a video of its slides, new
or applied` (`packages/cli/tests/design-video.test.ts`), `a presentation template becomes the
scenes of a video` (`e2e/web/editor-template-library.spec.ts`).
- **Videos as presentations** (2026-12-31). A video document becomes a deck by `videoDeck`
  (`video/video-deck.ts`; Batch convert's "Presentation Design (.glad)", CLI `convert --to deck`,
  MCP `convert`; conversions.md 14): a new file, `<name>-deck.glad`; the video is not touched.
  Each scene is a slide with a timeline (editors/design-animation.md, Animated presentations) of the
  scene's length and one segment. Element times, effects, transitions, clips, a fly-through, hidden
  scenes and notes stay as they are, since such a slide plays as a scene does. The slide waits at
  its end for a click, so `advanceAfter` goes. No pause point is placed: the person places them
  (decision 2026-12-31); one a slide of the video already had stays.
  - Audio tracks, captions and the film look (`film`) have no place in a deck: they are left out and
    named, in the CLI as the warning `video_parts_dropped`. A clip on a scene keeps its own sound.
  - Budget: 120 source lines, no new op or option, nothing in the MCP tool list.
  - Acceptance (`video/video-deck.test.ts`): `each scene is a slide on a clock of its length, with no
pause point`, `times, effects, transitions, notes and hidden scenes stay`, `what a deck has no place
for is left out and named`; `a video becomes a presentation, and says what it leaves out`
    (`apps/web/tests/convert-runner.test.ts`); `a video reaches a presentation`
    (`packages/platform/tests/conversions.test.ts`); the matrix row `glad→deck`.
- **Templates with sound and captions** (2026-11-12). A video template may carry
  `audio` (`AudioClip[]`, section 3) and `captions` (`Captions`, section 10) at the top
  level, as a document does; the file format and its checks are in
  template-semantics.md, Sound and captions. A sound effect is named by its built-in id
  (`src`, `@gladoffice/music-core/sfx-ids`) or as a synthesized clip (`synth`, above);
  library music by its `piece` id with `src` `""`. A template carries no recorded audio
  (owner decision, 2026-11-25: the pre-mixed template sound file of 2026-11-21 is
  withdrawn). Every element keeps its `time` (section 1, element times).
  - The music joins the applied state even when a sync without an undo step (text measured
    after the first draw) replaced it meanwhile, as long as no step was made or undone since
    (`joins after a sync without an undo step replaced the applied state`,
    `components/video/template-music.test.ts`).
  - Opening a template is no edit (shell.md, Save state): a document made by New from
    template whose music joins before anything was edited takes it without an undo step
    and stays without unsaved changes, so closing it untouched asks nothing, as in Design
    and Slides (2026-12-09, b37 smoke test). Taking a template into an open video is an
    edit, and the music joins that step. Music that joins while the first save writes
    leaves the document unsaved, as the file does not hold it. Tests
    (`template-open-clean.test.ts`, every artboard kind): `a Video, with library music
template opened and left as it is has no unsaved edit`, `a Video template's music that
joins while the first save writes keeps it unsaved`, `a Video template's music that joins
before the host confirms the write keeps it unsaved`, `a Video template's music joins an
edit made while it renders, under that edit`.
  - **New from template**, and taking a template whole (the template library, Design) into a
    video document: every audio track (music, sound effects, voice) and the captions are
    cleared, whatever the video had (owner request, 2026-11-21), and the template's clips and cues come
    with fresh ids (`utils/template-sound.ts`, `templateSound`: light, in every design's
    first open, as New from template needs it at once). A library piece is rendered on
    use as the background music picker renders it (the music library's preview
    synthesizer, MP3, `agent/video-audio.ts`, through `video/template-music.ts` and
    `components/video/template-music.ts`), loaded only when the template has one, never
    in Design's or Slides' first open (2, Budgets). A piece renders only as far as its clips
    play (`offset + duration × rate`, rounded up to a second; the whole piece when a clip of
    it loops), and the catalog and the piece are fetched together, which cuts the render and
    the MP3 encoding by the share of the piece left out (2026-11-21: a 28 s clip of a 69 s
    piece took 27 s in a dev server, over half of it rendering and encoding the 41 s no one
    hears). Until it is ready the clip is not in the document, but from the moment the
    template is applied the Music lane shows it at its place, its name on the same block,
    dimmed and pulsing with a spinner, busy, not selectable
    (`components/template-music-wait.svelte.ts`, `components/template-taken.ts`
    `startTemplateMusic`, for every music the template takes on use), while the music still
    has a state to join (`waitJoins`: the applied state is current or in the history, or a
    sync without an undo step replaced it and no step was made or undone since). Play started before it is ready plays the
    rest, and the clip joins the sound at the playhead when it arrives (`previewAudio().join`:
    any clip that joins the document while it plays is scheduled from the playhead). An
    export (the Export dialog, the workspace control's `exportAs`) waits for it first, so a
    video is never exported without its music.
  - **The music streams into the preview** (owner request, 2026-11-30). Before, a piece was
    rendered whole, encoded to MP3, stored as the clip's `src` and decoded again for the
    preview, so Play heard nothing until all three were done (measured 2026-11-30, Node on
    the Linux box under a load of 10 to 18, the longest template span, 52 s of
    `chillout-14`: data files 0.1 s, render 5.4 to 7.6 s, MP3 encode 5.5 to 10.6 s, then
    the browser's decode, so 11 to 18 s before the first sound; 45 s of `video-score-115`:
    4.1 s and 4.9 s, 9 s). Now the
    render hands its samples on chunk by chunk as the library's preview does (1 s first,
    then twice as long up to 8 s; music-library.md, Whole renders), into a music stream
    per piece (`video/music-stream.ts`: the piece's samples as far as rendered, its length
    once known, its share done). The preview plays a waiting clip from its stream: what is
    rendered is scheduled at once, each later chunk right after it on the same clock, so
    the music starts about a second after its data files load (the first chunk 0.6 to 1.1
    s for `chillout-14`, 0.13 s for `video-score-115`; the whole span streamed in 4.2 to
    8.2 s and 1.5 s) and keeps ahead of the playhead, a render being several times faster
    than the sound. The clip joins the document, and an export may start, when the MP3 is
    encoded, as before.
    The MP3 is encoded only when the render is whole, in the encoder's own Worker, for
    `src`: the saved document, the copy, the version history, the CLI, every export and an
    older build read the clip's audio from `src` as before (a `.glad` keeps it as a media
    file), so the file format does not change. The preview never decodes that MP3 back:
    the clip's `src` maps to the samples it was encoded from (`clipSamples`), which the
    waveform reads too; a clip read from a file is decoded as before. Each piece renders
    once for all its clips. The export still waits for the whole render and the encoding
    (`templateMusicReady`). Tests: `a waiting clip plays from its stream as it renders`,
    `a stream chunk that comes late plays from the playhead`, `a looped clip waits for its
stream's length`, `the joined clip plays the samples it was encoded from`
    (`video/preview-audio.test.ts`), `a template's piece streams into its clips and renders
once` (`agent/video-audio.test.ts`).
  - **Background music loading notice** (owner request, 2026-11-30). While the preview plays
    and a waiting music clip is under the playhead with its samples there not yet rendered,
    a notice floats centred at the top of the preview stage: "Background music loading…
    40%", the share of the clip's piece rendered (`MusicStream.progress`; 0 % until the
    render begins). It goes as soon as the music sounds; playback picks it up mid-play. It
    is a polite status (`role="status"`), uses the theme's tokens, takes no clicks, and its
    spinner and fade stop under reduced motion. The Music lane keeps its own loading block.
    Test: `the stage shows the music loading notice while the music under the playhead is
not rendered` (`components/video/MusicLoadingNotice.test.ts`).
  - When the music cannot be
    rendered it stays out and the editor says "The music could not be added." The
    rendered clip joins the step that applied the template (2026-11-13): that state and
    every state after it in the history take it, each clip once, so undoing the apply
    takes it away too and an edit undone meanwhile keeps it; it is dropped when the apply
    was undone before it arrived, or another template was applied since (a token from
    `templateApplied`, `editor.amendFrom`); the document is then unsaved. Tests: `shows the
template music clip loading in its lane at once, until it joins`, `an undone apply shows no
loading music`, `a sync without an undo step keeps the music loading, a new step drops it`
    (`components/template-taken.test.ts`), `a clip that joins while playing is
scheduled from the playhead` (`video/preview-audio.test.ts`), `an export waits for the
template music and exports it` (`components/dialogs/ExportDialog-motion.test.ts`), `renders a
library piece only as far as the clip plays` (`agent/video-audio.test.ts`), `renders a library
piece only as far as it is asked` (`packages/music-library/tests/preview.test.ts`).
  - **Keeping content**: a video does not keep its content in a template (owner
    decision, 2026-11-21): another template's scenes, timing and music do not fit it. A
    video with content is offered two choices only on the template library's preview page
    (owner decision, 2026-12-05: no dialog): "Replace the whole design" and "New file"
    (the template in a new tab, template-semantics.md, New file); an empty video keeps the
    one "Use this template", which takes the template whole. "Replace the whole design" is
    outlined in the danger colour (destructive, so never the default: Enter never replaces
    the video); the language is the one the preview shows. Use this layout on the current
    page is not offered in a video. Tests: `a design with content sees its choices and a
video its two`, `the destructive choice is never the default, in every kind`
    (`components/library/choices.test.ts`). The in-app agent's
    `apply_template` and the CLI's `design apply-template` take a template whole into a
    video (`keepsContent` is false for a video; the agent asks before replacing the user's
    video, as for `sampleContent: true`). Tests:
    `apply_template takes a template whole into a video with content`
    (`agent/surface-templates.test.ts`), `apply-template takes a template whole into a
video with content` (`packages/cli/tests/design-video.test.ts`).
  - The in-app agent's `apply_template` (taking the template whole) and the CLI's
    `design create --template` and `design apply-template` (MCP `design_create`,
    `design_apply_template`) take a template's sound effects and captions the same way, and its
    library music too (2026-11-12): the agent through the editor's own path above (the
    template is applied in one undoable step, the music joins when it is rendered, without
    an undo step of its own); the CLI renders each piece with its music renderer (the one
    `music render` and `addAudioClip` use, MP3) before it writes the file, so the clip is
    in the file with its bytes. A piece the CLI cannot render is left out, the command
    warns `music_missing` and its `detail.musicLeftOut` names the pieces.
  - **In a language:** a template used in a language takes its translated caption cues
    from the template translations (template-semantics.md, Translations, Storage:
    `captions`), as its element texts; a cue without a translation stays in English.

Acceptance (`packages/artboard/src/video/model.test.ts`, `export/gladoffice-file.test.ts`):
`a video document round-trips kind, element times and audio clips`, `a file keeps a time
window shorter than 100 ms`, `an element with a time
start and no entrance is hidden before its start`, `an element with a time start and a loop
is hidden before its start`, `an element is hidden from its time end whatever its effects`, `the video export draws an element with a time start and no entrance
only from its start` (`video/times.test.ts`), `a video element is hidden outside its time
over every other effect` (`export/html/runtime.test.ts`), `a video element's time hides it by replacing its opacity, which WebKit does not clamp` (`animation/player.test.ts`), `an element's time is its clip
whatever its effects (no entrance)` (HyperFrames), `an element's time is its sequence
whatever its effects (no entrance)` (Remotion), `a scene lasts its
length exactly and a scene without one lasts five seconds`, `an element outside its time is
not in the frame`, `an element's entrance counts from its start`, `the other kinds ignore
element times`, `a video template opens as a video document`, `a click step plays as an
automatic step in a video`; `a video template brings its sound and captions to a new
video`, `a template's library music is rendered when the template is used`, `element times
survive using a template`, `taking a template keeps a video's own sound and captions`,
`joins the step that applied the template, and one undo takes both away`, `an edit undone
before the music arrives keeps the music, and so does its redo`, `an apply undone before
the music arrives gets none`, `a second template applied before the first one's music
arrives keeps only its own` (`components/video/template-music.test.ts`)
(`packages/artboard/src/utils/template-sound.test.ts`); `the agent's apply_template brings
a video template's library music` (`agent/surface-templates.test.ts`); `the CLI renders a
video template's library music into the file` (`packages/cli/tests/design-video.test.ts`).

## 2. The shell

- **Home card** "Video" after Website & App (`homeCategories`, id `movie`, kind `design`,
  blank `{ kind: 'video', width: 1920, height: 1080 }`), opens `.glad`, saves `.glad`, exports
  `.mp4 .webm .gif .apng .webp .html .png .jpg .pdf .svg` (shell.md, Format bubbles). New link `/new/video` (aliases `video`, `movie`,
  `clip`). The viewers' Video tile (playing a file) is a different thing and stays: the
  shell's id `video` (its tile, CSS class, `label_video`, Open with) is the Video viewer's
  kind, so the card, its tile and its strings use `movie`, and the viewer's New link is
  `/new/player` (viewers.md). Like Website & App, the card counts its templates (the
  `video`, `mobile-video` and `social-story` categories, which open as videos) and its
  count, like File › New from template… in a video tab, opens the gallery on Landscape
  Video (`category=video`; shell.md, Home › Create).
- **Names.** Kind name and card title "Video" (`label_movie`), New "New Video"
  (`action_movie`), description "Animated and motion-graphics videos, with a timeline and sound"
  (`description_movie`), a new one "Untitled video" (`untitled_movie`). A design tab
  holding a video shows Video's tile (`tileKind` gives `movie`), as a deck shows Slides'.
- **Words.** A video's pages are its scenes, and the editor says so where a design says
  page: the status bar ("Scene 1 / 3", "Hide scenes" / "Show scenes"), the page toolbar
  and the pages bar ("Add scene", "Duplicate scene", "Delete scene", "Scene 2"), the
  canvas menu, the toast "Scene deleted", the empty scene ("Your scene is empty"), the
  Animate panel ("Auto-animate this scene", "Auto-animate all scenes", "In this scene",
  "Preview scene", "Scene transition", "Apply to all scenes"), the Export dialog
  ("Scenes": "Current scene" or All) and "Export video", "Resize video" (File menu, top
  bar, canvas menu, the Resize dialog's title). Other kinds keep their words
  (`components/video/wording.test.ts` `a video says scene where a design says page`).
- **The pages bar starts folded** in a video document (owner decision 2026-11-13, V-N2):
  the timeline's scene strip is the scene list, so the canvas gets the bar's 100 px. The
  status bar's "Show scenes" unfolds it, and that choice is kept in this browser for videos
  apart from the pages bar of the other kinds, which keep theirs as before
  (`components/uiState.test.ts` `a video starts with its pages bar folded, a design and a
deck do not`).
- **Auto-animate says the new length** (UX review V-P6). Auto-animate times a scene that
  has no length of its own (`advanceAfter`; Auto-animate, editors.md) and gives it a
  transition, so the length in the Scene length field changes. When it does, the Animate
  panel shows a toast: "Scene length is now {seconds} s" after "Auto-animate this scene",
  "Video length is now {seconds} s" after "Auto-animate all scenes" (the seconds with one
  decimal, in the interface language's digits). A run that leaves the length as it was
  shows no toast. Acceptance (`components/panels/AnimatePanel.test.ts`): `auto-animate in
a video says the scene's new length`, `auto-animate that keeps the length says nothing`.
- **Play full screen, not Present** (owner decision 2026-11-14, V-N10). In a video the
  top bar's and the status bar's Present button, the canvas menu's "Present", the command
  palette's Present and Ctrl+Alt+P play the video full screen instead of opening the
  slide show (which has no audio lanes, and whose page count, pen and laser pointer do not
  fit a video). They read "Play full screen" (title "Play full screen (Ctrl+Alt+P)"), a name
  apart from the "Preview" label Video carried before Alpha and from the timeline's Play. It
  plays the timeline's preview stage (the frames, captions and sound the export makes)
  over the whole window, in the browser's full screen where it is allowed, from the
  playhead (from the start when the playhead is at the end) through the following scenes
  to the end of the video, where it stops (section 3, Playhead and preview); Space pauses
  and plays on,
  Escape, a click or leaving full screen return to the editor with the playhead where it
  stopped. (`components/video/PlayFullScreen.svelte`, loaded by a video's `ui.presenting`
  in place of the slide show.) A design and a deck keep Present and the slide show.
  Acceptance (`components/video/PlayFullScreen.test.ts`): `a video's Present reads Play
full screen, a design's Present`, `Play full screen plays the video from the playhead
over the window and Escape returns`.
- **Slide-show controls are left out** in a video document: the Animate panel's "Advance
  after (seconds)" (the scene length is the timeline's, section 1), the Text panel's
  "Slide number" and "Header & Footer…", and the media toolbar's "Start automatically in
  a show" (a clip plays by itself while it shows, section 11)
  (`components/video/wording.test.ts` `a video leaves out Advance after, Slide number,
Header & Footer and the show autoplay`).
- **Kind colour** (owner decision, 2026-11-12, Beta palette; recorded in shell.md, Kind
  colours): indigo, the saturated sibling of the viewers' soft indigo video tile
  (`#BCBDF3`). Base `#4F52E5`, light accent `#4347D9` (white text 6.68:1; as text on
  `#F6F7F9` 6.24:1), light hover `#3337B8`, dark accent `#9FA5FF` (`#18191D` text 7.78:1),
  dark hover `#B9BDFF`. Tokens `--kind-movie*` (`--kind-video*` is the Video viewer's); `data-kind="video"` on the editor root.
- **Budgets.** `tools/check-web-build.mjs` stays green: the shell's initial JS grows only
  by the card, its strings and its icon; the Design, Slides and Website & App first-open
  chunks do not contain the timeline, audio, captions or HyperFrames modules (a test names
  the chunks: `the video modules load only for a video document`,
  `tools/tests/check-web-build-lazy.test.mjs`). A first-open helper that a part loaded from
  outside the artboard also imports (the SVG editor's exports) becomes a chunk of its own
  and a request more; such parts import no more than they use.
- **First key.** The shell asks the open tab's editor for the focus with its first
  message after `initialize`, and the editor takes it as it mounts, before it reports
  `mounted` (`apps/web/src/editor-runtime.ts`): a focus handed over only after `mounted`
  came a round trip and the editor's first tasks (the video timeline's) late, so the first
  key pressed on the shown editor (T for text) went to the shell. E2E
  `e2e/web/video-shortcuts.spec.ts` `T as soon as the editor shows opens a text box`, `T
after a click on the canvas opens a text box` (20 cold starts each).

Acceptance (`apps/web/tests/file-kind.test.ts`, `kind-colours.test.ts`, `new-links.test.ts`,
E2E `e2e/web/video-kind.spec.ts`): `Home has a Video card that opens a 16:9 video
document`, `a video tab takes the video tile and colour`, `/new/video opens a new video`,
`text on the video accent reaches 4.5:1 in both themes`.

## 3. The timeline

A panel under the canvas (`components/video/Timeline.svelte`, loaded on use), shown in
video documents; its height is dragged and remembered (`localStorage`), it collapses to
its transport bar. A video opens with its whole frame visible above the timeline (the
canvas's long-page width fit, editors.md, never applies to a video), fitted with the
preview stage's 24 px margin (`VIDEO_FIT_MARGIN`, other kinds keep 56 px), so the frame
keeps its size when Play shows the preview (`store/editorStore.test.ts` `a video frame is
fitted with the preview stage margin, so Play does not resize it`).

- **Transport bar:** Play/Pause (Space when the canvas has no text caret), back to start,
  the time `0:03.2 / 0:24.0`, zoom ("Zoom timeline in" / "Zoom timeline out", named apart
  from the canvas's zoom: `Timeline.test.ts` `the timeline zoom buttons are named apart from
the canvas zoom`; px per second, Ctrl+wheel; 0.5 to 640 px a second, so
  a 30-minute video fits in 900 px), "Fit timeline" (owner decision 2026-11-13, V-N3: the
  status bar's Fit width icon, as the other editors' zoom group draws it; it zooms the
  timeline so the whole video and the Add scene button after it fit the tracks' width,
  and scrolls to the start; the canvas keeps the status bar's own Fit, as in every
  editor), snapping on/off, the scene's length field (Enter
  keeps the length and leaves the field, so the next Ctrl+Z undoes the edit:
  `components/video/Timeline.test.ts` `Enter in the Scene length field leaves it, so
Ctrl+Z undoes the edit`). The
  ruler's labels read `1.5s` and `45s` under a minute and `m:ss` from a minute on. The
  panel's height leaves the canvas at least 240 px, a room that takes effect in the frame
  after it is measured, as the speaker notes' does (editors/presentation.md, Resizable
  panes) (`components/video/state.test.ts`:
  `the timeline zooms out to half a pixel a second`, `ruler labels read m:ss from a minute
on`, `the timeline leaves the canvas at least 240 px`). The timeline fits once by
  itself when a scene is added and the video then ends past the tracks' visible width
  (`Timeline.test.ts` `Fit timeline shows the whole video, and a scene added past the
window fits it once`).
- **Scene strip:** the scenes in order as blocks, each as wide as its length, with its
  number and thumbnail; a click selects the scene (the canvas shows it); dragging a
  block's right edge sets its length (the length field and the edge's arrows too; each
  element's time is fitted to the new length in the same undo step, from the times the
  drag started with, so an element past a shortened scene's end still shows in its last
  100 ms: `video/ops.test.ts` `shortening a scene fits each element's time to it in the
same undo step`); dragging a block reorders; Delete or Backspace on a focused block
  deletes that scene, with Undo in the toast, as the pages bar does (never the last one:
  `components/video/SceneStrip.test.ts` `Delete on a focused scene block deletes the
scene, with Undo`); `+` adds a scene after
  the selected one (it and the pages bar's Add refuse, with a plain toast "A video is at
  most 30 minutes long.", once the shown scenes reach 30 minutes: `components/
actions.test.ts` `a video 30 minutes long takes no more scenes, with a plain toast`); a transition shows as a wedge on the block's left edge (click opens
  the Animate panel's transition).
- **Element rows** of the selected scene, one row per element (groups as one row), top
  row the front element, each with its name and type icon:
  - the **time bar** from `time.start` to `time.end`; drag the bar to move it, an edge to
    trim it;
  - on it, a **segment per effect** (entrance, emphasis, exit, loop) from its start to its
    end; drag a segment to move its start (`delay`), drag its edge to change its
    `duration`; a click selects the element and opens the effect in the Animate panel;
    loops show hatched to the scene's end. Segments are drawn within the element's bar
    (a loop, or an effect longer than the element, is cut at the bar's edges: what lies
    outside never shows).
  - Clicking a row selects the element on the canvas and the reverse; multi-selection
    moves the selected bars together.
- **Audio rows:** Music, Sound effects, Voice. Each clip is a block with its name and
  waveform (`@gladoffice/audio-core` `peaks`); drag to move, an edge to trim (a looped clip
  to lengthen), Delete removes; clips that overlap on a lane are drawn the longer below,
  so a short clip that starts with a long one stays in sight, each with a solid edge
  (`video/rows.test.ts` `clips that overlap on a lane: the shorter one is drawn on top,
both marked`); the selected clip's volume, fades and loop are in a small
  popover, with its Speed (section 4, Per-clip rate: the media clip's speed menu and
  number, `SpeedField`; 1× by default) and, on a Music clip, Duck under voice (section 4,
  Ducking; on by default; on, Duck (dB), Attack (ms) and Release (ms) show, 12, 150 and
  400 until they are changed; on a row of their own). The popover is at most 34rem wide (and the window's
  width beside the lane labels), its fields wrap, it stays inside the lane, and it opens
  below the clip when the tracks above have no room for it (a phone's short sheet). Each change is one undo step (owner decision
  2026-11-18: the video-gap fields get editor controls in the existing places only). `+` on a lane: Music opens the background music picker (the library or an
  upload; it adds a clip instead of a page element), Sound effects lists the built-in
  sounds (preview on hover button) and takes an upload, Voice records from the microphone
  (permission asked only on Record; MediaRecorder; a count-in of 3 while the video plays
  muted from the playhead) or takes an upload.
  - **Many clips** (owner decision 2026-11-25: a template's Sound effects lane holds up to
    about 411 synthesized clips). Only the clips within half a view's width of the tracks'
    visible range are drawn, so mounting, scrolling, zooming and dragging stay quick. A
    clip is at least 12 px wide at any zoom; under 30 px its trim edges are left out (it
    moves; Alt+arrows trim it), and a shorter clip lies over a longer one, so each keeps a
    part to click. Shift, Ctrl or ⌘+click adds a clip to the selection or takes it out; a
    drag over empty lane space draws a box that selects the clips it touches on the lanes
    it crosses (with Shift, Ctrl or ⌘, added to the selection); a click there clears it.
    The selected clips move together (the pressed one snaps, none goes before 0), Delete
    (or the popover's Delete) removes them all, and the popover, on the clip picked last
    and saying how many are selected, sets the Volume of all. Each is one undo step.
    Acceptance (`components/video/AudioLanes-many.test.ts`, `AudioLanes.test.ts`,
    `drag.test.ts`, `Timeline.test.ts`, E2E `e2e/web/video-audio.spec.ts`): `only the clips
near the visible range are drawn`, `a 20 ms clip is at least 12 px wide and keeps its own
click beside a neighbour`, `Shift or Ctrl-click adds a clip to the selection and takes it
out`, `a box drag over empty lane space selects the clips it touches`, `the selected clips
move together in one undo step`, `Delete removes every selected clip in one undo step`, `the
popover's volume sets every selected clip in one undo step`, `a box drag starts on a
vertical move too`, `a clip deleted or undone away leaves the selection`, `a box drag over
the Sound effects lane and Delete remove those clips` (E2E).
  - **One place for sound** (owner decision 2026-11-14, V-N7). In a video document sound
    is added on these lanes only, so every sound added is a lane clip and behaves the
    same: the lanes' `+` is the one entry. Elements › "Insert audio" and "Add background
    music", and the Background panel's "Add background music", are left out in a video
    (a design and a deck keep them). An audio file that arrives another way (chosen in
    Uploads, dropped or pasted on the canvas) becomes a Music clip at the playhead, as the
    Music lane's upload makes it, with the same refusals (`editor.soundToLane`, set by the
    timeline while it is open). A video file stays a video element (section 11); audio
    elements in an opened file keep playing as before. Acceptance
    (`components/video/wording.test.ts` `a video leaves out Insert audio and both Add
background music buttons`, `components/video/Timeline.test.ts` `an audio file added in a
video becomes a Music clip at the playhead`).
  - **Adding a clip** (`components/video/audio/`, loaded on the first `+`; the timeline calls
    `openAddClip(lane, { at, add, anchor, onRecordStart, onRecordStop })` from
    `open.ts`): every new clip starts at the playhead at full volume and goes to `add`,
    which the timeline applies as one undo step (`video/ops.ts` `addAudioClip`; it and
    `setAudioClip`, `removeAudioClip` use the pure `addClip`, `updateClip`, `removeClip` of
    `video/clips.ts`, which fit a clip to the limits: at least 100 ms, never past 30
    minutes, fades within the clip). A clip that cannot be added says why inline
    (over 50 MB, the 65th clip, not decodable audio, no room before 30 minutes); a menu or
    picker whose code cannot load is an error toast, and the next `+` tries again (`an audio
lane’s + whose picker or menu cannot load says so and closes`, `dialog-load-failure.test.ts`).
  - Music: the background music picker in its clip mode (`onclip`): the same library,
    preview, upload, trim, fades, volume and loop; Apply adds the trimmed, faded MP3 as a
    Music clip with the library piece's id. **A music clip ends with the video** (owner
    decision 2026-11-14, V-N5; until then a looped piece played at least once, so a 273 s
    piece made a 5 s video's timeline 21 888 px wide): a looped piece fills the video from
    the playhead to its end, repeating as needed; a piece longer than that room, looped or
    not, is cut at the video's end; one not looped and shorter plays once. A clip cut at the
    end fades out over its last second (`MUSIC_END_FADE`, 1000 ms, at most half the clip; a
    longer fade chosen in the picker stays). With the playhead at the video's end there is
    no room: the piece is added whole, as before. A Music clip added by an audio file from
    elsewhere (One place for sound) is cut the same way. It opens with nothing chosen,
    even on a page with background music: the lane adds a clip, it does not edit the page's
    music.
  - **Music follows the video's end** (V-N5). A Music clip that ended with the video (its
    end at or past the video's end) keeps ending with it when the video's length changes
    (a scene's length, a scene added, deleted, duplicated or hidden, a template), in the
    same undo step (`followVideoEnd` in `video/model.ts`, run by the store on every change
    of a video): a looped clip grows or shrinks to the new end; one not looped is cut at a
    shorter end and its fade out kept within it, and never grows by itself (its source's
    length is not known; its end edge lengthens it). Clips on the other lanes, and Music
    clips that end before the video does, keep their times. The rows' part after the last
    scene is dimmed (it is not exported), and the tracks reach only as far as the video,
    its last clip or caption, so a clip past the end still shows dimmed.
    Acceptance (`video/clips.test.ts`, `video/model.test.ts`): `a music clip ends with the
video, with a short fade out`, `music that ended with the video follows it when the
video gets longer or shorter`, `other clips keep their times when the video's length
changes`; (`components/video/Timeline.test.ts`) `the tracks after the last scene are
dimmed`.
  - Sound effects: a popover of the common built-in sounds and the document's own
    (sound-effects.md, Menus), sorted in the UI language, then Sound library…, a ▶ per row (`previewSound`); a click adds the sound's clip as long as
    the sound; a loop sound (sound-effects.md, SFX1) is a looped clip, so lengthening it
    repeats it. Upload audio adds the file as it is (any lane, as the file's audio type).
  - Voice: Record asks for the microphone (only then), counts 3, 2, 1, then records with
    MediaRecorder (WebM/Opus, else MP4) with a level meter and the elapsed time. The
    browser's voice processing (echo cancellation, noise suppression, automatic gain) stays
    on, as this lane is for speech and has no cleaning tools of its own; an instrument is
    recorded in Audio, which turns it off (audio.md, Record). The
    timeline is told `onRecordStart(at)` when the recording starts (after the count-in, so
    the take and the muted preview start together at the playhead) and `onRecordStop()`;
    the timeline then plays the preview from there with `timeline.play({ muted: true })`
    (no clips, effect sounds or media sound) and pauses it.
    Stop (or Esc, or the microphone disappearing: `a microphone that disappears ends the
recording and adds the take`) adds the take at the playhead, named "Voice recording"; a denied
    permission, no microphone or an empty take is said inline. While recording, a click
    outside does not close the popover. A take the lane refuses (over 50 MB) says why and is
    offered as a file of its own bytes ("Voice recording.webm"; `a recording over 50 MB says so and
is offered as a file`). When the save is cancelled or fails, a dialog offers **Save** again beside
    **Delete**; closing the dialog drops the take too (`a refused recording is offered again after
Cancel or a failed save, until it is deleted`). A screen recording the design cannot take is offered the same way
    (`a recording too large for the design is offered as a file, and the tab is busy until
then`). From the count-in's end until the take is added, offered or dropped the tab is busy
    (shell.md, Long actions; `the tab is busy while a take records, until it is added or dropped`).
  - Voice: **Generate narration from text…** (below Upload audio, `data-voice-narration`;
    docs/spec/tts.md, 7) closes the popover and opens the speech dialog
    (`@gladoffice/tts-ui`, loaded only on this click, as is `@gladoffice/tts`). Its
    result becomes one Voice clip at the playhead (named after the text's first words,
    a WAV data URL) and word-timed captions for the clip's span. When captions already
    overlap that span, a confirmation asks first (Cancel, Replace); Cancel adds nothing.
    Clip and captions are one undo step. A refusal (the 30-minute end, over 50 MB) is
    said in a toast. Pure part: `video/narration.ts` `addNarration`.
- **Right-to-left interface:** the rows and their names stay left to right, as time runs; the
  popovers opened from them follow the interface. Test (`e2e/web/rtl-time.spec.ts`):
  `the video timeline keeps its playhead and scene span at their times in the Arabic interface`.
- **Playhead and preview:** a click or drag on the ruler moves the playhead; the canvas
  area shows the frame at that time on a preview stage over the editing canvas (the show's
  renderer and the player's `seek`, the same frames the export draws, except that an empty
  slot keeps its icon and label: section 11, Slots); Play plays from
  there with sound (Web Audio, clips scheduled from the playhead) through every following
  scene to the end of the video and stops there, the audio lanes and captions running on
  across the scene changes; there is no Play for one scene alone (owner request,
  2026-11-18). A template that replaces the whole video (the template library or the agent's
  `apply_template`) puts the playhead back at the start and shows the editing canvas
  (owner request, 2026-11-21). Esc, a click on the stage or any edit returns to the editing canvas, which
  always shows the scene's whole layout. An edit is a change the user makes (it stamps
  `updatedAt`; an undo or redo counts); what the editing canvas writes as it shows the
  next scene under the stage (a text box's measured height, a picture's natural aspect,
  calculated results: no undo step) is not, so it never stops the playback (before, a
  real video stopped at the first scene change). Nor is a template's music that joins the
  document once the whole piece is rendered (1): the playback, which has been playing it from
  its stream, runs on. Reduced motion does not stop a preview
  the user started. Acceptance (`components/video/Timeline-transport.test.ts`): `Play goes
on into the next scene while the canvas measures it, and an edit stops it`;
  (`components/video/Timeline-late-music.test.ts`): `music that joins the document while the
video plays leaves it playing`; E2E
  (`e2e/web/video-timeline.spec.ts`): `Play and Play full screen run on through scenes
with text to the end of the video`.
- **Retiming is pure** (`video/retime.ts`): the timeline shows each automatic step's
  absolute start (its `at`, else the chain of `delay`s, motion/principles.md 1.9) and writing a new
  start or duration for one step rewrites `order` and `delay`s so every other step keeps
  its absolute start, and writes `at` on the scene's automatic steps (`toAbsolute`, 1:
  the moved one at its new start, never before its element's start, every other at the
  start it had), so no other step moves whatever followed the moved one. Snapping (on by default; the choice is remembered in this
  browser as the panel's fold and zoom are, `localStorage['gladoffice.video.timelineSnap']`, so a
  blocked storage keeps it for the visit: `components/video/state.test.ts` `the snapping
choice is kept in this browser`): to the playhead, to other bars' edges, to
  scene ends, to 100 ms. Every drag is one undo step.
- **Keyboard:** rows and clips are focusable; arrow keys move the selected bar by 100 ms
  (Shift 1 s), Alt+arrows trim; Home/End move the playhead; all controls have labels. The
  ruler is a focusable slider (a press on it focuses it): arrows move the playhead 100 ms
  (Shift 1 s), Home and End to the start and the end. A
  bar, clip, caption or scene pressed with the pointer (or its edge) takes the focus, so
  Delete and the arrow keys act on it and not on the canvas selection; Space still plays
  after such a press (only a block reached with the keyboard takes Space itself).
- **The time while dragging** (owner decision 2026-11-14, V-N4): while the playhead, a
  bar, an edge, an effect segment, a clip, a caption cue or a scene edge is dragged, a
  small label beside the pointer shows the time it sets, on the video's clock as the
  transport clock writes it (`0:03.2`): the playhead's time; a moved bar's, clip's or
  cue's start; a dragged edge's or segment edge's own time; a scene edge's end. It goes
  when the pointer is released. One label for every drag (`drag.ts`: a `move` that returns
  a time shows it; `timeline.dragTime`, drawn by the panel). Acceptance
  (`components/video/drag.test.ts`, `Timeline.test.ts`): `a drag shows the time it sets
beside the pointer until it is released`, `the panel draws the drag time beside the
pointer`.
- **Beat grid** (owner decision 2026-11-14, pro-motion item 5). A video whose Music lane
  holds a clip with a tempo shows beat and bar marks on the ruler and behind the tracks,
  and snapping takes beats as targets, so cuts land on the beat without arithmetic.
  - **Tempo:** `AudioClip.bpm` (20–300) and `AudioClip.beatsPerBar` (1–16), written when a
    library piece is added (the music library catalogue's `bpm` and the numerator of its
    `meter`; a template's music gets them the same way). A clip with a `piece` and no `bpm`
    (files made before) is looked up in the catalogue when the timeline opens; the
    catalogue is loaded only then, and only for such a clip. An uploaded or recorded clip
    has no tempo, unless Photos and music to video heard one ([photo-film.md](photo-film.md)). The grid follows the earliest-starting Music clip with a tempo: beat 0 is
    where its piece starts (`start − offset − pieceStart`), so a trimmed piece keeps its
    beats: a beat `b` ms into the piece plays at `start + (b − offset − pieceStart)`.
    `AudioClip.pieceStart` (ms, absent 0) is where the clip's `src` begins in the piece:
    the music picker renders a piece from its start trim, and writes that trim here (the
    timeline's own start trim moves `offset` instead); an invalid one is dropped. A clip
    played faster or slower takes its beats along: `bpm × rate`, both trims over `rate`. Beats
    run across the whole video at `60000 / bpm` ms, a bar every `beatsPerBar` beats.
  - **Marks:** a bar mark is a full-height line in the ruler and a faint line behind the
    rows; a beat mark is a short tick in the ruler only. Marks closer than 6 px are left
    out (beats first, then bars), so a zoomed-out timeline stays clean. Colours are theme
    tokens; the marks never take a pointer event.
  - **Control:** a "Beat grid" toggle in the transport bar, next to snapping, shown only
    when the video has a tempo (`aria-pressed`, a pointer cursor; on by default; the
    choice is remembered in `localStorage` as the panel's fold and zoom are). With the grid
    on and snapping on, every beat is a snap target for bars, edges, effect segments,
    keyframes, clips, caption cues and scene edges, beside the existing targets: every drag
    takes them from `timeline.beatSnaps(sceneStart)` (`components/video/state.svelte.ts`,
    on the clock of the scene starting there; none when the grid, snapping or the tempo is
    missing).
  - **Helpers** (`video/beats.ts`, pure, used by the timeline, the AI ops and the template
    tools): `beatGrid(doc, lookup?)` (the grid or null; `lookup` gives the tempo of a piece
    looked up in the catalogue), `beatsToMs(grid, beats)`, `msToBeats(grid, ms)`,
    `beatTimes(grid, from, to)` (each beat with its number and whether it starts a bar,
    whole ms), `nearestBeat(grid, ms)`, `beatTargets(grid, from, to, sceneStart)` (snap
    targets on a scene's clock) and `rulerMarks(grid, from, to, pxPerSecond)` (the marks
    left after the 6 px rule). `tempoOf(entry)` turns a catalogue entry into a clip's
    tempo. The catalogue lookup is `video/piece-tempo.ts` (`piecesWithoutTempo(doc)`,
    `loadPieceTempos(ids)`), which loads the catalogue only when called; the lane's `+`
    looks a piece's tempo up the same way before it adds the clip
    (`components/video/addClip.ts`).
  - **Files and the AI:** the `.glad` parser keeps a valid `bpm` and `beatsPerBar` and drops
    an invalid one, keeping the clip; the CLI and the in-app agent write them for a piece
    added by `addAudioClip` or a template's music; `design read` shows the grid as
    `video.beats: { bpm, beatsPerBar, firstBeat }` (beat n at `firstBeat + n × 60000 / bpm`
    ms on the video's clock). The template tools import `templateBeatGrid` and `beatsToMs`
    from `packages/templates/tools/lib/beats.mjs`.
    Acceptance (`video/beats.test.ts`, `components/video/Timeline.test.ts`): `a library piece
added as music keeps its tempo and bar length`, `the grid starts where the music's source
starts`, `a piece trimmed at its start keeps its beats`, `beatsToMs and msToBeats invert each other`, `a bar snaps to the nearest beat
when the grid and snapping are on`, `marks closer than 6 px are left out`, `the Beat grid
toggle shows only when the video has a tempo`, `an uploaded clip gives no grid`.
- **Keyframe lane** (owner decision 2026-11-14, pro-motion). The keyframes of an element's
  Custom motion steps (`keyframes`, section 5) show on its row, and are edited there.
  - **Diamonds:** each keyframe is a diamond on its step's segment, at
    `segment start + offset × duration` on the scene's clock (10 px drawn, a 16 px hit
    area; on touch 24 px), centred on the bar's height. A step's segment keeps its look;
    the diamonds sit on it. The selected keyframe is filled with the video accent, the
    others are outlined; a pointer cursor; the time label while dragging as for every drag.
  - **Add at the playhead:** "Add keyframe" (a diamond-plus icon button in the selected
    row's name column, labelled with its name) adds a keyframe at the playhead holding the values the step shows
    there, so the motion does not change until the user edits it. It goes into the
    element's Custom motion step that covers the playhead; else into the nearest one, whose
    span grows to reach the playhead; else a new Custom motion step is made (`trigger:
'auto'`, `at` the playhead, 1000 ms long or to the element's end if shorter, one
    keyframe at offset 0 with the element at rest). The new keyframe is selected.
  - **Retime:** dragging a diamond moves its keyframe (snapping as other drags do, the
    beat grid included); arrow keys on a focused diamond move it 100 ms (Shift 1 s). A
    keyframe moved past its step's start or end grows the step (`at` and `duration`)
    and rewrites the other keyframes' offsets so their times on the scene clock stay. A
    keyframe never passes the scene's ends. Two keyframes may share a time (the later in
    the list wins from there, as section 5 says).
  - **Edit:** a click (or Enter on a focused diamond) selects it and opens a small popover
    beside it with its time (the scene clock, `0:03.2`), X, Y (px), Scale (%), Rotation
    (°), Opacity (%), Blur (px), Skew X and Skew Y (°), Clip (top, right, bottom, left, %)
    and Easing (the named easings of the Animate panel, plus Linear). A field left empty
    is a property the keyframe leaves out (interpolated, section 5); each field shows the
    value the step has there as its placeholder. Enter keeps the full precision of untouched
    values, including the other sides of a clip. Retyping a rounded value commits it for
    that field alone. Esc or a click outside closes it (Esc gives
    the diamond its focus back). The click also selects the keyframe's element, as a
    segment's click does, but leaves the side panel as it is: the popover is the editor here,
    and the Animate panel does not open over it.
  - **Delete:** Delete or Backspace on a focused diamond, or Delete keyframe in the
    popover, removes it; removing a step's last keyframe removes the step.
  - **Undo:** every add, drag, field change (on commit) and delete is one undo step, through
    `editor.mapDocument` (a drag between `beginGesture`/`endGesture`), as other timeline edits.
  - **Keyboard and screen readers:** the diamonds of a row are one tab stop (roving
    `tabindex`, Left/Right with Alt move between them, so plain arrows can move one), each
    a button named "Keyframe at 0:03.2" with `aria-pressed` for the selected one.
  - **Pure model** (`video/keyframe-lane.ts`): `laneKeyframes(page, elementId)` (each
    keyframe with its step, index and time on the scene clock; a group's row shows its
    children's too, as its segments), `addKeyframeAt`, `moveKeyframe`, `setKeyframe`,
    `removeKeyframe`, all returning a new page (and the edited keyframe's new index), and
    `stepValuesAt` (every property's value at a time, for the placeholders); the values
    shown come from the effect's own sampler (`keyframesAt`). The editor's undoable edits
    are in `video/ops.ts`. A step's start is where the timeline draws its segment
    (`autoSteps`); its offsets map to time linearly. A keyframe added inside a segment
    whose easing is not linear keeps the frame at its time exactly, the curve around it
    approximately. A step that grows keeps its frames: a keyframe holding the old end's (or
    start's) frame is added there first when none does. A step grows earlier through
    `retime` (every automatic step takes its start as `at`), never before its element's
    start; it grows later by its duration alone. A new step is last in the order with
    `at`; a removed step that a chained step followed makes the page's steps absolute
    first. So no other step moves.
  - **Look:** as the timeline's: theme tokens, the video accent for the selected diamond,
    plain component CSS (no utility classes).
    Acceptance (`video/keyframe-lane.test.ts`, `components/video/ElementRows.test.ts`, E2E
    `e2e/web/video-keyframes.spec.ts`): `a Custom motion step shows a diamond per keyframe at
its time`, `adding a keyframe at the playhead keeps the motion unchanged`, `adding a
keyframe with no Custom motion step makes one at the playhead`, `a keyframe dragged past
its step's end grows the step and keeps the other keyframes' times`, `editing a
keyframe's values and easing changes the frame at that time`, `deleting the last
keyframe removes the step`, `each keyframe edit is one undo step` (E2E), `the diamonds
are reachable and movable with the keyboard` (E2E).
- **Look:** theme tokens, the video kind accent for the playhead and selected bars, a
  pointer cursor on bars, clips and buttons, `ew-resize` on edges.
- **Hit areas** (usability review, 2026-11-13): element rows 32 px with 24 px bars; trim
  edges 10 px (an element bar's reach 4 px past it), an effect segment the bar's full
  height and at least 12 px wide, its duration edge 8 px, the scene's length edge 10 px,
  the transition wedge 16 px; in the clip popover, the clip fields and the 3D turn speed,
  number fields and the speed menu 28 px high, sliders 24 px, a checkbox's row 28 px. On
  touch (`pointer: coarse`, one block in `Timeline.svelte`): buttons and rows 44 px, edges
  16 px, scene blocks 44 px high; a video's empty scene leaves out its keyboard hints.
  A phone (2026-11-13, usability check of 390 px): the transport row wraps onto a second
  line rather than run past the screen, the clock stays on one line, and under 480 px the
  scene length field shows its unit ("s") in place of "Scene length (s)", which stays its
  name for screen readers; so every transport control, Split and Fit timeline included,
  is on screen at 390 px and the page is no wider than the window (E2E
  `e2e/web/video-phone.spec.ts` `every transport control is on screen on a 390 px
phone`). The page toolbar above the canvas scrolls sideways, as in every kind. Not done: an icon-only name
  column on narrow screens (the column's width is the timeline's clock origin).
- **Phone layout** (owner decision 2026-11-14, V-N11; at 390 px the frame was 171 × 96 px).
  On a phone (the editor's narrow layout, under 640 px, where the panels already open as a
  sheet from the tabs at the bottom) the canvas keeps the height: the timeline shows only
  its transport bar, and its tracks open as a sheet over the lower part of the canvas
  (Show timeline, the transport's last button; Hide timeline closes it), at most 60 % of
  the window high and no drag handle. Each phone visit starts with the sheet closed,
  apart from the fold kept for a wider window (`timeline.collapsed`). With the sheet
  closed the frame takes the canvas's width less the preview margin (342 px of 390), and
  Play shows the same frame. Everything in the sheet works as in the panel. Acceptance
  (`components/video/Timeline.test.ts` `on a phone the timeline starts folded and opens as
a sheet over the canvas`; E2E `e2e/web/video-phone.spec.ts` `on a 390 px phone the frame
takes most of the width`).

- **As built** (`components/video/`, `video/retime.ts`, `rows.ts`, `ops.ts`,
  `preview-audio.ts`): the ruler is the video's clock; the selected scene's rows sit at
  its start on it, and while previewing the canvas follows the scene under the playhead.
  The strip shows the scenes that play (hidden ones are not on the clock; the pages bar
  under the timeline still holds every scene and its menu). Loops are not retimed: a
  drag on a loop's segment moves the bar it covers, a click opens it. A segment's right edge sets its duration. Edits go through
  `editor.mapDocument`, a drag between `beginGesture`/`endGesture`. Until the lanes'
  pickers arrive, `+` on any lane uploads an audio file (`onAddClip`, one hook). The
  preview plays the plan's timelines (`planVideo`, `videoAt`), the clips from the
  playhead with a gain node each, and effect and transition sounds through the show's
  sound player.

Acceptance (`video/retime.test.ts`, `video/rows.test.ts`, E2E `e2e/web/video-timeline.spec.ts`):
`retiming one step keeps every other step's start`, `retiming a step in a video writes its at and moves no other step`, `an effect segment is drawn within its
element's bar`, `a loop's segment sits in the bar and drags the bar`
(`components/video/ElementRows.test.ts`), `a step dragged past another swaps
their order`, `a bar snaps to the playhead, to edges and to 100 ms`, `rows list the scene's
elements front first with their effects' times`, `dragging a time bar's edge trims the
element` (E2E), `dragging a scene's edge sets its length` (E2E), `the playhead shows the
frame the export draws` (E2E), `Play plays the scenes with their sound and stops at the
end` (E2E), `the time shows beside the pointer while a bar is dragged` (E2E, which also
checks that one drag is one undo step), `the timeline is not loaded in a design`
(E2E).
Audio rows (`video/clips.test.ts`, `components/video/audio/AddClipMenu.test.ts`, E2E
`e2e/web/video-audio.spec.ts`): `an upload or a recording is a clip at the playhead as long
as its audio`, `a clip over 50 MB or not audio is refused with a reason`, `a video takes more than 64
clips`,
`a clip never runs past the 30-minute limit`, `a library piece keeps its id, volume and
loop; a looped piece fills the video`, `a music clip ends with the video, with a short fade
out`, `a built-in sound added on the Sound effects lane is
a clip at the playhead` (unit and E2E), `the Music lane opens the music picker with nothing
selected` (unit), `an uploaded file becomes a Music clip` (E2E),
`Record asks for the microphone only when pressed` (unit and E2E).
Keyboard (`components/video/drag.test.ts`, `Timeline.test.ts`): `a pressed clip or caption
takes the keyboard focus, from its block or its edge`, `the ruler takes the focus on a press
and moves the playhead with arrows, Home and End`.

## 4. Sound in the preview and in the export

This also closes TODO.md "Video export with an audio track and sound effects" for decks
and designs.

- **One list of sounds** (`export/video/audio-plan.ts`, pure): from the video plan, every
  sound with its time on the video's clock: effect sounds at their steps' starts,
  transition sounds at their pages' starts, a page's background music from the page's
  start to its end (its volume, loop), media elements with a Play command (video and
  audio clips' sound; Pause and Stop as in the show), and a video document's audio clips.
  In a video document an element outside its time (its own, else its group's) makes no
  sound: its effect sounds are planned only inside it, its media only while it shows.
  The HyperFrames export takes its sounds from this list too (`export/hyperframes/
sounds.ts`), a video element's own sound staying on its clip.
- **Mix**: each source read once (`export/video/audio-read.ts`): decoded with
  `decodeAudioData`, built-in sounds rendered by `@gladoffice/music-core/sfx`, synthesized
  clips (section 1) by `@gladoffice/audio-core/sound-clip` (each distinct sound once), at 48 kHz
  stereo (resampled with `@gladoffice/audio-core`; a surround sound mixed down by its `remap`,
  audio.md, Formats, so the centre channel's speech is heard as in the preview: `a 5.1 sound is
mixed down with its centre, usually the speech`, `export/video/audio-mix.test.ts`); a video
  clip's sound track that starts after its picture, which `decodeAudioData` hands over from its
  first sample, gets that time back as silence (`a clip whose sound starts after its picture
keeps that time, also when played faster`, same file); then mixed (`export/video/audio-mix.ts`):
  gains and linear fades applied, the sum soft-limited at 0 dBFS, cut at the video's end.
  The mix is pure maths that imports only types, so the encoder chunk the SVG editor's
  video export also loads (`@gladoffice/artboard/video-encoder`) carries neither the sound
  list nor the resampler, and Design's and Slides' first-open helpers stay unsplit (2,
  Budgets).
- **Ducking** (video gaps item 8, 2026-11-18; on by default since the owner decision of
  2026-11-28). A music clip ducks under the voice unless it says otherwise: with no `duck`
  it dips by the defaults (12 dB, attack 150 ms, release 400 ms), `duck: false` never dips,
  and `duck {amount, attack, release}` (dB 1-40, default 12; ms 0-2000, defaults 150 and 400) sets the numbers. A clip's stored `duck` is kept as it is (the reader keeps an object
  fitted to its ranges and `false`, and drops `duck` from every lane but Music); a file with
  no `duck` on a music clip now ducks, because absent never recorded a choice (the format is
  not final before Alpha, so no migration marks old files). Ducking takes a music clip's
  level down by `amount` dB while a voice clip plays: the voice clips' spans (every clip of the Voice
  lane and every scene's recorded voice, section 15, with a volume above 0) are merged where the gap between two is shorter than
  `attack + release`; over each merged span the music's gain ramps down linearly from
  `attack` ms before the voice starts (the mix knows what comes: the music is down when
  the first word is), holds, and ramps back up over `release` ms after the voice ends. One
  pure envelope (`video/duck.ts`, `duckEnvelope(clip, clips)`: points of ms on the video's
  clock and a gain factor, linear between) is applied by the export mix (`PlannedSound.
duck`, multiplied in `mixWindow`) and by the preview (a second gain node per music clip,
  scheduled with the same points). Only the music lane ducks (`duck` on another lane is
  dropped). Without a clip on the Voice lane there is nothing to duck under, so a film with
  no voice mixes as before. The Remotion project writes the envelope into the clip's volume
  (`music ducks under the voice in the project`, `export/remotion/write.test.ts`); HyperFrames
  has no volume over time, so its export names the clip as left out (`a music clip that ducks is
named, as HyperFrames cannot carry it`, `export/hyperframes/write.test.ts`).
- **Loudness** (video gaps item 8). `film.loudness` (`setFilm {loudness}`, LUFS, -24 to
  -10; absent: off; the guide recommends -14, the platforms' level) normalises the whole
  export's mix: the mix is measured (ITU-R BS.1770-4 integrated loudness, K-weighted and
  gated: `@gladoffice/audio-core`'s meter, streamed a window at a time), one gain brings
  it to the target, and the limiter's ceiling drops from full scale to -1.5 dBFS so the
  true peak stays at or under -1 dBTP; a second measuring pass corrects the gain for what
  the limiter took (`export/video/audio-master.ts`, `masterMix`: the gain folded into
  each sound's volume, the ceiling on `AudioJob.ceiling`). The soft limiter alone bends a
  hot noisy hit (a whoosh raised with the rest) into peaks between the samples well over
  0 dBTP (the trial of 2026-12-11 measured +0.4 dBTP), so a gain envelope rides in front
  of it: the true peak of each 5 ms of the measured mix (read with the 12 frames before the
  block, so a peak between two blocks counts), through audio-core's lookahead
  limiter (`limiterGains`, 100 ms release) at -2 dBTP (the rest is room for the AAC
  encoder's overshoot), one gain a block, glided between blocks (`AudioJob.envelope`); the
  soft limiter then only catches what is left (`a hot noise
burst keeps the mix's true peak at most -1 dBTP`). The envelope and the -1.5 dBFS ceiling
  hold every export's mix, with or without a loudness (`a mix without a loudness target is
held under -1 dBTP and keeps its volumes`); without one (absent) the gain is unchanged,
  and a mix that never passes -1 dBTP is not touched at all, by the envelope or the soft limiter (`a mix that never passes -1 dBTP is
exported sample for sample`; decision 2026-12-31): the blocks' peaks are the whole mix's own,
  with none invented where a block is cut out. Such a mix has no room set aside for the
  encoder: AAC can lift a noisy one by about 1 dB, still under full scale; a `film.loudness`
  keeps that room. A mix too short to have a loudness is held the same way (`a hot sound too
short for a loudness is held under -1 dBTP`).
  The preview plays without it (it is an export setting). A silent mix is left
  as it is. The passes give the page back every few seconds of sound, so progress paints
  and Cancel stops them (`measuring gives the page back between seconds of sound, and stops
on Cancel`); a Cancel pressed while the caption font loads ends the export before the
  frames start (`a Cancel while the caption font loads ends the export before a worker starts`),
  also when the font request never settles (`a Cancel ends the export while the caption font
never arrives`).
- **Per-clip rate** (video gaps, optional item). `AudioClip.rate` (0.25-4 as a media clip's, absent 1) plays
  a clip faster or slower with its pitch (the source resampled, as a media clip's rate):
  a repeated sound effect at 0.94 and 1.06 sounds like two hits, not a machine gun.
  `duration` stays ms on the video's clock and `offset` ms of the source. The export
  (`PlannedSound.rate`) and the preview (`playbackRate`) play it; the timeline's waveform
  draws the source as it is. AI: `addAudioClip`/`setAudioClip {rate}`.
- **Editor controls** (owner decision 2026-11-18). The audio clip's popover on the
  timeline (section 3, Audio rows) has Speed for every clip and Duck under voice for a
  Music clip, with Duck (dB), Attack (ms) and Release (ms) while it is on; turning it off
  stores `duck: false`, turning it on again removes `duck` (the default), and a number
  changed stores the whole `duck` with the others at their current values. `film.loudness` has no editor control: the editor has no place for the
  film's settings (grade, vignette, grain are set by the design ops only), and none is
  added for it. Acceptance (`components/video/AudioLanes.test.ts`): `the popover's Speed
sets the clip's rate and 1× removes it`, `Duck under voice is on by default, edits its
numbers and turns off as duck false and on again`, `only a Music clip shows Duck under
voice`.
- Acceptance (ducking by default, 2026-11-28; `video/duck.test.ts`, `video/model.test.ts`,
  `agent/video-ops.test.ts`): `a music clip with no duck setting ducks by the defaults`,
  `duck false never ducks and an object keeps its numbers`, `a film with no voice clip is
mixed as before`, `the reader keeps duck false on a music clip and drops it from another
lane`, `setAudioClip duck false turns ducking off and duck null returns to the default`,
  `design read shows duck false and a custom duck, and says nothing of the default`.
- Acceptance (`video/duck.test.ts`, `export/video/audio-mix.test.ts`,
  `export/video/audio-master.test.ts`, `export/video/audio-plan.test.ts`,
  `video/preview-audio.test.ts`, `agent/video-ops.test.ts`, `packages/audio-core`):
  `the music is down by amount during the voice and back after release`, `voice clips
closer than attack plus release duck as one`, `a normalised mix measures -14 LUFS and
peaks at most -1 dBTP` (also measured by ffmpeg's ebur128 where ffmpeg is installed),
  `a mix without loudness is unchanged`, `the streamed meter reads what the whole-buffer
meter reads`, `a clip at rate 2 plays its source twice as fast`, `the preview schedules
the duck and the rate`, `the audio ops set duck and rate and refuse them where they do
not fit`, `setFilm sets and resets loudness`.
- **MP4 sound is AAC** (owner decisions, 2026-11-18 and 2026-12-02): every MP4 the app
  writes carries AAC-LC (`mp4a.40.2`): the runtime's own encoder wherever it takes the
  configuration (`AudioEncoder.isConfigSupported`), else the **bundled AAC encoder**
  (below). Opus is left only where neither runs: no WebAssembly, the bundled encoder not
  loadable (offline before its file was ever fetched), or a configuration it does not take.
  This covers the video export here (`chooseAudioCodec`, for every document with sound:
  designs, decks, video documents) and the Video viewer's Save As MP4 (viewers.md, Video ›
  Save As: Opus sound is re-encoded as AAC; its MediaRecorder fallback, which has no
  bundled encoder, asks `video/mp4;codecs=avc1,mp4a.40.2` before
  `video/mp4;codecs=avc1,opus`). The Audio and Music editors' M4A is AAC only and is offered
  wherever the browser's or the bundled encoder writes it; Ogg Opus is their Opus format.
  The MP4 Opus notice (`opus-sound`, fix/linux-desktop-media) therefore shows only on those
  rare paths. The CLI's MP4 export runs the same code in a local Chrome; its M4A sound files are the
  bundled AAC encoder's (`audio render`, `music render`).
  Runtimes: Chrome and Edge (Windows, macOS) and Safari encode AAC themselves; Firefox and
  Chromium builds without proprietary codecs (Playwright's Chromium on Linux, so every MP4
  our Linux E2E writes) have no AAC encoder and use the bundled one. The desktop app
  (Electron, [desktop-electron.md](desktop-electron.md#video-codecs)) is Chromium on every
  system: it encodes H.264 itself, on Linux too (its software encoder, step 1 probe,
  2026-12-10), and has no AAC encoder on Linux, so there the sound is the bundled
  encoder's AAC. The desktop app carries the bundled encoder's file in the app, as every
  file of the web build (no download). No code differs per shell: the same probe decides.
  **The sound goes to the encoder one codec frame at a time** (1,024 samples for AAC, 960
  for Opus; `soundChunks`). WebKitGTK's `AudioEncoder` (the former Tauri app's) stamps every packet with the
  timestamp of the sample it came from, so a second of sound handed over at once gave about
  47 AAC packets with the same time: their decode times went backwards in the MP4 and
  `tools/verify-mp4.mjs` failed its full decode (the built Alpha .deb with plugins-bad,
  2026-12-09; the 2026-12-02 probe's MP4s too). One frame per sample keeps the times
  rising everywhere. Acceptance: `the sound goes to the encoder one codec frame at a time`
  (`encoder.test.ts`).
  Where an MP4's sound is still Opus (the rare paths above), the export notice says so (owner decision, 2026-12-02): "The
  sound is Opus because this browser cannot encode AAC; some players and apps may not play
  it." (note `opus-sound`), on every path that writes an MP4: the Export dialog, Batch
  convert (the workspace control's `exportAs` returns the dialog's notice in `notices`) and
  the Video viewer's Save As MP4 (its WebCodecs and MediaRecorder routes, notice
  `opusSound`, when the file has sound).
  `tools/verify-mp4.mjs` (branch
  feat/motion-guide-research) requires AAC by default and takes `--audio-codec opus` for
  files made where AAC is not encoded.
- **The bundled AAC encoder** (owner decision, 2026-12-02; the one exception to "no
  encoder is bundled"): fdk-aac-free 2.0.3, Fedora's tree of the Fraunhofer FDK AAC library
  with HE-AAC removed, unmodified; encoder only, AAC-LC only, built to a standalone
  WebAssembly file by `tools/aac-wasm/` (wasi-sdk 34, `-Oz`, no Emscripten runtime; about
  290 KB, 135 KB Brotli) as `packages/audio-core/src/encoders/fdk_aac.wasm`.
  `@gladoffice/audio-core/encoders/aac-fallback` registers it with Mediabunny as a custom
  audio encoder (`registerAacFallback`) only for the configurations the browser's
  `AudioEncoder` refuses, rate, channel count and bitrate together, since Mediabunny prefers
  a registered encoder: 44.1 and 48 kHz, mono and stereo, at the bitrate the export writes
  (`AAC_BITRATE`, 192 kbit/s: the M4A export asks it outright, and Mediabunny's high quality,
  which the video export and the Video viewer's conversion use, is that bitrate for AAC); a
  bitrate the browser's encoder takes stays the browser's. Other rates are resampled first by
  the callers (the Audio and Music editors) or, in the Video viewer, keep the source's Opus.
  Whether AAC can be written is decided by `aacWritable`
  (`@gladoffice/audio-core/encoders/aac-choice`, which imports nothing): the browser's
  encoder first; only where it refuses is `aac-fallback` imported and the `.wasm` loaded, and
  a failed import or load (offline before it was ever fetched) answers no, so the export or
  Save As goes on with Opus instead of failing. A rate or channel count the bundled encoder
  does not write (more than two channels, a rate other than 44.1 or 48 kHz) is the browser's
  alone, so `aacWritable` answers no there without loading it, and the sound is never mixed
  down or resampled to become AAC. The video export asks again in the context that encodes
  (`readySoundCodec`, often its Worker) and loads nothing there where the browser's encoder
  takes AAC; where the encoder's code cannot load there (offline before it was ever fetched)
  the sound is Opus (the notice `opus-sound`), else the video has none (`no-sound`), never a
  failed export; Opus that context does not encode is no sound too. The Video viewer asks for a sound track it re-encodes as AAC, and readies the
  encoder for an AAC track it keeps, which the writer re-encodes where it cannot copy it
  (`mp4Audio`, viewers.md, Video › Save As: an Opus track the browser cannot decode is copied
  as Opus, never dropped). Settings: constant
  bitrate, the afterburner always on (7 to 14 dB less noise below 2 kHz for about 2.5 times
  the time; about 4 times real time on a busy machine). Timing: 1,024 samples an access unit
  and 1,600 samples of encoder priming, so unit k starts at (k·1024 − 1600)/rate s;
  Mediabunny writes the edit list that hides the priming, and the last units' durations are
  cut at the last input sample, so the track lasts exactly as long as the input (FFmpeg's
  command line decodes the last unit whole, browsers honour the edit list). Sound whose first
  sample comes after zero is preceded by up to a second of silence (Mediabunny's edit list
  either delays the media or cuts its start, not both): within a second of zero the silence
  starts at zero and the edit list cuts the 1,600 samples of priming; later, the priming
  decodes from that silence, well before the sound's onset, and the rest of the lead is the
  edit list's empty start, so a long lead is never encoded and a cancel never waits for it.
  Where it runs: in place inside a Worker (the video export's, the Audio editor's
  encode Worker, Music's encode Worker) and in Node; on a page (the Video viewer's Save As, a
  video export without OffscreenCanvas) in a Worker of its own (`aac-worker.ts`), which falls
  back to in place where no Worker starts (the CLI's headless page). Cancel terminates that
  Worker or the Worker it runs in, also while it is still starting; closing the Video viewer
  cancels its conversion. Loading: on use only (quality.md, Budgets), never in a first open
  and in no editor's prefetch list; the full offline copy keeps it (shell.md, Install:
  `aacCode` in `apps/web/config/offline-plan.ts`: the page chunks and the Workers' own chunks
  that hold the encoder or an M4A writer, by their modules, with what they import statically,
  what an M4A writer loads on use (Music's Mediabunny muxer, the Audio editor's encoder), and
  the `.wasm`). The CLI ships the `.wasm` and its licence
  beside its bundle and serves it to its headless page. Licence: the Fraunhofer FDK AAC
  licence, its full text in `tools/aac-wasm/LICENSE-FDK-AAC.txt` and in
  `licenses/THIRD-PARTY-NOTICES.txt`, which NOTICE.md names and points to; the source is offered
  (NOTICE.md, tools/aac-wasm/README.md); Fraunhofer's name is not used to promote GladOffice; no
  fee is charged. Acceptance (`packages/audio-core/tests/aac-fallback.test.ts`): `the bundled
encoder writes AAC-LC with a 1,600-sample priming`, `the last access units are cut at the last
real sample`, `registers nothing where the browser encodes AAC`, `offline before the encoder
was ever loaded, AAC is not offered`, `writes an MP4 with AAC-LC where the browser has no AAC
encoder`, `is probed and registered at the bitrate the export writes`, `audio that starts
after zero keeps its 1,600 priming samples hidden`, `a cancelled MP4 frees the encoder`, `the
bundled encoder runs in its own Worker and writes the same packets`, `cancelling while the
Worker starts terminates it`, `a page whose Worker cannot start encodes in place`, `FFmpeg
decodes the M4A to the input length and tone`; (`aac-choice.test.ts`) `the bundled encoder is
loaded only where the browser encoder refuses, and a failed load answers no`, `every AAC the
app writes is 192 kbit/s: Mediabunny's high quality is that bitrate`; `MP4 sound is AAC with
the bundled encoder where the browser has none` and `the export loads the bundled AAC encoder
only where the browser refuses AAC` (`export/video/encoder-probe.test.ts`); `the full web app
keeps the bundled AAC encoder: its code, its Worker and its WebAssembly`
  (`apps/web/tests/offline-plan.test.ts`); E2E: the M4A, deck MP4 and Video viewer tests refuse
  AAC in the page and in its Workers (`e2e/web/helpers/without-native-aac.ts`) and check that
  the bundled encoder's `.wasm` was fetched, and the M4A and deck tests that the Worker which
  wrote the sound refused AAC itself. Round 2 (`aac-choice.test.ts`): `a rate or channel count
the bundled encoder does not take answers no without loading it`; (`aac-fallback.test.ts`)
  `audio that starts long after zero is preceded by at most a second of silence`;
  (`export/video/encoder-probe.test.ts`) `an encoding context that cannot load the bundled AAC
encoder writes Opus, else no sound`. The browser's own encoder, which our Chromium lacks
  (`export/video/native-aac.test.ts`, with stand-in WebCodecs encoders around the real sink and
  MP4 writer): `an MP4's sound is written by the browser's own AAC encoder, whole and in order`.
  No test proves a real encoder's priming or its sound.
- **Encode:** Mediabunny's audio source with the browser's WebCodecs `AudioEncoder`, else
  the bundled AAC encoder: AAC in MP4, else Opus (MP4 or WebM). No other encoder is
  bundled (no LGPL AAC or MP3 package). Where no audio codec can be encoded,
  the video is written without sound and the notice says so. The MediaRecorder fallback
  and the animated images (GIF, APNG, WebP: editors.md, Video and animated GIF export)
  have no sound; the notice says so. The Export dialog has **Sound** (on by
  default when the document has any sound).
- **Pages:** choosing Video or GIF in a video document's Export dialog picks all its scenes
  (All); Current page then exports only the scene on screen
  (`components/dialogs/ExportDialog.test.ts`).
- **The Export dialog in a video document** opens on Video with all its scenes chosen (a
  format the user picks stays theirs for the dialog's life). It has no "Seconds per page"
  (each scene has its own length). In every kind, the progress row, the Export button and
  a failure line sit in the dialog's fixed footer under the options, so they stay in view
  however many options a format shows.
- **For developers** (owner decision 2026-11-14, V-N8): the formats a first-time user
  cannot judge, HyperFrames (HTML) and the Remotion project, sit apart at the end of the
  format list under a "For developers" heading, after PNG, JPG, PDF, Video, GIF, HTML,
  SVG and the project file. Likewise Uploads' "Import HyperFrames composition" sits at the
  end of the Uploads panel under the same heading. Acceptance
  (`components/dialogs/ExportDialog.test.ts` `HyperFrames and Remotion sit under For
developers at the end of the formats`, `components/panels/UploadsPanel.test.ts` `Import
HyperFrames composition sits under For developers`).
- **Closing does not cancel an export** (shell.md, Closing never cancels silently):
  while a video or GIF is being made, Escape, ✕ and a click beside the dialog are
  ignored; the progress row's Cancel is the one way to stop it, and a toast then says
  "Export cancelled".
- A sound that cannot be decoded is skipped and named in the notice.
- **One note per line.** The export notice ("Exported." and its notes) puts each note on a
  line of its own, so a note that ends in a list of names ("Some sounds could not be read and
  are left out: …") or in Cisco's credit never runs into the next; the editors' toast and the
  shell's notice keep the line breaks (desktop trial build, 2026-12-09). Test: `each note of
the export notice is a line of its own` (`components/dialogs/export-formats.test.ts`).
- **Colour of the MP4** (video gaps, 2026-11-18): the encoder gets each frame as
  limited-range BT.709 I420 (luma 16-235, chroma 16-240; tagged primaries, transfer and
  matrix BT.709, `fullRange: false`), converted from the canvas's pixels in the worker or on
  the page where the frames are drawn (`export/video/i420.ts`, `rgbaToI420`), not as the
  canvas itself: Chrome writes a canvas's frames as full-range sRGB (`yuvj420p`), which some
  players and platforms show with the wrong contrast and the MP4 delivery check refuses.
  Every MP4 and WebM is `yuv420p`, the app's Save As MP4 and the CLI's alike
  (`export/video/i420.test.ts`: `maps known colours to limited-range BT.709 (white 235, black
16)`, `averages each 2 × 2 block for the chroma and keeps every pixel in the luma`, `takes an
odd size, its edge chroma from the pixels it has`; `packages/cli/tests/video-export.test.ts`
  with verify-mp4's `one H.264 yuv420p video stream`).
- **No export time in the MP4** (docs/format/README.md, Common metadata, no saved times):
  the creation and modification times of `mvhd`, `tkhd` and `mdhd`, which Mediabunny sets
  to the clock and has no option for, are set to 0 ("unspecified") after muxing
  (`@gladoffice/audio-core/encoders/mp4-times`), so the same frames and tags give the same
  bytes at any time (`packages/audio-core/tests/mp4-times.test.ts`:
  `an MP4 muxed at two times gives the same bytes`). Every Mediabunny MP4 writer does it: this export, Music's
  M4A (`apps/music/tests/audio-m4a.test.ts`), the 3D editor's video
  (`apps/scene3d/tests/video-encode.test.ts`: `a 3D video as MP4 carries no export time`)
  and the Video viewer's Save As (`packages/viewer-video/tests/encode-copy.test.ts`); the
  Audio editor's own M4A writer (`encoders/mp4-mux.ts`) writes 0 there itself.

Export dialog (`components/dialogs/ExportDialog.test.ts`): `a video document opens Export on
Video with all its scenes`, `a design still opens Export on PNG`, `Seconds per page is
offered for a design but not in a video document`, `the Export button sits in the dialog
fixed footer`, `closing the dialog while a video exports does not cancel it`.

Acceptance (`export/video/audio-plan.test.ts`, `audio-mix.test.ts`, `encoder.test.ts`, E2E
`e2e/web/video-export.spec.ts`): `the audio plan lists effect, transition, music, media and
track sounds at their times`, `an element outside its time makes no sound in a video`, `the mix places a clip at its start with its gain and
fades`, `the mix is cut at the video's end and never clips`, `the audio codec is AAC in MP4
when supported, else Opus, else none with a notice`, `MP4 sound is AAC where the browser
encodes it, else Opus` and `MediaRecorder writes MP4 with AAC where it can, else with Opus`
(`packages/viewer-video/tests/`), `Save As offers M4A with or without the browser AAC
encoder, and Ogg Opus without it` (`apps/audio/tests/formats.test.ts`), `music m4a is offered
where the browser or the bundled encoder writes AAC` (`apps/music/tests/audio-m4a.test.ts`),
`Save As MP4 writes AAC sound, with the bundled encoder where the browser has none` (E2E,
`e2e/web/viewers-video.nightly.spec.ts`, the page's AAC encoder refused), `a deck with sound
effects exports to MP4 with an audio track of the planned length` (E2E, AAC with the page's
AAC encoder refused), `a video document's music clip is in the exported WebM` (E2E), `names a clip whose sound track cannot be decoded, not a clip
without sound` (`audio-mix.test.ts`: a video clip whose container has a sound track the
browser cannot decode is named in "Some sounds could not be read and are left out", read
with `media/probe.ts`; 2026-12-02), `an MP4 with Opus sound says so`
(`components/dialogs/export-formats.test.ts`), `the artboard exports
SVG, HTML, video, GIF and a project file without its dialog` (`mount-exports.test.ts`: the
notice comes with the file), `an MP4 whose sound stays Opus says so` and `the MediaRecorder
route says Opus sound when it records MP4 with Opus and sound`
(`packages/viewer-video/tests/plan.test.ts`).

## 5. HyperFrames

HyperFrames (HeyGen, Apache-2.0) renders HTML compositions to video: a root element with
`data-composition-id`, `data-width`, `data-height`, `data-start="0"` and `data-duration`
(seconds); timed clips with `class="clip"`, `data-start`, `data-duration`,
`data-track-index` (a number, or `clip-id`, `clip-id + s`, `clip-id - s` for "when that
clip ends"); `<video>`/`<audio>`/`<img>` clips with `data-media-start`
(`data-playback-start`), `data-volume`, `data-fade-in`, `data-fade-out`,
`data-has-audio`; animation from GSAP timelines registered on `window.__timelines`, or
from CSS animations and the Web Animations API, which its runtime seeks at the time
local to the closest `[data-start]` ancestor (CSS) or the composition (WAAPI); finite
durations and iteration counts. We copy no HyperFrames code: the format is written and
read from its public documentation, and the page credits it by name only where the
export is described (no licence text needed for a format).

- **Export** (Export dialog, video documents, decks and designs: "HyperFrames (HTML)",
  `export/hyperframes/write.ts`): one `index.html` in a zip with its media files
  (`media/…`), no remote URL and no script except the 3D viewer of a video with a moving 3D
  model (section 12):
  - the root composition with the document's size and the planned duration;
  - each scene a clip `div` (`data-start`, `data-duration`, track 0, `z-index` by order),
    its background and elements as absolutely placed HTML from the HTML export's
    renderer; an element with a time is a clip inside it;
  - motion as CSS `@keyframes` sampled from our sampler (`sampleTimeline`, motion/principles.md 1.7)
    at 30 keyframes a second for the fields CSS carries (opacity, transform, clip-path,
    filter), `animation-fill-mode: both`, delays local to the scene, finite iterations
    (a loop repeats the whole number of times that fits the scene); the root carries
    `data-no-timeline`;
  - transitions as keyframes on the two scene clips (the scene before stays for the
    transition's length);
  - audio clips, background music and effect sounds as `<audio>` clips with
    `data-volume`, `data-media-start`, fades; video elements as `<video muted>` clips, or
    `data-has-audio="true"` when their sound plays;
  - fonts as the HTML export writes them (embedded, our own files; no font request).
  - Text played by letter or by word (2027-01-01) is split as in a Remotion project (13, Motion): a
    `<span data-letter>` each, with keyframes of its own.
  - What CSS keyframes cannot carry (text by lines or in clips, generated pieces, masks drawn per
    frame, count ups, strokes drawn along their length) is exported at its end state and
    listed in the notice. Music that would duck under the voice is named in a sentence of its
    own (`a HyperFrames export names the music that no longer ducks apart from the motion`).
  - As built (`export/hyperframes/`: `write.ts` the composition, `motion.ts` the
    keyframes, `sounds.ts` the sounds, `index.ts` the DOM steps): the zip holds
    `index.html`, `media/…` and `fonts/…` (the fonts as `@font-face` rules in the page's
    `<style>`, files as the HTML export writes them). Each scene clip is also an inline
    composition (`data-composition-id="scene-n"`, `data-no-timeline`, its own size), because
    the documentation states only that times inside a composition are local to it; the
    times of an element's clip and of a video inside a scene are on the scene's clock. An
    element's clip is a full-frame `div class="clip"` wrapped round the element (the
    runtime's `.clip` rule gives clips the full frame, so the element itself is not the
    clip). Every animated element gets one `@keyframes` sampled over its clip (the scene's,
    or its own time's), 30 a second, identical runs of keyframes dropped, played as
    `animation: <name> <clip length>ms linear 0ms 1 both`; a hidden moment is `opacity: 0`.
    A By Paragraph step targets `[data-para-index]`. Sounds are `<audio>` clips of the root
    on the video's clock (lanes 2–4 by `data-track-index`): the video's audio clips, the
    pages' background music, transition and effect sounds, and audio elements from their
    Play to their Pause or Stop; a video element is muted unless it has a Play step. A loop
    on an audio clip is written as the `loop` attribute, which the documentation does not
    name. Decks and designs use 5 s for a page without its own time.
  - **Contract** (checked 2026-11-24 against HyperFrames v0.9.88, repository HEAD
    `4354b177`: `docs/reference/html-schema.mdx` and `docs/reference/lint-rules.mdx`, read
    only; we copy none of its code). A composition without script is valid, and the export
    keeps to what its lint checks (`export/hyperframes/contract.ts` for the markup pass):
    - the page is a whole document (`<!doctype html>`, `<html>`, `<body>`), with
      `<meta name="viewport" content="width=W, height=H">` at the document's size, `body`
      margin 0 and no CSS `zoom` on the page, the root or a scene;
    - the root carries `data-composition-id`, `data-start="0"`, `data-width`, `data-height`,
      an explicit `data-duration` that no clip runs past, and `data-no-timeline` (without
      it their lint reports `missing_timeline_registry`, an error that also turns off its
      layout and contrast audits, and `missing_data_no_timeline`);
    - every timed clip has a unique `id`, `data-start`, `data-duration` and `class="clip"`
      (a `<video>` and an `<audio>` an `id` and `data-start`; the runtime times media
      without `.clip`); stacking is CSS `z-index`;
    - every clip that holds markup at the top level is an inline composition with
      `data-no-timeline` (a scene, a caption cue with `data-track-kind="captions"`): their
      lint asks a top-level clip holding nested structure to be a sub-composition, and a
      `data-composition-id` without a timeline would otherwise wait out its 45 s timeout;
    - a `<video>` is never inside a timed element that is not a composition (lint
      `video_nested_in_timed_element`: the frame extractor and the visibility then
      disagree). An element's clip that holds a video is therefore an inline composition
      too (`data-composition-id` its `id`, `data-no-timeline`, the document's size), and
      the times inside it (the video's, a nested element clip's) are local to it, as times
      in a nested composition are (lint `nested_media_start_basis_ambiguous`); a video that
      starts playing before its element's clip starts its source later by as much;
    - a timed `<video>` has `muted` or `data-has-audio="true"`, never both;
    - media files are relative paths inside the zip (`media/…`, no `../`, no leading `/`);
      no media as a `data:` URL (their lint refuses base64 audio and video). Every `data:`
      URL the HTML renderer leaves in the markup (an SVG picture, which the website export
      keeps inline, a poster, a CSS `url()`) becomes a file under `media/` too;
    - fonts are `@font-face` rules pointing at files under `fonts/` (our hosted fonts are
      WOFF2; a font carried from the device keeps its own TTF or OTF file), never data URLs;
    - nothing active and nothing outside: no `<script>` (one exception, the 3D viewer
      `js/model-viewer.js` of a video with a moving 3D model, section 12), no `on…`
      attribute, no `javascript:` or `data:` address, no `<iframe>`, `<object>`, `<embed>`,
      `<base>`, `<link>` and no absolute or protocol-relative address in an attribute or a
      CSS `url()`. An embed is drawn as its placeholder card (the editor's, without its
      address), a link keeps its text and loses its address, and any other address that
      is not a file of the zip is removed.
      Their `hyperframes lint` is not run here (no
      third-party tool in the repository or CI) but by hand before a release (decision 2026-12-31;
      [RELEASE.md](../RELEASE.md), Release checks still done by hand).
      First run, 2026-12-31, HyperFrames 0.9.39, on the five fidelity samples and a video inside
      an element's time: no error and no warning in five of the six. The one with a moving 3D
      model has one error, `requestanimationframe_in_composition`, for `js/model-viewer.js`: its
      loop only redraws, and each frame takes its time from the composition's clock
      (`clockSeconds`, `model3d/site/viewer.ts`), so nothing is to be mended.
      Rendered once with the same version: a 3 s WebM clip in an element from 1 to 3 s of a 4 s
      scene. It shows, plays, sounds and ends as in our MP4 (120 frames each, the clip in
      frames 31 to 90 of both), at most one frame later. SSIM is 0.994 without the clip on the
      page and 0.942 to 0.945 with it, under the 0.985 of section 5, Fidelity: the clip is a test
      pattern, in its place to the pixel, and the two differ at its hard colour edges (a mean of
      19 to 23 of 255 there, 1.5 to 2.9 elsewhere). Acceptance (`export/hyperframes/write.test.ts`): `the page has the viewport
of the document's size and no zoom`, `the root carries the composition contract`, `every
timed clip has an id, a start, a duration and the clip class`, `a caption cue is an inline
composition on the captions track`, `a video inside an element's clip is timed inside an
inline composition`, `every timed video is muted or declares its audio`, `an SVG picture
and every data URL become files of the zip`, `the export holds nothing active and no
outside address`.
- **Import** (File › Open and drop of `.html`/`.zip` that holds a
  `[data-composition-id]` root; `export/hyperframes/read.ts`): the composition is laid
  out on a sandboxed page of the content origin where nothing of the file runs (scripts
  only by our hash, CSP `default-src 'none'` plus inline style and the file's own media as
  `data:` and `blob:` URLs; remote URLs are never loaded), and read into one scene:
  - the root's size and duration; each clip's box, time and track order;
  - text clips as text elements (font, size, weight, colour, alignment from computed
    style), `img` as pictures, `video`/`audio` as media elements or audio clips with
    their volume, media start and fades, other boxes with a background or border as
    shapes;
  - CSS animations and declarative timing on opacity and transform as a **keyframes
    effect** (below), with skew, blur and inset (2026-12-10): a `skew()`, `skewX()` or
    `skewY()` that is the transform's last function (where the player draws it, after the
    move, turn and scale) is `skewX`/`skewY`, and `skewX()` followed by `skewY()` maps only
    when one of them is 0 (their product is no single skew); a `filter` of `blur()`,
    `brightness()` and `saturate()`, each at most once (the effect's filter fields), is
    `blur` px, `brightness` and `saturate` (a number or %); a `clip-path` `inset()` of one
    to four lengths (as `margin` writes them, % or px of the box, px as % of its height or
    width) is `inset`, with `round` and one px radius `round`. A keyframe whose transform,
    filter or clip is `none`, or leaves out a field another keyframe of the rule names, has
    that field at rest (a move, turn or skew 0, `scale` 1, `blur` 0, `brightness` and `saturate` 1, `inset` 0 0 0 0, `round` 0), as CSS
    reads it. Anything else in them (a skew before another function, other filter
    functions, a radius per corner or in %, other clip shapes) is reported as before.
    Acceptance (`export/hyperframes/read.test.ts`): `skew, blur and inset keyframes import
as the keyframes effect's skew, blur and inset`, `a transform that leaves out a function another
keyframe names has it at rest there`, `brightness, saturate and a rounded inset
import as the effect's grade and radius`, `a skew the player cannot compose, other filters
and an uneven radius are reported`; a Lottie animation is left out with a note (its first frame and
    playback arrive with the SVG line's Lottie code);
  - scripts are not run: GSAP timelines, anime.js, three.js and frame adapters are not
    imported, and the report (a notice after the import) names what was left out.
  - As built (`export/hyperframes/read.ts` and `clips.ts` pure, `import.ts` the cleaning
    and the app's half of the measuring, `measure.ts` the measuring on the content origin,
    `measure-protocol.ts` the messages): the page is cleaned before it leaves the app
    (scripts, frames, `<base>`, `http-equiv` metas and `on…` attributes removed; the zip's
    own files as data URLs, a style sheet of its own inlined; any other address removed and
    counted), then measured on the content origin (below, An untrusted file) with the CSP
    above as a meta. Clip times:
    a numeric start, or `clip-id ± s` resolved to the end of that clip in the same
    composition (an unknown clip, one without a duration or a cycle: 0), local to the
    composition holding the clip; a DOM clip without a duration lasts to the end of the
    composition, an image 3 s, media their own length. The CSS animations are read from
    the computed style and the page's `@keyframes` rules, then stopped so boxes are
    measured at rest; iterations and directions are unrolled into one keyframes effect (an
    endless one as many whole runs as fit its clip, at most 64 keyframes); the steps are
    chained in time order so each starts where its clip and delay start it. An inline SVG
    becomes a picture. A container's animation plays on what it holds when that has none of
    its own. Audio clips go on the Music lane.
  - **An untrusted file** (AGENTS.md: outside content never runs on the app's origin). A
    composition from anyone is data. Its markup is parsed with `DOMParser` (which runs
    nothing) and cleaned before anything lays it out, with the lists of
    `export/hyperframes/contract.ts`: `script`, `noscript`, `template` (a declarative
    shadow root would come back to life when the frame parses the page), `iframe`, `frame`,
    `frameset`, `object`, `embed`, `portal`, `fencedframe`, `base`, `meta[http-equiv]`, an
    SVG `set` or `animate` that changes an address, every `on…` attribute, `srcset`,
    `action`, `formaction` and `ping` are removed; a link's `href` is removed; an
    `@import` rule is removed and counted; any address that is not a file of the zip
    (`http:`, `//`, `javascript:`, `blob:`, a `data:` URL other than a picture, sound,
    video or font) is removed and counted. The cleaned page never lays out on the app's
    origin: the editor frames the content origin's `measure-hyperframes` page off screen
    (architecture.md, Outside content: sandboxed `allow-scripts` only, so an opaque origin;
    its policy runs nothing but our measuring script, by hash, and loads only `data:` and
    `blob:`), and sends it `{ html, name, notes }` once the page says it is ready. The page
    takes it only from its parent and only from the app's origins, and writes the cleaned
    page as its own document (`document.open`/`write`), with the CSP `default-src 'none'`
    as the first element of its head. Nothing of the file can run: the page's own policy
    (its response header, which the written document keeps) runs scripts only by our hash
    and allows no inline handler or `javascript:` address, so a script or handler the
    cleaning missed is refused; whatever else the cleaning missed (a CSS escape inside
    `url()`, `image-set()`, a font) loads nothing either. Not a frame of the page: the page
    is sandboxed without `allow-same-origin`, and a frame inherits its sandbox, so even a
    `sandbox="allow-same-origin"` frame would get an opaque origin of its own that our
    measuring script could not read (spec corrected to the code, 2026-12-16). It measures
    every element (the same values as before: boxes, computed text style, colours, CSS
    animations and `@keyframes`, clip times, media lengths) and answers its parent with
    `{ type: 'gladoffice-measured', measured }` or `{ type: 'gladoffice-measured', error }`:
    plain data, never markup but the pictures' data URLs. The editor takes the answer only
    from that frame (its `source`, origin `null`), checks every field
    (`measure-protocol.ts`: numbers finite, kinds known, a picture or clip source a `data:`
    URL of a picture, sound or video; anything else dropped), and removes the frame when it
    has the answer, an error or after 30 s. Nothing of the file's markup reaches the app
    page: the editor builds its own elements from the measured values (text as text,
    pictures and inline SVG as picture sources, which an `<img>` never runs). Headless
    (the CLI and the MCP server) nothing imports a composition: they only write one
    (section 6), in the local Chrome.
  - **Scripts and GSAP timelines** are never run. The scene keeps the composition as its
    markup and CSS lay it out without the script: the authored static state, which for a
    GSAP timeline is usually its rest or end layout, not its frame at 0 s (that frame
    exists only once the script has run its `from` tweens). The notice says so: "Scripted
    motion (GSAP and other scripts)" when a script names GSAP, anime.js, Lottie, three.js
    or `__timelines`, else "Scripts". Acceptance (`export/hyperframes/read.test.ts`): `a
malicious composition is cleaned of everything that could run or load`, `the measuring
frame is on the content origin and is removed after the import`, `only the measuring
frame's answer is taken`, `a scripted composition keeps its static layout and notes the
script`; `export/hyperframes/measure-protocol.test.ts`: `a measured composition from the
content origin is checked field by field`, `a request the measuring page takes is a
cleaned page, a name and notes`; `export/hyperframes/measure.test.ts`: `the measuring page
lays the composition out in its own document and runs none of its scripts` (jsdom: what is
    read and sent; it runs no script, so the real-browser test below shows nothing runs);
    `apps/web/tests/usercontent.test.ts`: `the measuring page runs only its measuring script
and answers only its parent`; Chromium `e2e/web/hyperframes.spec.ts`: `a composition zip
is measured on the content origin and its elements land where it placed them`, `the
measuring page runs nothing of an uncleaned composition and loads nothing the cleaning
missed` (an uncleaned page with a script, inline handlers, `image-set()`, an escaped
    `url()` and an outside font, sent to the measuring page directly: the parent hears only
    the page's ready and measured messages, and no request leaves the two origins).
  - In the editor: a video document's Uploads panel has **Import HyperFrames
    composition** (at its end, under "For developers": section 4), and a composition dropped on it imports too; the scene is added after
    the last scene, fitted to the document's size, its sounds moved to the scene's start.
    The shell's File › Open and drop (`openFile`) route a composition to a new video
    document: `apps/web/src/hyperframes.ts` sniffs without loading editor code (an
    `.html`/`.htm` file's first 256 KiB for a `data-composition-id` root (a `.zip` is read
    through `@gladoffice/platform/unzip-capped`: at most 256 MB an entry, 512 MB in all,
    2,000 entries declared; acceptance `a composition zip whose entries declare more than the
caps is refused before it is unpacked`, security review 2026-11-13); for a `.zip`,
    its central directory for `index.html` at the top or one folder down, and only that
    entry's first 256 KiB, inflated with the browser's `DecompressionStream`), then opens it
    in the design editor as a new, unnamed `.glad` video named after the file (the tab a
    video from the start), whose first save asks where: the file keeps the composition's
    bytes and its type (`text/html` or `application/zip`), and the editor's file opening
    (`mount.ts`) imports it with `importHyperFrames`. The shell loads none of the import:
    code the shell and the editor both import would be split out of every artboard
    editor's first open (section 2, Budgets). The editor reports what was left out
    (`onCompositionNotes`, the `composition-notes` message), listed in the shell's notice ("Opened “…” as a
    new video. Left out: …"; the pptx import strip is per slide and does not fit), which
    stays until dismissed when something was left out (shell.md, Notices). Every
    other `.html` and `.zip` keeps its routing (Code & Text, the archive viewer) and loads
    none of the import. Acceptance (`apps/web/tests/workspace-hyperframes.test.ts`): `an
html file with a composition root opens as a video document`, `an ordinary html file
opens as before`, `a zip with a composition index opens as a video document`, `the notice of what a
composition's import left out stays until dismissed`; E2E
    (`e2e/web/hyperframes.spec.ts`): `File › Open of a composition opens a new video
document`; budget (`tools/tests/check-web-build.test.mjs`): `the HyperFrames import
loads only when a composition is opened`.
- **Keyframes effect** (`animation/effects/keyframes.ts`, id `keyframes`, group
  `emphasis`, label "Custom motion"): plays a list of keyframes (`offset` 0–1, `x`, `y`
  px, `scale`, `rotate` deg, `opacity`, `blur` px 0–200, `skewX` and `skewY` deg −89–89,
  `inset` a clip `[top, right, bottom, left]` in % of the box, each 0–100, as
  MotionFrame's `inset`, `brightness` and `saturate` 0–4 (the element's own grade, rest 1;
  motion/film-post.md, 11.4), and an easing id) kept in `params.kf` as JSON; shown in the
  Animate panel with its duration, delay and sound, and, for a step with a 3D turn, Turn,
  Depth and Hinge (motion/custom-motion-extras.md, 12.13). The HyperFrames import, templates
  and the AI write it. A keyframe's easing eases the segment that starts at it (as in CSS); a property a
  keyframe leaves out is interpolated between the keyframes naming it (numbers linearly,
  `inset` per side) and is at rest at the run's ends where none names it there (`blur` 0,
  skew 0, `inset` 0 0 0 0); its first frame shows before it plays and its last stays after
  (as `animation-fill-mode: both`). Clip shapes beyond `inset` (`circle`, `ellipse`,
  `polygon`, a rounded inset's `round`) and the elements' own `clipShape` and `blend`:
  motion/masks-blend.md. A pivot (`origin`), seeded noise and additive steps (`noise`,
  `add`), `rx`, `ry`, `sx` and `sy`: motion/custom-motion-extras.md. Colour keyframes (`fillColor`, `strokeColor`, `stopColors`) and linked values (`params.link`): custom-motion-extras.md 12.9, 12.10. At most 64 keyframes; offsets clamped and sorted,
  values clamped, unknown easings dropped. Reduced motion jumps to its end; PowerPoint gets
  a motion path, listed as lossy. Every renderer carries the new properties: the player
  and the HTML export (blur in the filter, skew after the element's own rotation, inset as
  `clip-path`), the MP4/WebM export (blur, inset and skew drawn from the layer's picture,
  skew in the layer's matrix after its move and its own rotation, as the player composes
  it; before 2026-11-21 a skewed step was captured frame by frame, so the eight-scene
  `video-how-your-immune-system-fights-a-cold-g35367` captured about nine layers a frame
  and exported at under 1 frame/s; acceptance `export/video/fields.test.ts`: `a skew is
drawn in the layer's matrix after its move and its own rotation, as CSS composes it`),
  the HyperFrames writer (`frameCss` writes skew in `transform`, after a 3-D turn,
  as the player does); the Remotion writer lists an element that blurs, skews or clips as
  lost, as it does every motion beyond opacity, position, scale and rotation (13).
  - **Keyframes reference** (2026-11-18, the rainbow rebuild): `keyframesGuide()`
    (`agent/keyframes-guide.ts`) is the agent's full reference of `params.kf` and the
    step's own params, built from the effect's constants (`KEYFRAME_PROPS`, their limits
    and rests, the clip kinds, the easing ids and the shaped easings' ranges) so it cannot
    drift: every animatable field with its unit, range and rest, the clip shapes, `ease`
    (the named ids, CSS keywords, `cubic-bezier`, `steps`, `spring(z,w)`, `back(s)`,
    `elastic(n)`), `origin`, `add`, `noise`, `noiseTurn`, `noiseHz`, `seed`, and the `path`
    effect's `orient` and `facing`, one short example each. It states what the element
    shows before its step starts: inside its element time, the step's first frame (the
    values at offset 0; a property first named later is at rest there), as
    `animation-fill-mode: both`, in the player, the preview and the video export alike;
    outside its element time nothing. And it states that `at` is on the scene's clock, not
    counted from the element's `time.start`. It reaches the AI as `guide design
keyframes` (CLI), `guide("design", "keyframes")` (MCP), the
    `gladoffice://guide/design/keyframes` resource and the in-app guide topic `keyframes`
    (every design document); `addAnimation`'s description and the `guide animation` notes
    point to it, and the motion guide has one pointer to it. Acceptance
    (`agent/video-guide-gaps.test.ts`, `packages/cli/tests/guide.test.ts`,
    `packages/cli/tests/mcp.test.ts`): `the keyframes guide names every field the parser
keeps`, `the keyframes guide names every param the effect reads`, `the keyframes guide
names every easing id and shaped easing`, `a keyframes step shows its first frame
before its at, inside its element time`, `at counts from the scene's start, not the
element's`, `the player holds a waiting keyframes step at its first frame`, `guide
design keyframes returns the keyframes reference`.
  - **Stepped eases in a keyframe** (owner decision, 2026-11-19): `on-twos` and
    `on-threes` step a whole effect's time (12 and 8 fps, `STEPPED_FPS` in
    `animation/easing.ts`); as a keyframe's `ease` they would play linear. `addAnimation`
    and `setAnimation` refuse a `params.kf` keyframe naming one, in the default (atomic)
    mode, with an error naming the keyframe's index as written and pointing to `steps(n)`
    (`params.kf keyframe 2: ease "on-twos" steps a whole effect at 12 fps, not a keyframe's
segment (it would play linear); use steps(n) for n held values over the segment`).
    Best effort: when the host runs the batch in best-effort mode (`OpContext.bestEffort`;
    the CLI's and MCP's `best_effort` mode passes it once design apply has the modes,
    agent-editors.md, Op batches) the op applies with that keyframe's `ease` dropped (the
    segment plays linear, as it would have) and the op's record carries
    `warnings: ["params.kf keyframe 2: ease \"on-twos\" dropped ..."]`. A step's own
    `easing` `on-twos` or `on-threes` (outside `params.kf`) stays valid. Reading a file is
    unchanged: a `.glad` or template holding such an ease inside `kf` opens and plays the
    segment linear; the template validator still accepts it (no template uses one). The
    keyframes guide says they are refused, from the same constants. Acceptance
    (`agent/kf-step-ease.test.ts`): `addAnimation refuses on-twos as a keyframe ease, naming
the keyframe and steps(n)`, `setAnimation refuses on-threes as a keyframe ease`, `a
step's own easing on-twos is still accepted`, `best effort drops the stepped keyframe
ease with a warning`, `a file with on-twos inside kf still opens and plays linear`, `the
keyframes guide says stepped eases are refused in a keyframe`.
  - **Length** (2026-11-14): the `.glad` parser keeps a parameter string up to 200
    characters, except `kf`, which may be up to `KF_MAX_LENGTH` (131 072 since 2026-11-15,
    motion/masks-blend.md 10.3) characters: 64 keyframes with every property at its longest
    JSON form (25 characters a number, the longest easing, a 16-point polygon) fit with room,
    and `link`, which may be up to 4,096 (2026-12-09: every field linked to a source id of up
    to 200 characters fits, so a copy's longer ids never push it out;
    motion/custom-motion-extras.md 12.10). A step whose `kf` or `link` is longer, or any
    other parameter string over 200, is malformed and dropped as other malformed steps are
    (motion/principles.md, 1.9); the rest of the file is kept. The bound keeps a hostile
    file's parse cheap: at most 16 parameters a step, two of them long.
  - **Templates:** the validator accepts `keyframes` with a `params.kf` that is JSON text
    of a list of 1–64 keyframes whose fields are those above, in their ranges, with a
    known easing, within `KF_MAX_LENGTH`; anything else is an error naming the keyframe
    and the field. The offsets must not decrease from one keyframe to the next (2026-11-15):
    the player sorts them, so a list out of order plays another motion than it reads as;
    equal offsets are a jump, in the order written. `design check`, `design apply` (which
    refuses ops that leave a new error) and the template validator report it (`keyframes
out of offset order are reported`). A property first named at a keyframe after the
    first (offset above 0) is a warning (`code: 'motion'`), not an error: it is at rest at
    offset 0 and slides from there across the keyframes before it, which reads as a hold
    but is not (the trials' "vanishing" title and "steps(1) that does not jump"); naming it
    at keyframe 0 holds it. No behaviour changes. `design check` lists it, `design apply`
    and the in-app agent go on (they refuse new errors only); the template check counts
    page warnings as errors, so a template names its properties at keyframe 0 (`a property
first named after the first keyframe is warned of: it slides from rest from offset 0`).
  - Acceptance (`animation/effects/keyframes.test.ts`, `export/gladoffice-file.test.ts`,
    `packages/templates/src/motion-validate.test.ts`): `the keyframes effect samples blur,
skew and inset`, `a property missing at an end is at rest`, `64 maximal keyframes fit
the kf limit`, `64 maximal keyframes survive save and reopen byte for byte`, `a kf
over the limit drops its step and keeps the file`, `a long HyperFrames import survives
save and reopen`, `frameCss writes skew as the player does`, `the validator accepts
keyframes with a valid kf and rejects a malformed or long one`.
- **Format facts checked** (2026-11-12, the public pages `reference/html-schema`,
  `concepts/data-attributes`, `concepts/compositions`): times are seconds; `data-start` is
  required on the root and every clip, `data-duration` on DOM clips (images default to
  3 s, media to their length); `data-track-index` is only the editor's lane (clips on a
  track may overlap, paint order is CSS `z-index`); every timed `<video>` needs `muted` or
  `data-has-audio="true"`; `data-media-start` is the source offset (`data-playback-start`
  on nested composition hosts); `data-volume` 0–3.98; fades in seconds, linear;
  `data-no-timeline` marks a composition without a timeline; times inside a nested
  composition are local to it. The pages do not describe how CSS animations are sought;
  this export relies on the runtime's CSS adapter seeking at the time local to the
  closest `[data-start]` ancestor (the lead's note).
- **Fidelity** (owner decision, 2026-11-12): the HyperFrames export renders in HeyGen's
  own renderer as our MP4 export does. The harness `tools/hyperframes-fidelity/run.mjs`
  (its header says how to run it) builds `page.ts`, which makes five 640 × 360 sample
  videos in code and exports each with the Export dialog's code as our MP4
  (`export/video`) and as our HyperFrames zip; the HyperFrames CLI (npm `hyperframes`
  0.10.85, Apache-2.0) renders the zip to MP4 at 30 fps. The CLI is test-only: its own
  `package.json` and `package-lock.json` in that folder (installed with `npm ci`, its
  `node_modules/` untracked), not a workspace member, imported by nothing in `apps/` or
  `packages/`; it runs with telemetry and update checks off and drives Playwright's headless
  shell. Every 0.25 s the same frame (by index: seeking by time picked neighbouring frames
  in the two files) is compared with ffmpeg's SSIM over the whole frame, the mean absolute
  RGB difference and the share of pixels where a channel differs by more than 48 of 255;
  the sound by its loudness every 0.25 s. Outputs go under `../tmp/video-hf/` next to the
  checkout.
  - Samples: `fade` (a disc fades in and out, a title fades in; 3 s), `move` (fly-left and
    fly-up entrances, then a 500 ms fade into a second scene; 2 + 1.5 s), `captions` (two
    cues over a still scene; 3 s), `audio` (a 440 Hz tone on the music lane from 0.5 to
    2.5 s with fades; 3 s), `model3d` (the moving cube of `e2e/web/scripts/moving-cube.ts`,
    made by the 3D core, as a 3D clip with a blank poster; 2 s).
  - Threshold: SSIM ≥ 0.985 per frame. Matching frames score 0.987–0.998 (two lossy
    encodes, two rasterisers); a frame without its disc and title scores 0.948, the same
    fade 250 ms apart 0.955, a caption wrapped onto two lines 0.969. Whole-frame SSIM
    forgives a small region, so the table also gives the changed pixels: at most 0.6 % for
    the samples that match.
  - Results (2026-11-12, after the caption fix and the 3D clip's lighting fix below):

    | Sample   | Frames | Min SSIM | Mean SSIM | Max changed | Failures | Video s (ours / HF) | Audio s (ours / HF) |
    | -------- | ------ | -------- | --------- | ----------- | -------- | ------------------- | ------------------- |
    | fade     | 12     | 0.9948   | 0.9956    | 0.21 %      | none     | 3.00 / 3.00         | –                   |
    | move     | 14     | 0.9922   | 0.9956    | 0.39 %      | none     | 3.50 / 3.50         | –                   |
    | captions | 12     | 0.9887   | 0.9921    | 0.55 %      | none     | 3.00 / 3.00         | –                   |
    | audio    | 12     | 0.9983   | 0.9985    | 0.15 %      | none     | 3.00 / 3.00         | 3.02 / 3.00         |
    | model3d  | 8      | 0.9988   | 0.9993    | 0.00 %      | none     | 2.00 / 2.00         | –                   |

    The tone starts and ends in the same 0.25 s windows in both, within 0.1 dB while it
    plays.

  - Fixed: a caption's lines wrapped again in HyperFrames (5 of 12 frames failed, 0.969),
    because its renderer sets `text-rendering: geometricPrecision` on every element, which
    widens text past the measured plate; a caption now keeps the measurer's lines
    (section 10, Layout).
  - Fixed: a 3D clip was lit differently (the cube lighter in HyperFrames, 3.99 % of pixels
    changed, SSIM 0.9876): our MP4 drew it with the 3D core's clip (the GLB's own lights),
    the composition with the exported websites' viewer and lights of its own. The 3D line
    lit the viewer as the clip (ad6e041df1); the cube now matches (0.00 %, SSIM 0.9988).
  - Fixed: HyperFrames' renderer logged `THREE.Object3D.add: object not an instance of
THREE.Object3D` three times while it rendered a 3D clip: the viewer added an empty
    light rig to the scene (the cube's GLB brings its own light). The viewer no longer adds
    it (b4046249f7); no light was dropped, so the frames are unchanged.
  - Known differences: (1) Text antialiasing and colour conversion differ slightly (mean
    absolute difference ≤ 2.1 of 255). (2) The sound's edges: HyperFrames' AAC adds faint
    encoder tails below −90 dBFS; its sound track is 3.00 s where ours is 3.02 s (encoder
    padding). (3) The CLI's compiler fetches Google Fonts faces for the families our font
    stacks name as fallbacks without an `@font-face` (its own behaviour, at render time;
    the zip names no remote address, and our embedded fonts win for every glyph they
    hold). (4) The viewer script exists only in a build, so the harness builds its page; a
    dev server's viewer imports dev modules and leaves the poster.

Acceptance (`export/hyperframes/write.test.ts`, `read.test.ts`, `animation/effects/
keyframes.test.ts`, E2E `e2e/web/hyperframes.spec.ts`): `a two-scene video exports a
composition with root size and duration and a clip per scene`, `an element's time becomes
a nested clip`, `motion is finite CSS keyframes local to its scene`, `audio clips export
with volume, media start and fades`, `the export holds no script and no remote URL`,
`what CSS cannot carry is listed`, `text played by letter or by word has keyframes for each of them`, `a composition with CSS animations imports as a scene
with timed elements and keyframes effects`, `scripts in an imported composition never
run`, `a relative data-start resolves to the end of the clip it names`, `the keyframes
effect samples its keyframes`, `an exported composition imports back with the same
times` (round trip), `an exported composition opens and animates in a browser without
errors` (E2E).

## 6. AI, the CLI and MCP

Owner-delegated decision, 2026-11-12: every editor integrates with AI. Video is an
artboard kind, so it reuses the artboard agent surface (`packages/artboard/src/agent`)
and the existing `design_*` tools; there is no second agent and no `video_*` tool set
(KISS). Every AI control is hidden until the user configures a provider, and the video
ops and their guide text are loaded on use (`agent/lazy.ts`), never in the shell's
initial JS or another kind's first open.

- **Read.** The agent's view of a video document (`design read`, the in-app surface)
  shows the timeline: the video's size and length; each scene with its length,
  transition and transition sound; each element with its time (`start`, `end`) and its
  motions (effect, trigger, absolute start on the scene's clock, duration, sound); the
  audio lanes with every clip (id, lane, name, start, duration, offset, volume, fades,
  loop, duck, rate, library piece, built-in sound id or synthesized sound). Bytes are never
  shown, only names.
- **Ops**, each an undoable operation through the same store operations as the user's
  own edits (one undo step per op batch, as the other design ops):
  - scenes: `addPage`, `removePage`, `moveSlide` (the existing page ops), and
    `setSceneLength` (page, ms; or instead of ms `clip`, a video or audio element on that
    scene: the scene then ends where the clip stops playing, its start plus (source −
    offset) / rate, and a clip with a time shows to that end; a looping clip or one of
    unknown length is refused. Video trial, 2026-12-11: an agent cut a scene 100 ms past
    its clip and froze it. `setSceneLength with clip ends the scene where the clip stops
playing`, `agent/video-ops.test.ts`). A clip the same batch adds works too: the host reads
    the lengths of the batch's video and audio files before it runs and gives them to the
    executor (`OpContext.mediaLengths`; second trial, 2026-12-11: `setSceneLength {clip}`
    was refused as of no known length; `setSceneLength takes the length of a clip the same
batch adds`, `packages/cli/tests/design-video-media.test.ts`);
  - elements: the existing design ops add, move, restyle and remove elements;
    `setElementTime` (element, start, end) trims and moves an element on the timeline;
  - motions: the existing `addAnimation`, `setAnimation`, `removeAnimation`,
    `setTransition`, auto-animate; `retimeAnimation` (element, effect index, start,
    duration) on the scene's clock;
  - audio: `addAudioClip` (lane `music` with a music library piece id, lane `sfx` with a
    built-in sound id, lane `voice` or any lane with a local audio file path in the CLI;
    in the app, `file` is a sound the user attached to the message, `attachment:<index>`
    (owner-approved 2026-11-30; agent-editors.md, The user's files), and an attached
    video file in an element's `src` adds a video element), `setAudioClip` (start,
    duration, offset, volume, fades, loop: move and trim; `duck` on a music clip (an object
    sets the numbers, `false` turns it off, `null` returns to the default) and `rate`,
    section 4), `removeAudioClip`; no audio
    bytes from the model;
  - export: in the app, `exportVideo` (format MP4, WebM, GIF or HyperFrames; resolution,
    frame rate, sound) starts the same export the dialog runs and saves through the usual
    save prompt; it is not undoable and counts as an action the user confirms (the
    surface's rule for exports). The CLI and MCP write a frame at `--time` (`render`, PNG), a
    HyperFrames composition (`convert --to hyperframes`, or its older alias `--to zip`) and the MP4 itself (`convert --to mp4`,
    below).
  - An op with an unknown sound id or piece id is rejected with the nearest one; times outside
    the scene or the limits of section 1 are rejected with the allowed range.
- **Create.** `design_create` and the editor's AI take kind `video` (a size preset of
  section 1, or a video template, whose sound, captions and rendered library music come
  with it: section 1, Templates with sound and captions); the system prompt of a video document tells the agent
  it edits a video: scenes, lengths, element times, With the page and Loop triggers only.
  `write_design` writes a video's scenes too: the template validator (`validate-rules.mjs`)
  takes kind `video` as it takes the other kinds, where it answered `unknown kind "video"`
  to every `write_design` and `design_check` in a video (real-model evaluation,
  2026-11-13) (`write_design writes a video's scenes and design_check accepts its kind`).
  The video's size is the design op `resizeDocument {width, height}` (Resize this design,
  agent-editors.md, Design and Slides; from `next`): asked for a vertical 1080 × 1920
  video the model had said its tools could not change the size.
- **Guide.** `guide("design", "video")` describes the read shape and the ops;
  `guide animation` already lists effects and sounds.
- **Motion guide** (motion craft round, 2026-11-15; owner feedback on the trial films). A
  user's AI had no guidance on making a video move like a film: the design guide's only motion
  rule is the website one. `VIDEO_MOTION_GUIDE` (`agent/video-motion-guide.ts`, English, no
  imports; a style's video prompt ends with it on the styles site, in the CLI and in MCP
  `style_prompt` in its tool-neutral twin `VIDEO_MOTION_NEUTRAL`, the same rules without op
  names, owner decisions 2026-11-18, stylepick.md 8.1, Video) is the short form of `packages/templates/TASTE.md` 15 in the ops the AI has today,
  led by the Remotion study's four rules (film a subject, not a page; no slide stacks;
  something turns; cross, then land), a living end card and recipes for a subject that acts
  (travel with a follower, tilted arrivals, a pivot by compensating keys, overshoot keys):
  the treatment (world, carrier, signature shot, an ending that echoes the opening); a shot
  table and its lint (shots 1.5-4 s, camera kinds, text-led share, 3-5 kinds of transition, no
  fade or dissolve between shots); a beat map from `video.beats` and `at`; easing by role
  with our easing names (`reveal`, `glide`, `leave`, `overshoot`, `spring-gentle`, `linear`)
  in keyframes; density (one hero move, at most a third of the elements moving, nothing still
  over 1.5 s but the end hold of at least 2 s); transitions with a cause (camera groups and
  the dive formula, objects growing past the frame, the page transitions where something
  already moves that way; blur at the middle of a fast move); type as motion with the reading
  formula; the photo and realism rules (Ken Burns as texture, a photo scale under about
  1.15, text behind a cut-out, one grade); an honest line on what text-and-photo films can be
  (well-paced animated slides; real motion comes from a subject that moves or from footage);
  the user's material (footage as the hero, lower thirds, callouts, captions,
  picture-in-picture, device frames); and a software demo recipe (a screenshot in a camera
  group pushed to the area explained, a pointer moving along a keyframed path with holds,
  the interface's own reaction as the click's proof; a ripple only where that reaction is too
  small to see, since the hero round). It mentions `design check` in one neutral line. It reaches the AI as the CLI's
  `guide design video-motion`, the MCP `guide("design", "video-motion")` and the
  `gladoffice://guide/design/video-motion` resource (`guide design` and the MCP instructions
  point to it; the guide tool's topic list names it, within the tool-list budget), and as the
  in-app guide topic `video-motion`, offered only while a video document is open: an op group
  may bring guide topics of its own (`DesignOpGroup.topics`), and the video group brings this
  one; the video system prompt tells the agent to read it before making or reworking motion.
  It names no tool of the app, so the same text serves every channel.
  Motion research round (owner-approved 2026-11-18; `tmp/research-motion/REPORT-zh.md` a1-a10,
  c1), within the same line budget: the brief first (audience, where it plays, length; only the
  facts and numbers given, no inferred cause, logos never distorted; every number checked
  again after export); a sixth treatment line, what changes for the viewer; an `observe` column
  in the shot table (what to watch at normal speed to know the shot works), which the cold
  review and the self-check after `design check` go through shot by shot; three "content right,
  motion still weak" counter-examples (an in and out of equal size and length, only a thumbnail
  moving, a slow push filling the time after the main action); the order of work (the riskiest
  shot first as a sample, a rough pass of the whole film asking what each shot does after its
  main action, then polish); sound on the moment of contact or settling, a move and its sound
  from one beat or event time, most actions silent, no earlier accent stealing the target;
  charts growing from one shared zero baseline to exact values; a film readable with the sound
  off (narration captioned); a vertical version by resizing (`resizeDocument`) and recomposing
  each shot, never cropping; and the agent's report giving each check (`design check`, the
  rendered frames, the exported MP4) as `passed`, `failed` or `not_run`
  (`video-motion-guide.test.ts`: `holds the research round`).
  Motion round 2 (owner-approved 2026-11-18), within the same line budget:
  - **pixel evidence**: the brief's requirements become a must-have list; each must-have is
    reported with a time and what the frame shows there, and is FAIL when it is not seen;
    a frame is first read cold (what a stranger sees: the subject, its size, the brightest
    thing, what can be read) and only then compared with the brief; the rendered frames of
    the passed/failed/not_run report are this evidence, at the observe column's moments;
  - **sound design** (section 3): a timbre that matches the material (paper, wood, metal,
    glass, water); a near-silence before a key moment; sound across a cut (a pre-lap or a
    tail); an instrument palette that follows the style; no machine-gun repeats. A sound clip
    has no pitch or rate of its own (`AudioClip`; only a media clip's `rate` resamples), so
    the per-hit variation is guide text only: a sibling sound or a volume step per repeat,
    chosen once and the same on every render, never a random pick per render;
  - **one-sentence requests**: defaults stated in the treatment instead of questions:
    10-20 s social, 15-45 s promo, 45-120 s explainer; Douyin, Xiaohongshu, TikTok, Reels or
    Shorts mean vertical 9:16; sound on unless silence is asked for; user media is looked at
    before it is described (`video-motion-guide.test.ts`: `holds round 2`).
    Hero round (owner-approved 2026-11-21; `tmp/openmotion-compare/REPORT.md` and
    `GAP-MATRIX.md` top-10 items 1-4, 9 and 10, `tmp/hero-experiment/RESULT.md`: a film made
    by the old guide read as "animated slides"; more look-and-fix rounds lifted it, a one-shot
    form had no place). The guide aims for a film a stranger stops for, not one that only passes
    the lint, within its line budget (at most 90 lines with the light field section):
  - **story step** (section 1): three story lines that are three different films, one bold,
    one recommended; a form table (cuts between shots, the hero form, an object-to-object
    chain or endless zoom or a frame that rebuilds: what each suits and how many shots) and a
    list of techniques for any form; every adjective of the brief turned into numbers
    (premium, energetic, calm, playful, cinematic);
  - **hero form**: one continuous shot or one continuous transformation, declared with a
    `hero` line in a scene's notes; the motion checker then leaves out `shot-length`,
    `transition-kinds`, `hard-cuts`, `camera-kinds` and `camera-repeat` (motion/checker.md);
    the shot table has a row per phase. A line points to the light field (section 14) for
    glowing abstract light; that element's own section and recipes are its own;
  - **anchors**: a column of the shot table, the ms where picture and sound meet; one anchor
    table drives both;
  - **frame-check loop** (section 2), mandatory: after every change, frames at the anchor
    times (`render --time`, `render --around` across a seam) looked at before the next
    change, until a cold look finds nothing (a hero film 3-5 rounds); rendered frames show
    page transitions at rest (below, CLI), so seams are judged in the MP4 or built inside the
    shots; before delivery, frames of the exported MP4 itself;
  - **impact** (section 3): about 80 ms of near-silence before the hit, a full-frame white
    flash for 2 frames decaying in about 60 ms, its sound peaking on the first white frame;
    because the film look (section 11 of motion/film-post.md) draws over every element, a film
    with a flash keeps the film's vignette and grain at 0 and draws its vignette as an element
    under the flash; the title then stays still and the world behind it moves;
  - **motion defaults** (section 4): spring damping ratios (1 none, 0.7-0.85 premium, 0.4-0.6
    playful, under 0.3 cartoon; text, interface and opacity never bounce) and "when the user
    says" changes ("too fast": camera moves at 0.7× speed; "like slides": enter through an
    object; …);
  - **looks generated** (section 5): loops on objects and text, creeping scale, bounce on
    interface or text, a ring on every click, the same fade on every element, glow on what is
    not light, filler particles, a gradient blob behind a centred title, pictograms of basic
    shapes. Two of our own tips are reconciled with it: the additive noise step is for a living
    thing only (was: keeps a held subject or end card alive), and the demo click has no ripple
    by default (was: every click);
  - **caused cuts with numbers** (section 6), all from groups, clip shapes and keyframes:
    through a button, object becomes the world, carry across, colour flood, iris from the
    click, dip to dark (brightness 1 to 0.6 over the last 3 frames, then a plain cut), whip;
    worlds never cross-fade;
  - **video facts** (section 8): a full-frame linear gradient on dark bands under H.264; a 5 %
    accent vanishes after compression, so atmosphere layers sit at 15-25 %;
  - **captions** (section 9): grouped by tone (2-3, 3-5, 4-6 words; a new caption at a pause
    of 150 ms or more), the style chosen by the brightness behind, never a full-width bar;
  - **data** (section 11, Chart): one series in the accent, labels on the data and no legend,
    a count-up of 1.2-1.6 s that then holds, the chart as the next shot's ground.
    The tool-neutral twin carries the same rules; its translations are made again from it
    (styles-site.md, Prompt). The explainer guide calls a single-shot explainer the hero form
    for an argument and adds the highlighted series (`video-motion-guide.test.ts`: `holds the
hero round`; `motion-check.test.ts`: `a declared hero film is not warned for shot length,
camera or transition variety`).
    Guide v2 round (owner-approved 2026-11-21; `tmp/openmotion-compare/DISSECTION.md` A, from
    eight OpenMotion films taken apart). The recipes replace older text, so the line budget
    holds (84 lines, 90 with the light field section):
  - **match the circle** (section 6, a caused cut; film 07): one circle has the same centre and
    radius on both sides of each cut while the camera alternates pull and push (0.6-1.6); the
    cut kit is a 2-frame dissolve of the subject only, a 4-frame flash 0.22 → 0.02 and a
    6-frame echo ring 1 → 1.06;
  - **one spin across cuts** (section 11, Spinning prop): each shot's rotation eased with
    `cubic-bezier(1/3, ω0·D/(3Δθ), 2/3, 1 − ω1·D/(3Δθ))`, exact for a steady change of speed,
    so the angle and the angular speed match at every cut;
  - **a cursor with a hand** (section 10, item 3, replacing glide-reveal-hold): a shallow arc
    bent 15-20 % of the distance, 0.5-1.2 s a move slowing late, 5-7 px overshoot settled
    within 0.35 s, about 1 px seeded tremor, a 90 ms press to 0.85, shown only while it works,
    counter-scaled by zoom^-0.57 under a camera push (was 0.4 until fix/cursor-numbers: at a
    2× zoom the cursor grows about 1.35×);
  - **card flip** (section 11, in place of Pivot; film 08): ry keyed once per half turn with
    `cubic-bezier(1/3, 0.04, 2/3, 0.96)`, flips shortening 1.5 → 0.75 s, a 23° wind-up and a
    full turn on `spring(0.65,7)` on a beat, the faces swapped at 90°, an edge glint side-on.
    The Pivot hinge formula moves to the keyframes reference (`guide design keyframes`, beside
    `origin`);
  - **chart hover tour** (section 11, Chart; film 06): 3-5 stops of 0.5-1.0 s, the rest at
    30 % (other series 17 %), one shared highlight bar, the tooltip about 0.1 s late in
    tabular figures, never a zoom of the whole chart, the conclusion held at least 1.5 s;
  - **impact over a light ground** (section 3): full white only over a dark ground; over a
    light or cream one the flash peaks at 0.16-0.30 and is gone in about 0.2 s. The impact's
    sound waits for an owner decision.
    The twin and its translations follow (`video-motion-guide.test.ts`: `holds the v2 round`).
    Sound round (owner-approved 2026-11-21; the audio proof of concept in
    `tmp/openmotion-compare/prompt-runs/_gladoffice-audio-poc/stage2-07/RUN.md` 6, 7.5 and 7.6,
    and `DISSECTION.md` A 8-9), section 3 in the same four lines:
  - **the rule** (owner's words): library music or a built-in sound only where it fits really
    well; otherwise the AI composes the score on the anchor table with the music tools and
    builds the effects from the built-in sounds (there is no synthesiser op);
  - **a score of its own in seven steps**: the pulse is the greatest common divisor of the
    anchor times; the gaps between hits become bars of eighths (5/8 as 2+3, 6/8 as 3+3, short
    gaps a second group), so cuts land on downbeats; an off-grid lock-up gets a ritardando bar
    and a short rest bar; hits on percussive voices, never a pad; `music_render` with `end` the
    film's length; effects in the audio editor at the anchor minus the sound's peak offset, the
    built-ins (peaking near −1 dBFS) at track volumes 0.02-0.16, on rotating tracks because
    `insertSound` inserts and moves what follows; a deliberate silence as an `envelope` on the
    flattened mix, because a muted music section keeps its reverb tails; `loudnessMatch` at the
    target + 0.3, then `limiter` at −1.7 dBFS, near −16.8 LUFS; the file on the music lane;
  - **sound that follows the motion**: a tick per 30° of turn; landings climbing a pentatonic
    scale (the audio editor's `pitch` 0, 2, 4, 7, 9, 12 semitones), 20-30 dB under the bed.
    Round 2's note that per-hit variation is only a sibling sound or a volume step holds for a
    sound clip on the video; in the audio editor `pitch` moves a range;
  - **the impact's sound**: about 80 ms of near-silence (the envelope), then a sub thump on the
    first flash frame falling from 90-100 to 40-48 Hz over 0.3 s (a sub808 note, or `thud`
    pitched 6-12 semitones down).
    Sound tools update (2026-11-21, sound-effects.md › Placed and synthesized sounds; audio.md
    › Length, gaps and the loudness ceiling; music/cli-and-acceptance.md › Film timing): the
    rule's effects are built with `insertSynth` or the built-ins, and the agent's seven steps
    use the new ops: `music_conform` writes the bars from the anchor table (the rest bar's
    section with `cutTails`), `music_read` timeline gives the bar starts, `music_render` stops
    at the score's end, one `audio_apply` over the rendered score places an `insertSynth` per
    event (overlay, `align` peak into a cut, `pan`, `reverbSend`, `vary`), a `gate` makes the
    silence, `setLength` the film's length and `loudnessMatch` with `truePeakCeilingDb` −1.5
    the level in one step. The tool-neutral twin says the same without op names, and its
    three changed lines are retranslated. Measured on film 07
    (`tmp/sound-tools/measure/TIMING.md`): 9 commands instead of about 42 calls, digital
    silence in the gap, −16.8 LUFS at −1.5 dBTP.
    (`video-motion-guide.test.ts`: `holds the sound round`.)
    Final pass (coordinator decision with the owner's leave, 2026-11-21; `tmp/final36/
FREEZE-STEPS.md` 17-17d): the guide is split, not its cap raised.
  - **Two topics.** `guide design video-motion` (`VIDEO_MOTION_GUIDE`) keeps the core: the
    goal, the story step, the hero form, the shot and anchor table, the frame-check loop,
    the beat map, the sound rule, the impact, easing, density, the transitions principle
    (the caused cuts by name), type, photos and the user's material; at most **90** lines.
    It names the recipes in one line and says to read the one being built. `guide design
video-recipes` (`VIDEO_RECIPES_GUIDE`, the same file) holds the recipes with numbers:
    10 the caused cuts, 11 the software demo (`cursorPath` for the hand-feel cursor, a
    streamed answer with `text-stream`), 12 a subject that acts (a spin across cuts, the card
    flip, the chart hover tour with `chart-focus`), 13 sound (the seven steps, sound that
    follows the motion), then the light field section; at most **120** lines. Each topic has
    its own cap in `video-motion-guide.test.ts`. It reaches the AI as the CLI's `guide design
video-recipes`, the MCP `guide("design", "video-recipes")` and the
    `gladoffice://guide/design/video-recipes` resource (the guide tool's topic list names it)
    and as the in-app topic `video-recipes` of a video document.
  - **The twin stays one text** (`VIDEO_MOTION_NEUTRAL_SOURCE`): the core sections, then the
    recipes 10-13, so a style prompt carries both and the translations keep one item. It
    opens with a **How to make it** block for outside AIs only (owner-approved), tool-neutral
    (owner rule, 2026-12-02: an exported prompt or guide assumes the user has not installed
    GladOffice, so the twin names no GladOffice tool, CLI, MCP or check and no product): in a
    video editor or a motion tool, one composition at the film's length with the beat map and
    the anchor table on its timeline, every move keyed at the guide's times, eases and
    lengths; with code (CSS or JS animation), one self-contained HTML/Canvas page whose every
    frame is a pure function of time (seeded randomness, no timers), captured headless and
    encoded to video, the sound on the anchor table; without either, the treatment, shot
    table and anchor table and what is needed to render them. Its sound section names a sound
    library or a synthesizer, not GladOffice's built-in sounds (`video-motion-guide.test.ts`:
    `names no GladOffice tool, CLI, MCP or check in the tool-neutral twin`). The twin test compares it after that block with the core and the
    recipes together.
  - **Owner rules**: one film-wide `setFilm` bloom (threshold 0.6, gain 0.15-0.25) for neon,
    light lines or a product lit on dark, never blur on shapes, lifted ×1.4 for 0.2 s by an
    impact flash (keys at the hit, +33 ms and +230 ms; motion/film-post.md 11.8); the light
    field only when the subject really is about light, energy or speed, and "a light-field
    opener stuck onto an unrelated subject" in the looks-generated list; sound effects
    respect the music (its gaps or beats, a compatible pitch and register, thinned or ducked
    where it is busy), not needed on every event but never left out on purpose (it replaces
    "keep most actions silent").
  - **The final batch's ops in their places**: colour keyframes (`fillColor`, `strokeColor`,
    `stopColors`) and `params.link` in section 4, `text-stream` in section 7 and the demo,
    `cursorPath` in the demo, `chart-focus` in the chart recipe.
    (`video-motion-guide.test.ts`: `holds the final pass: a core, a recipes topic and the
outside AIs' block`, `is a guide topic of a video document only`; `packages/cli/tests/
guide.test.ts`: `guide design video-recipes returns the recipes guide`;
    `packages/cli/tests/mcp.test.ts`, the recipes resource.)
    Craft round (2026-11-22; `tmp/opuscar-research/REPORT-zh.md` 3.2 items 2-5 and 7, from a
    study of an outside video handbook whose text is CC BY-NC: the rules are our own wording,
    nothing of it is copied or translated). Added inside existing lines, both twins, within the
    same caps (90 and 120 lines):
  - **treatment** (section 1): the three story lines are sketched before the six lines and
    one is picked, because the first idea is usually the obvious one; when the style comes
    with an example film, the new film differs from it in at least four of six points
    (structure, opening, signature shot, camera path, music shape, ending); the treatment
    also gets a sound table (per section: the ambience bed, the main foley, the music's
    state), and every row of it must be heard in the final mix;
  - **hook** (section 2, lint): the first 3 s already hold an event, and a logo that builds
    up slowly never opens the film; an opening phrase still gets its reading time (section 7), but over a subject
    that already moves, so the hook and the hold do not fight;
  - **sound** (section 3): three layers (ambience bed, main foley, music); at least two real
    near-silences in a film, and the first sound after one is among its most important. The
    rule that effects are not needed on every event stays: no "every visible action has a
    sound";
  - **review** (section 9, the closing check): each key action (a landing, a catch, a
    bounce) is stepped through on a strip of frames every 0.2 s (`render --around <ms>
--step 200`; the twin: "a strip of frames every 0.2 s");
  - **acting** (section 12): anticipation, a small move the other way 80-150 ms before a
    jump, throw or strike, and follow-through after the stop, beside the overshoot keys.
    The side-car `.srt` of an MP4 with burned-in captions (item 6) got its own name on
    2026-12-30 (section 10). The twin's translations are made again from it
    (styles-site.md, Prompt) (`video-motion-guide.test.ts`: `holds the craft round`).
    Information films (Alpha borrow round, owner-approved 2026-12-02), both twins, within the
    same caps: a section **14. Recipes: information films** in the recipes topic with five
    recipes, each one claim with the user's numbers checked again after export: a data
    story (the headline number counting up, a push into its chart, a 2-3 point tour, the
    takeaway held), a spreadsheet film (the user's table as the world, row by row to the
    cell, then a chart of the same numbers; at most 5 rows and 4 columns readable), a
    briefing board comparing 2-4 options (same rows, verdicts in words, the recommendation
    lit last), a product screencast (the software demo cut by task, the outcome in the first
    3 s) and a silent news short (vertical, works with the sound off: captions of at most 2
    lines of 32 characters inside the story safe area, the source on screen); the core
    names them in its recipe line. The acting line (section 12) gets defaults in frames:
    anticipation over 6-12 frames at 30 fps (80-150 ms for a quick flick), an overshoot of
    about 5 % past the rest value, and follow-through with the loose parts stopping 3-6
    frames after the body. The 19 motion translations went stale and were taken out of
    their guide files until Dot retranslates them (styles-site.md, Prompt)
    (`video-motion-guide.test.ts`: `holds the information films and the acting defaults`).
- **Explainer recipe** (video-gaps item 19, 2026-11-18, the rainbow rebuild: a 6 s
  explainer of light through a water drop, one diagram built up under narration).
  `VIDEO_EXPLAINER_GUIDE` (`agent/video-explainer-guide.ts`, English, no imports) is a
  separate topic for explainer and diagram videos, written from GladOffice's own rules: one
  point; one running example; one visible change that proves it; positions computed from a
  formula or the data (a ray's angle from the law it shows, a bar from its value), never
  placed by eye; one colour per quantity (declared with a `palette spectrum` or `palette
data` notes line, so `design_check` does not count them as too many colours); labels that
  appear on the word that names them, from the narration's word timings; an "illustrative,
  not to scale" label where the picture exaggerates; and the rules that relax for a
  single-shot explainer (one diagram and one camera over the whole film: shot length,
  camera variety and transitions), declared by an `explainer` line in the scene's notes,
  which `shot-length` honours (motion/checker.md). It ends with a worked mini-example in
  ops (a beam bent at a surface, its angle computed, its label on the spoken word). It
  reaches the AI as `guide design video-explainer` (CLI), `guide("design",
"video-explainer")` (MCP), the `gladoffice://guide/design/video-explainer` resource and
  the in-app guide topic `video-explainer` of a video document (the video op group's
  topics); the motion guide points to it in one line. Acceptance
  (`agent/video-explainer-guide.test.ts`, `packages/cli/tests/guide.test.ts`,
  `packages/cli/tests/mcp.test.ts`): `the explainer guide holds the recipe and a worked
example in ops`, `the explainer guide's example ops apply to a video`, `is a guide topic
of a video document only`, `guide design video-explainer returns the explainer guide`.
- **Storyboard first** (c1, owner-approved 2026-11-18). Asked for a new video, the in-app agent
  first answers with the treatment and the shot table (the guide's format, with the observe
  column) and waits for the user to confirm or change it; only then does it call the ops. A
  rework of an existing video's single detail needs no storyboard. Prompt only, no new UI
  (`video-ops.test.ts`: `the video prompt asks for a storyboard before a new video`).
- **MP4 delivery check** (b4, owner-approved 2026-11-18; production tooling, never the app):
  `node tools/verify-mp4.mjs <file.mp4> --glad <file.glad|template.json>` checks an exported
  MP4 with ffprobe and ffmpeg against the document, never against the MP4 itself: one H.264
  yuv420p video stream; the size (the document's, or `--size`) and frame rate (`--fps`, 30);
  the length (`videoLength`) within max(0.1 s, one frame); a full decode without errors; a seek
  to the first, middle and last frame that decodes; the audio policy (required when the
  export plans any sound, `planAudio`: effect and transition sounds, music, audio clips, and
  a video clip whose own file carries a sound track, read by `media/probe.ts`; else silent;
  AAC or Opus, the two the export writes (Opus only where neither the browser's nor the
  bundled AAC encoder runs, section 4), unless `--audio-codec` names one; since 2026-11-21, so that a correct
  hybrid film passes without flags: before, a film whose sound came from its clip was
  expected silent and a Linux export failed on Opus). It prints
  each check as passed, warning or failed and the file's SHA-256 (`tools/tests/verify-mp4.test.mjs`,
  skipped where ffmpeg is missing).
  Signal checks (motion round 2, owner-approved 2026-11-18), all by ffmpeg filters
  (`ebur128`, `silencedetect`, `blackdetect`, `freezedetect`) and the decoded samples; a
  warning never makes the run fail:
  - with an audio stream: integrated loudness in **-16 to -14 LUFS** (warning; the window of
    the social platforms); true peak at most **-1 dBTP** (failed: it clips after the
    platforms' own encode); clipping, three or more samples in a row at full scale (failed);
    silence of the mix longer than **`--max-silence`** seconds (3, at -50 dB) (warning: a
    breath is shorter); the audio stream's length within max(0.1 s, one frame) of the video
    stream's (failed);
  - black stretches of at least 0.5 s (warning: a dark design may be meant) and frozen
    stretches longer than **`--max-freeze`** seconds (1.5, at -60 dB: an exact repeat, a
    stalled capture, never a slow drift) (warning).
    Failed for delivery defects no design wants (peaks, clipping, a short audio track);
    warning where a design may mean it (loudness, silence, black, a still frame).
    (`tools/tests/verify-mp4.test.mjs`: `a matching MP4 passes every check and reports its
SHA-256`, `a peaking or clipped mix fails`, `a long silence warns, and the limit is an
option`, `black and frozen stretches warn`, `an audio track shorter than the video fails`, `a clip
with its own sound needs sound, and an Opus mix passes the defaults`.)
- **A/V sync** (motion round 2, measured by waveform since 2026-11-19):
  `node tools/av-sync.mjs <file.glad|template.json>` prints the video's sound events: every
  sound effect, transition sound and clip of the sfx lane at its start on the video's clock,
  from the export's own sound plan (`planAudio`); events closer than 60 ms are one. The
  sound inside a clip (a video or audio element's own file: a shot made elsewhere brings its
  own sound) is no event: the table lists it as not checked (`clipSounds`, a video clip only
  when its file has a sound track), and `verify-mp4 --sync` reports it as **not checked**,
  never passed: with no events and such a clip, the sync check itself is not checked (since
  2026-11-21; before, it passed on "0 events" without measuring anything).
  `verify-mp4 --sync` finds each event in the MP4's decoded mix by its **own waveform**: the
  event's sounds (a built-in sound rendered at the export's 48 kHz, a clip's own file decoded
  by ffmpeg) are laid on a silent track at their planned times and volumes, trimmed, cut and
  looped as the export mixes them, together with the same sound wherever it plays within
  500 ms (so that an event is not taken for its twin, a train of pops included; other sounds
  are left out, so that a neighbour moved on its own does not move it). The first second of
  that track is cross-correlated with the mix within 250 ms of the event, half whitened (each
  frequency weighted by the inverse square root of its cross power, so that a sustained tone
  the music shares counts less than the sound's own attacks). The offset is the lag of the
  peak; the sound is **found** when the peak is at least 6 times the correlation's RMS across
  the lags (about 4 where the sound is not there). An onset detector picks a rise of the mix,
  which under music is often a beat, and a sound's onset differs from its start (a chime of
  three strikes, a whoosh that swells in); the waveform has neither problem. AAC or Opus
  priming is no concern: ffmpeg decodes the MP4 on its edit list, so the mix starts at the
  video's zero. An event whose sound cannot be read (a blob URL), or an event list without
  sounds (`verify-mp4 --events <file.json>`, `[{ "t": seconds, "name" }]`, for an MP4 made
  elsewhere), falls back to the onset nearest the event: among the rises of a 5 ms energy
  over the 40 ms before it that reach a quarter of the largest one within 250 ms, the one
  nearest the event, timed where it first rises 3 dB over that baseline. Each event reports
  its offset, how it was measured and its score, passed within **one frame** (`--fps`); an
  event not found fails. Limits: a sound far under the music (a chime at a tenth of the
  music's level scores about 7) may be reported not found; a short click is any transient's
  twin, so a louder transient of the music within 250 ms can win; an onset found without the
  sound is only as good as the rise it picks. Tooling only (`tools/tests/av-sync.test.mjs`:
  `the event table holds the sound effects, transition sounds and sfx clips on the video's
clock`, `onsets found in a mix within a frame of their events`, `sounds under a louder
music bed are found by their waveform within a frame`, `a sound shifted by 80 ms is
reported 80 ms late`, `a sound missing from the mix is reported not found`, `an MP4 whose
sound is late fails the sync check`, `the sound inside a clip is reported not checked, never
passed`).

- **Pointers.** The software demo's pointer is our own drawing in two forms, an arrow and a
  hand (96 × 128, white with a dark outline, transparent ground): the SVG assets
  `svg-cursor-arrow` and `svg-cursor-hand` (svg-editor.md, SVG assets: the Uploads panel's SVG
  assets and the in-app AI's asset search), and the same outlines as plain SVG data URLs in the
  guide (`ARROW_POINTER_SRC`, `HAND_POINTER_SRC`), which any AI and any template can use as an
  image `src` (a template's data URL stays under the 8,192-character limit).
- **CLI and MCP** (`packages/cli`): `design_read`, `design_apply`, `design_check` and
  `design_create` cover video documents with the fields and ops above; `design_check`
  reports elements whose time lies outside their scene, clips past the video's end and
  silent videos longer than 10 s without any audio as a hint. With them come the motion
  checker's findings (motion/checker.md), among them the smoothness pair (B7, 2026-12-02):
  `motion_jump`, an element that jumps in place, size or opacity within one frame with no
  cut or deliberate snap (a stepped easing), and `motion_still`, the dead zone where nothing
  moves outside a marked breath or the end hold; `design_check` reports both as warnings,
  and no new UI shows them.

- **As built** (`agent/video-ops.ts`, `video-audio.ts`, `design-ops.ts` `DesignOpGroup`;
  `packages/cli/src/formats/design-video.ts`, `design-audio.ts`):
  - The video ops are an op group (`video`) registered on use: `agent/lazy.ts` imports
    `video-ops.ts` while a video document is open, the CLI registers it on start. Other
    kinds refuse its ops, and the in-app catalog drops them again when another kind is
    open. Each op runs on the batch's draft with the timeline's own helpers (`clampTime`,
    `clampSceneLength`, `retime`, and `clips.ts`: `clipFromSound`, `clipFromPiece`,
    `clipFromAudio`, `fitClip`, `addClip`, `updateClip`, `removeClip`), so a batch is one
    undo step.
  - Scenes use the existing `addPage`, `removePage` and `moveSlide` (no new names).
    `setElementTime {id, start?, end?}` sets the whole time (absent: 0 and the scene's
    end; the whole scene removes it). `retimeAnimation` takes With the page steps (and
    clicks, which play as such); a loop is refused. `addAudioClip {lane?, sound | piece |
file, start?, duration?, offset?, volume?, fadeIn?, fadeOut?, loop?, name?, id?}`:
    the lane defaults to sfx, music or voice by source; the duration to the source's
    length (a loop: to the video's end; a loop sound, sound-effects.md SFX1, loops unless
    `loop` is false). A piece in the app is rendered as the background
    music picker renders it (MP3); in the CLI by its synthesizer (`music render`; needs
    the library and the synthesizer's data, a checkout). A file is the CLI's only: WAV is
    measured, other formats need `duration`. Hosts read pieces and files before the batch
    (`OpContext.audio`); the op never takes bytes.
  - Read: `design read` adds `video: { length, scenes: [{ page, id, start | hidden,
length, transition?, transitionSound?, elements: [{ id, name?, type, start, end,
motions: [{ id? (a child's), index, effect, trigger, start, duration | until (a loop),
sound? }] }] }], audio: { music, sfx, voice } }`, each clip with `sound` (a built-in
    id) or `piece`, never `src`.
  - Export: no destructive-action kind fits an export, so `export_video {format, resolution,
fps, sound}` (an in-app tool of a video document, not an op) opens the Export dialog
    set as asked (`ui.exportPreset`), the whole video chosen; the user presses Export and
    picks where to save. Nothing is written by the AI.
  - CLI: `design create --kind video` is 16:9 unless `--blank` gives 9:16, 1:1, 4:5,
    4:3, 21:9 or WxH. `design check` adds `video_time` and `video_audio` (warnings) and
    `video_silent` (info). `video_loudness` (warning, video trial 2026-12-11) when the film
    has sound (an audio clip, a motion or transition sound, an audio element) and no
    `setFilm {loudness}`: its mix is not normalised and may peak over -1 dBTP, which
    `verify-mp4` fails; the fix is `setFilm { loudness: -14 }` (`design check warns of a mix
that would fail delivery until setFilm loudness is set`). A clip past its source
    (`video_clip`) suggests `setSceneLength {clip}` first, and the motion check's end hold
    never asks for a last scene longer than a clip shown to its end plays: it asks to land
    the last element earlier and end the scene with the clip (`motion-check.ts`; `the end
hold never asks for a last scene longer than its clip plays`; before, `motion_end_hold` said
    lengthen the scene and `video_clip` then said the clip ran out). Without `--json`
    `design read` lists each scene's transition and, under it, each element with its time,
    its clip's trim, rate, loop and mute, and its motions (`human design read shows each
element with its time, trim and motions, and the transitions`). `convert clip.glad --to hyperframes` (alias `--to zip`; a video composition, not the
    website, which is `--to html`) and `render --time <ms>` run in
    the local Chrome the CLI renders with: the composition is the editor's writer with
    the HTML export's markup, the GladOffice fonts inline in `index.html` as data URLs
    (not files); a frame at a time is the page played by the player and sought to that
    moment (`--time` on the video's clock, or with `--page` on that page's), as the
    preview stage shows it and as the MP4 export captures what it cannot draw from one
    picture: text segments mid-rise, a count up's number, strokes drawn so far, pieces
    (2026-11-14; before, segments and count ups showed at rest). Transitions show at rest
    unless `--transitions` (MCP `transitions`, 2026-11-21, from the hero experiment: an
    agent never saw its `setTransition` work) asks for them, with `--time`, `--every` or
    `--around` on the video's clock (refused without one, or with `--page`): a frame inside
    a scene's transition draws the scene before at its own moment under this one, the
    transition placed at its moment, as the preview stage draws it (`videoAt`,
    `transitionAnimation` paused; the caption and the film look move with the incoming
    scene there) (`packages/cli/tests/design-video-media.test.ts`: `render --transitions
draws a frame inside a transition`); clicks of a page that is not a video's are not played.
    Several moments of one call share the film's plan and timelines, compiled once
    (2026-12-31; `packages/cli/tests/design-page-plan.test.ts`: `a film's timelines are
compiled once for all the moments drawn of it`).
  - **MP4 from the CLI and MCP** (video gaps, 2026-11-18; an outside agent rebuilt a video
    through the MCP and had no way to deliver the film). `convert clip.glad --to mp4` (the MCP
    `convert` with `to: "mp4"`) runs the app's own export (`exportVideo`,
    `export/video/index.ts`: its frame capture, its WebCodecs encoder and MP4 writer, its sound
    mix and its caption burn-in) in the local Chrome the CLI renders with; there is no second
    encoder and no ffmpeg. A route of `convert`, not a tool of its own: it writes a file from a
    file as the other routes do, and its options stay within the MCP budget. The page opens at
    an `https` address the CLI answers itself (`DiagramBrowser` with `secure`), because
    WebCodecs needs a secure context and `about:blank` is not one; every other request is
    refused, so the page still fetches nothing. The plumbing is the shared headless export
    (`packages/cli/src/formats/headless-export.ts`, `headlessExport(path, ctx, fn, args,
opts)`, with the page side `src/design-page-export.ts`): any export the page script
    exposes runs through it, not only the video. The sound is the document's own: the clips'
    audio is in the `.glad` as data URLs (`addAudioClip file` reads the file when the op
    runs), the built-in sounds are synthesized in the page. The bytes come back to Node in
    chunks of 4 MB (base64), under any DevTools message limit. A frame counter keeps the run
    alive; an export that draws no new frame for 120 s is stopped (`conversion_failed`).
    Options, with the Export dialog's start values: `--fps` (30; 1-60), `--resolution` (the
    short side in px, 1080; or `page`), `--quality` (`medium`, `high`, `very-high`; high),
    `--no-sound`, `--no-captions` (the sound and the burned captions are on when the document
    has them, as in the dialog), `--recording` (a deck's recorded talk, its camera picture too, in place of its slides;
    editors/design-slide-tools.md, Record a talk), `--srt` (the captions also beside the MP4,
    named as the dialog names them (section 10), by the app's SRT writer `captionsFile`; a
    warning when there are none; the captions alone are `convert clip.glad --to srt|vtt`,
    conversions.md, Headless exports). A design or deck that is not a video plays each page
    5 s, as the dialog starts. `detail` gives `width`, `height`,
    `fps`, `frames`, `duration_ms`, `video_codec`, `audio_codec` (null without sound), `notes`
    (the export's own: `fallback`, `no-sound`, `sound-skipped`, `simplified`, ...), with
    `skipped` and `simplified` when set, `srt` and `fonts`. Where the browser has no AAC
    encoder (Chrome on Linux: H.264 yes, AAC no, 2026-11-18) the bundled AAC encoder writes
    the sound, as in the app (section 4; the CLI serves `fdk_aac.wasm` to its page); only
    where that cannot run either is the sound Opus, and a warning `audio_opus` says so;
    where it writes no MP4 at all the export's
    fallback writes WebM beside it (`<name>.webm`, `fallback` in `notes`, a warning).
    Without a browser the answer is `unavailable` as for `render`. Progress (video trial,
    2026-12-11: a 29 s film took 444 s with nothing on stdout): the export of a video or an
    animated picture (mp4, webm, gif, apng, webp) reports its frames as it draws them, about
    once a second. Without `--json` that is a `frame <done>/<total>` line on stderr; with
    `--json` it is one JSON object per line on stdout, `{"event":"progress","unit":"frame",
"done":n,"total":N}`, before the result, which stays the last line (a program reads the
    last line, or skips lines with `event`; agent-connector.md, Results and errors). Over MCP,
    when the call's `_meta.progressToken` is set, each becomes a `notifications/progress`
    (`progress` done, `total`, `message` `frame n/N`) to that client; without a token nothing
    is sent. Rendering takes about 15 s per second of 1080p30 film on the trial's machine
    (873 frames in 444 s under load); the time depends on the machine and the content, and
    the README and the export guide say so. Acceptance (`packages/cli/tests/progress.test.ts`):
    `--json prints progress events before the result, which stays the last line`, `without
--json progress goes to stderr`, `the MCP server sends progress notifications to a client
that asked for them`. Acceptance
    (`packages/cli/tests/video-export.test.ts`, skipped without Chrome or ffmpeg): `convert
--to mp4 writes the video with its sound and captions, and verify-mp4 passes it`, `--srt
writes the captions beside the MP4 under a name players do not load`, `--no-sound writes a silent MP4`;
    (`packages/cli/tests/mcp-workflows-office.test.ts`) `the convert tool writes an MP4 from a
video`.
  - **Frames over time** (video gaps, 2026-11-18; an outside agent rendered one `--time` at a
    time to check motion). `render clip.glad --every <ms>` draws the video every `ms` from 0
    to its end (`<stem>-t<ms>.png` each) and a contact sheet of them, `<stem>-every.png`, each
    tile labelled with its time in seconds (the rulers' digits); `--cols` and `--tile` as for
    `--grid`. `render clip.glad --around <ms> [--step <ms>] [--span <ms>]` draws an action
    strip: the frames every `step` (default 100) from `around - span/2` to `around + span/2`
    (`span` default 600; clipped to the video), the PNGs and one row of them,
    `<stem>-strip.png`, labelled the same. Times are on the video's clock, or with `--page`
    on that page's (as `--time`); every frame is drawn in the same browser session as
    `--time` draws one. At most 240 frames a call (refused above, with the count); `--every`,
    `--around` and `--time` exclude each other. `detail.files` lists each frame with `time`,
    `detail.grid` the sheet as `--grid` gives it (path, size, tiles). The MCP `render` has
    `every`, `around`, `step` and `span` and attaches only the sheet. Acceptance
    (`packages/cli/tests/render-frames.test.ts`, skipped without Chrome): `render --every
draws the video at each step and a labelled contact sheet`, `render --around draws an
action strip around a moment`, `render --every refuses more than 240 frames and a design
that is not a video without --page`, `the MCP render takes every and attaches only the
sheet`.
  - **Cursor path** (video ops for the Alpha, 2026-11-21; a UI film's pointer moved like a
    hand took about 25 hand-made steps). `cursorPath` (`agent/video-cursor.ts`, the motion in
    `video/cursor-path.ts`) is a generator, not an element type: it writes a pointer's moves
    as ordinary Custom motion steps (section 5, Keyframes effect) the user edits afterwards in
    the keyframe lane. Fields: `id` (the cursor, usually the SVG asset `svg-cursor-arrow` or
    `svg-cursor-hand`; any element), `stops` (2-32, in order), each `{x, y}` the tip in page px
    as laid out (inside a camera group: before the camera moves it, so it lands on the button
    at any zoom) with `at` (ms on the scene's clock the tip arrives; the first stop's and an
    `appear` stop's: when it shows), `move` (ms the move takes; default from the distance `d`,
    `450 + 0.7·d` within 500-1200), `hold` (ms it rests before the next move; default 400, 600
    with a click, 300 on the first stop), `click` (a press 60 ms after it arrives), `appear` (it
    shows there after a hidden gap instead of moving there) and `bend` (signed, −0.5-0.5 of the
    distance); and optional `tip` ([x %, y %] of the picture; default from the picture: the
    arrow 14.6, 7.8, the hand 43.8, 7, else the arrow's), `camera` (the group whose zoom it
    counters; default every group it is in), `seed`, `bend` (0.17), `overshoot` (6 px),
    `settle` (350 ms), `fade` (300 ms), `press` (0.85), `hideAfter` (1500 ms), `counter` (0.57)
    and `tremor` (1 px). An `at` not after the stop before, or a move under 150 ms, is refused
    (`out_of_range`), as is a `camera` the cursor is not in.
    - The motion: each move a quadratic arc whose control point is `bend × d` off the chord's
      middle, perpendicular, the sign alternating move by move (the path passes `bend/2 × d` off
      the chord at its middle), its progress eased `lerp(smootherstep(u), easeOutCubic(u),
0.45)` so it slows late; it ends `overshoot` px past the stop along its approach (at most
      5 % of the move) and eases back onto it within `settle`. A click's scale dips to `press`
      over 90 ms (smoothstep) and comes back as e^(−15 s). It fades in over `fade` when it shows,
      out `fade` after its last stop's hold, and out and in again around a rest longer than
      `hideAfter` between the end of a stop's action (its settle, or its press coming back) and
      the next move. Inside a camera group its scale is multiplied by zoom^−counter, the zoom
      read from the groups' own sampled scale (`sampleTimeline`) at each moment, so a 2× camera
      draws it 2^0.43 ≈ 1.35× as large instead of 2×; the press multiplies on top. The tip, not
      the picture's corner, lands on each stop: the step's `origin` is the tip, so its scale
      keeps the tip still. Stops are page px: inside groups the groups' own places are added
      to the cursor's (a group's children are placed relative to its top-left corner).
    - What it writes: one `keyframes` step (`params.cursorPath: "move"`, `origin` the tip) from
      the first fade's start to the last fade's end, the motion sampled every 1/60 s and at
      each change, then thinned (Ramer-Douglas-Peucker in time: linear keys within 0.75 px,
      0.01 of scale and 0.03 of opacity; place and size do not count where it is hidden; the
      fades' ends and the arrivals stay exact keys; the tolerance grows until at most 64 keys
      remain), and one additive noise step (`params.cursorPath: "tremor"`, `add`, `noise` =
      `tremor`, `noiseHz` 7, the op's `seed`) over the same span (none with `tremor` 0). Both
      are automatic steps with `at`, so every renderer plays them as any Custom motion (the
      sampler resamples a step at 60 fps, a key at most 1/60 s apart for a step of up to one
      minute: motion/principles.md 1.4). Calling the op again on the same cursor replaces the steps
      marked `params.cursorPath`, never another step. The op returns `clicks`: the ms of each
      press, where the agent puts a click sound and any ripple. Same input, same steps.
    - Acceptance (`agent/video-cursor.test.ts`, `packages/cli/tests/design-video.test.ts`,
      `packages/cli/tests/guide-completeness.test.ts`): `lands the tip on each stop, not the
picture corner`, `lands the tip on the page stop when the cursor sits in a moved group`,
      `bends each arc off the chord at mid-move`, `overshoots 5-7 px along the
approach and settles within 0.35 s`, `dips the scale to 0.85 at 90 ms into a click and comes
back`, `fades in before the first move and out after the last action, and hides in a long
rest`, `an appear stop shows it at a new place after a hidden gap`, `counter-scales by
zoom^-0.57 inside a 2x camera: about 35 % larger`, `a cursor window longer than 4 s plays from keys
at most 1/60 s apart`, `takes the hand pointer tip from its picture`, `writes at most
64 keyframes, even for many stops`, `replaces the steps it wrote before and keeps the
others`, `is deterministic and adds about 1 px of seeded tremor`, `refuses an arrival before
the stop before is reached and a camera it is not in`, `the video catalog and guide list
cursorPath with its notes`, `cursorPath moves a pointer picture through its stops in the
CLI`, `every numeric op field documents its unit and range`.
  - Template search: `design search --kind video` finds the video categories only, and
    `--kind design` finds none of them.

Acceptance (`agent/video-ops.test.ts`, `agent/lazy.test.ts`,
`packages/cli/tests/design-video.test.ts`, `agent/video-motion-guide.test.ts`,
`packages/cli/tests/guide.test.ts`, `packages/cli/tests/mcp.test.ts`): `the video motion
guide is a guide topic of a video document only`, `covers treatment, shots, beats, easing,
density, cuts, type, photos, footage and a demo`, `names only ops the video catalog has`,
`the pointer pictures are the SVG assets' drawings`, `guide design video-motion returns the
video motion guide`, `serves the guides as plain text tools and as resources`, `the video ops change the document through undoable operations`,
`design read shows scene lengths, element times, motions with absolute starts and audio
clips without bytes`, `write_design writes a video's scenes and design_check accepts its kind`, `an op with an unknown sound id is rejected with the nearest one`, `a time
outside the scene is rejected with the allowed range`, `the video ops and guide load only
for a video document`, `the agent's export asks before it starts`, `design_create makes a
video document from a size preset`, `the CLI writes a HyperFrames composition and a frame
at a time`; `packages/cli/tests/render-time.test.ts`: `render --time draws text segments
mid-rise`, `render --time draws a count-up's number at that time`, `render --time shows
nothing of a decode before its step starts`.

## 7. Presenter view plays animations and sounds

TODO.md (2026-10-23). The presenter view's current slide plays the same animations as
the audience window, step by step with it, and the sounds play once (in the audience
window when one is open, else in the presenter view), never twice. The next-slide
preview stays still. Acceptance (`e2e/web/presenter-view.spec.ts`, unit tests beside the
show's code): `the presenter's slide plays each build with the audience window`, `a
sound plays once whichever window is open`, `the next-slide preview stays still`.

## 8. Not in this step

- anime.js (MIT, v4): not needed yet. Shape morphs in a video use the engine's own
  `morph`; anime.js arrives with the SVG line and a video then plays that artwork's
  motion. Nothing of it is bundled before. As drafted on the SVG line (2026-11-12), a
  video plays SVG editor artwork without anime.js: the picture's frames come from the SVG
  editor's own sampler, loaded on export, and a Lottie file is placed through its Lottie
  import ([svg-editor.md](svg-editor.md), Artwork in Design and Video).
- Video clips on a track of their own with cuts and speed; keyframing arbitrary
  properties on the canvas; chroma key; multiple simultaneous scenes; importing GSAP
  compositions. (Captions, SRT/VTT, are section 10.)
- Cancelled (owner decision, 2026-11-21): the rule "no 3D scenes beyond a 3D model element".
  A video has the 3D model as a clip (section 12) and the light field (section 14). Still
  not in a document: GSAP, or any script channel (a light field is data only).

## 9. Order of work

1. Model: kind, `time`, `audio`, scene length rule, schema, presets (section 1).
2. In parallel: the shell (2); the engine (element times in the timeline builder, the
   player and the frame compositor; `retime.ts`); sound in the export (4); presenter
   view (7).
3. The timeline panel and preview (3); audio rows, pickers and recording (3).
4. HyperFrames export, the keyframes effect, import (5); AI and CLI (6).
5. Translations (Sonnet; zh-TW generated), one build, budgets, Chromium E2E, then the
   other engines once.
6. Captions (10), after the first step is on `beta`.

## 10. Captions

Second step (2026-11-12). A video has one caption track: lines of text shown at the
bottom of the frame at their times, as subtitles are, burned into the exported video
and also written as a subtitle file.

- **Model.** `ArtboardDocument.captions?: { cues: CaptionCue[]; style?: CaptionStyle }`,
  on the video's clock like the audio clips. `CaptionCue` is `{ id, start, end, text }`
  (ms; `end > start`, at least 200 ms; text at most 500 characters, line breaks kept; at
  most 2000 cues; cues are kept sorted by start and do not overlap: a cue that would
  overlap the next one is cut at its start). `CaptionStyle` is `{ font?, size?, color?,
background?, position? }`: the font family (absent: the document's body font), the size
  as a share of the frame's short side (0.02 to 0.12, absent 0.05), the text colour
  (absent `#FFFFFF`), the plate behind the text (`'plate'` a dark translucent plate,
  `'outline'` a dark outline, `'none'`; absent `'plate'`), and `'bottom'` (absent) or
  `'top'`. Captions are document content: they never take chrome tokens and look the same
  in both themes. `.glad` stays schema 3; other kinds ignore and keep the field.
- **Drawing.** One function lays a cue out for a frame size (`video/captions.ts`,
  `captionAt(doc, t)` and `captionBox`): centred, at most 90 % of the frame's width,
  wrapped with the editor's text measuring, a safe margin of 5 % from the edge. The
  preview stage, the video export's frames (a layer over the scenes and their transitions,
  never animated), and the HyperFrames export (one clip per cue on the root composition,
  above the scenes) all use it. GIF export draws them too.
- **Timeline.** A **Captions** row above the audio rows: each cue a block with its text;
  drag to move, an edge to trim, double-click or Enter to edit the text in place, Delete
  removes, `+` adds a two-second cue at the playhead (cut at the next cue). Snapping and
  the keyboard as for clips. The row's menu: Import subtitles (`.srt`, `.vtt`), Transcribe
  speech ([stt.md](stt.md), 4), Export subtitles (`.srt`, `.vtt`), Caption style (the fields above, in a small popover with a
  live preview on the stage; beside Text color, Spoken words and Words to come set
  `readColor` and `unreadColor`, each showing the text colour while absent; acceptance
  `Spoken words and Words to come set readColor and unreadColor`,
  `components/video/CaptionRow-menu.test.ts`), Remove all captions. Every change is one
  undo step.
- **Subtitle files** (`@gladoffice/subtitles-core`, pure; `video/subtitles.ts` keeps
  only the document's captions as a file): reads and writes SubRip (`.srt`) and
  WebVTT (`.vtt`), and writes ASS (`.ass`, karaoke tags from word times; docs/spec/tts.md, 5): times, text, line breaks; inline tags and cue settings are dropped on
  reading; a byte-order mark, CRLF and comma or dot decimals are accepted. Video import
  uses the platform text detector (`subtitle import reads UTF-16 and legacy text`). Code & Text's
  and the CLI's SRT↔VTT (conversions.md, 5) read and write through the same module. Dropping an `.srt` or `.vtt` on a video
  document imports it (replacing the captions after a confirmation when there are any).
- **Export.** The Export dialog's Video format has **Captions** (on by default when the
  video has any): burned into the frames. **Subtitle file** (off by default) also saves
  an `.srt` beside the video. The HyperFrames export writes the cue clips and a
  `captions.vtt` in the zip.
- **AI and CLI.** `design read` shows the cues (start, end, text) and the style; ops
  `setCaptions` (replace all cues: the natural way for the model to write or translate
  them), `addCaption`, `setCaption`, `removeCaption`, `setCaptionStyle`; the CLI's
  `design apply` also takes a subtitle file path in `setCaptions`. `setCaptionStyle`'s
  `size` is a share of the frame's short side, never px (2026-11-18, the rainbow rebuild
  passed 50): its schema description and the op's usage say so with an example (0.046 is
  about 50 px on a 1080 px frame), and a size outside 0.02-0.12 is refused with a message
  naming the unit and that example (`video-guide-gaps.test.ts`: `setCaptionStyle refuses a
px size with the unit and an example`). `design check` warns
  about a cue past the video's end and a cue faster than 25 characters a second (hint).
- **As built** (`video/captions.ts`, `video/subtitles.ts`, `video/ops.ts`;
  `components/video/CaptionRow.svelte`, `CaptionStyle.svelte`, `CaptionLayer.svelte`,
  `captions-io.ts`; `export/video/captions.ts`, `caption-frames.ts`;
  `export/hyperframes/captions.ts`; `agent/video-captions.ts`; the CLI's
  `formats/design-captions.ts`):
  - Fitting: a cue shorter than 200 ms is lengthened to 200 ms; after sorting, a cue cut
    at the next one's start to less than 200 ms is dropped. Text without anything but
    spaces is kept in the file and drawn as no caption. The style's font, when absent, is
    the theme's body font, else Inter (the editor's default text face). Captions with no
    cue but a style keep the style; Remove all captions removes both.
  - Layout: the text 600 weight, line height 1.25, wrapped greedily at spaces, else
    between characters; the plate pads 0.4 em left and right, 0.15 em above and below,
    `rgba(0, 0, 0, 0.62)`; the outline a black text stroke of 1/14 em, drawn behind the letters
    (`an outlined caption keeps its letters whole: the outline is drawn behind them`). The cue
    is drawn as
    a text element (the canvas renderer's own) on a transparent page of the document's
    size: its box runs to the far safe margin and holds the text against the near one. Its
    lines are the measurer's, each kept on one line (`wrap: false`, `white-space: pre`), so
    a browser whose text runs a little wider never breaks them again: HyperFrames renders
    with `text-rendering: geometricPrecision`, which widened "The first caption" past its
    plate and wrapped it (the fidelity test, section 5). A line a hair wider than measured
    runs into the plate's padding instead.
  - Video export: the page pictures each cue once (captured as the exports capture pages,
    with the page-picture fonts) over the whole frame; the worker draws it over each
    frame it shows in (`PageSource.caption`, answered with the `sampled` message). Cues
    are placed on the scenes the export plays (a page subset: on its own clock). GIF draws
    them too; the dialog shows Captions for Video and GIF when the video has captions, and
    Subtitle file (.srt) for Video only, saved after the video through the same save.
    Its name (`besideVideo`, the CLI's `--srt` too): `subtitles-film.srt` beside burned-in
    captions, `film.srt` when they are not burned in, for the player to load. Players load a
    subtitle file by its name, and would show burned captions twice: VLC 3.0.23 loads
    `film.srt`, `film.en.srt` and every other name that starts with the film's
    (`film-subtitles-en.srt` too), and none that only ends with it (tried headless,
    2026-12-30); mpv by default loads the film's own name, alone or with a language (its
    source, `player/external_files.c`). Export subtitles in the row's menu has no video
    beside it and keeps `film.srt`.
  - Loading: the captions code (the row, the style popover, subtitle files in and out,
    the captions' export and AI modules) loads with the timeline or on use, never in
    Design's or Slides' first open (2, Budgets).
  - Timeline: a new cue is added at the playhead, or right after the cue the playhead is
    in; where that place has under 200 ms free, in the next later gap of at least 200 ms
    (`cueSlot` `onward`; the AI's `addCaption` is still refused there). It opens its text;
    Enter keeps it (Shift+Enter a new line) and moves the playhead into the cue's last
    100 ms, so the preview shows it and the next `+` follows it; Esc leaves it, a cue
    left without text is removed. A cue that starts at or after the video's end never
    shows: it is drawn muted (half opacity, dashed). A refused cue (2000 cues, past the
    30-minute end) and a subtitle file without cues say so in a plain toast, without
    "Copy error details": they are refusals, not errors (`components/video/
CaptionRow.test.ts` `a refused caption and a file without captions say so in a plain
toast`). A move or a trim stops at the neighbouring cues (never
    over another cue). Arrow keys move by 100 ms (Shift 1 s), Alt+arrows trim the end.
    The style popover opens from the row's menu and moves the preview to a cue showing at
    the playhead, else the first cue, after each change. Import asks before it replaces
    captions; it is also the drop target for `.srt`/`.vtt` on the row and on the canvas.
  - HyperFrames: each cue's clip (`class="clip caption"`, `data-track-index="5"`, above
    every scene) holds the caption page as the HTML export draws it; a cue across a cut is
    one clip. The caption font is carried with the fonts the export carries. The CLI's
    composition writes the clips too (laid out with the estimate measurer).
  - AI: `setCaptions {cues | file}` (a file only in the CLI, read into `cues` before the
    batch), `addCaption {start, end?, text, id?}` (refused when it overlaps a cue),
    `setCaption {id, start?, end?, text?}`, `removeCaption {id}`, `setCaptionStyle {font?,
size?, color? (#RRGGBB), background?, position?}`; `design read` adds
    `video.captions: { cues, style? }`. `design check`: `video_caption` (warning) and
    `video_caption_fast` (info). The CLI's `render --time` frame draws the cue showing at
    that moment over the scene (`design-page.ts`, the caption page the preview stage
    draws, laid out with Pretext in the CLI's browser); the caption font is declared with
    the document's fonts.
  - Replacing captions with the same times, text and words keeps their ids.
    Acceptance: `repeating setCaptions keeps the cue addressable by its original id`.
- **Word-timed captions** (video gaps item 7, 2026-11-18): a cue may carry its words'
  times, and the style a read and an unread colour, so the caption lights word by word as
  it is spoken (karaoke). A text-to-speech step will fill the words later; the shape stays
  small.
  - **Model.** `CaptionCue.words?: { t0, t1, text }[]`: ms **on the video's clock** (the
    clock of the cue's own `start` and `end` and of the audio clips, so a voice clip's
    word table is moved by one offset), `t0 < t1`, every word inside the cue
    (`start <= t0`, `t1 <= end`), sorted and never overlapping (`t1` at most the next
    word's `t0`), at most 500 words; the words joined equal the cue's text when spaces and
    punctuation (Unicode `P`) are left out on both sides (a speech aligner drops the
    punctuation; `"Hello" "world"` matches `"Hello, world!"`, and Chinese words match a
    text with full-width commas and stops). `CaptionStyle` gains `readColor?` and `unreadColor?` (`#RRGGBB`).
  - **Kept or dropped.** The ops refuse words that break a rule (the op's index and the
    rule: `word 3 ends after the cue (end 2400 ms)`, `the words do not spell the cue's
text`). A file's words that break one are dropped and the cue kept (a malformed word
    table never breaks a video). A move of a cue moves its words with it; a trim or a cut
    at the next cue that leaves a word outside, or a new text without new words, drops the
    words (the cue goes back to one colour).
  - **Drawing.** A cue with words, in a style with `readColor` or `unreadColor`, draws the
    words already spoken (a word is spoken from its `t0`) in `readColor` and the rest in
    `unreadColor`; the one absent is `color`. Punctuation after a word takes that word's
    colour. Without words, or with neither colour, the cue draws in `color` as before.
    The colours change only the runs' colours, never the layout (the same weight, so the
    lines do not move). The preview stage, `render --time` (CLI), and the burned-in
    captions of the video export (a caption picture per word state: `CaptionSpan.read`,
    the words spoken; the worker asks for a picture by cue and `read`) all draw it; GIF
    too. The HyperFrames and Remotion exports draw each cue whole in `color` (no word
    timing there). SRT keeps the cue text (it has no word timing); VTT too (word timing
    would need inline timestamp tags: not worth it here).
  - **AI.** `setCaptions` cues, `addCaption` and `setCaption` take `words` (`setCaption
{words: null}` removes them; a `text` without `words` drops them); `setCaptionStyle`
    takes `readColor` and `unreadColor` (null resets one); `design read` shows a cue's
    `words` and the style's colours.
  - Acceptance (`video/caption-words.test.ts`, `video/captions.test.ts`,
    `export/video/captions.test.ts`, `agent/video-captions.test.ts`):
    `words must sit inside the cue, sorted and spell its text`, `a moved cue moves its
words and a trim that leaves one outside drops them`, `a karaoke cue draws spoken words
in the read colour and the rest in the unread colour`, `the burned frame mid-cue has the
first word in the read colour and the last in the unread colour`, `a word state is one
caption span`, `SRT keeps the cue text of a word-timed cue`, `the caption ops take
words and refuse a broken word table`.
- Not here: speech recognition (a later step may fill captions from the Voice lane with
  the user's own AI provider), several caption tracks or languages, per-cue styles, a word
  pop or scale (only the colour changes).

Acceptance (`video/captions.test.ts`, `packages/subtitles-core/tests/cues.test.ts`, `export/video/captions.test.ts`,
`export/hyperframes/write.test.ts`, `agent/video-ops.test.ts`, `components/video/
CaptionRow.test.ts`, `video/ops.test.ts`, `packages/cli/tests/design-video.test.ts`, E2E
`e2e/web/video-captions.spec.ts`): `cues stay sorted and never overlap`, `a cue added at a
taken playhead goes to the next gap of at least 200 ms`, `+ at a taken playhead adds the cue
in the next gap, and a kept cue is shown`, `a cue starting at or after the video end is drawn
muted`, `a cue is laid out
centred within the safe margin and wraps`, `a caption keeps the measurer's lines in the
browser`, `SRT and VTT read and write the same cues`, `a
subtitle file with a byte-order mark, CRLF and tags reads cleanly`, `the caption at a time
is drawn over the scene and its transition in the export's frame`, `the HyperFrames
export writes a clip per cue and a VTT file`, `the caption ops change the document
through undoable operations`, `render --time draws the caption showing at that moment`
(CLI), `adding, editing and trimming a cue on the Captions row`
(E2E), `an imported SRT shows in the preview at its times` (E2E), `a video exports with
burned-in captions and an SRT file` (E2E), `the subtitle file beside burned-in captions has a
name players do not load` (`packages/artboard/src/video/subtitles.test.ts`). The CLI warns
(`subtitle_file_beside`) when an earlier export left a `film.srt` beside such a video, with or
without `--srt`.

## 11. Video and audio elements as clips

Third step (2026-11-12). In a video document a video or audio element placed on a scene
(Elements › Video and audio, Uploads, drop, a screen recording) behaves as a clip: it
plays by itself while it is shown, and can be trimmed, slowed, sped up and muted. No
Play command is needed (other kinds keep theirs, editors.md, Video and audio).

- **Model.** `MediaElement` gains `clip?: { offset?: number; rate?: number; muted?: true;
fadeIn?: number; fadeOut?: number; still?: true; voice?: true }`: ms into the source where playing starts (absent
  0), the playback rate (0.25 to 4, absent 1), no sound, and sound fades in ms. With the
  element's `time` (section 1) this gives the part played: from `offset`, for the
  element's shown time times `rate`; past the source's end a clip with `loop` starts
  again, another holds its last frame and is silent. Only video documents read `clip`;
  the other kinds ignore and keep it. `.glad` stays schema 3.
- **Autoplay.** In a video document a media element without media commands in the Animate
  panel plays from the moment it is shown (`time.start`, else the scene's start) until it
  is hidden or the scene ends. One with media commands (Play, Pause, Stop) keeps them, as
  a deck does.
- **Still** (2026-12-31): `clip.still`, which a recorded talk's camera picture has. Over a
  transition between two scenes that both have such a clip, the coming scene's one stands still
  above the moving slides, in the export and on the stage; where only one of the scenes has it, or
  something lies over it (a black screen), it moves with its scene. A fly-through, whose camera moves
  through the slides, carries it along. The Video editor has no control for it. Acceptance
  (`export/video/still-clip.test.ts`): `the camera's picture stands still over a transition
between two scenes that have it`, `the picture comes in with its scene when the one before has none`.
- **Adding.** A video or audio element added to a scene gets `time` from the playhead for
  the source's length (cut at the scene's end; when the scene is shorter than a video
  dropped on an empty scene, the scene takes the video's length, up to the limit). An
  audio file dropped on the timeline's audio rows, or anywhere else in a video, is an audio
  clip (section 3, One place for sound; until 2026-11-14 the canvas made an audio element).
  A video file the browser cannot read is refused with "Could not add {name}: this browser
  cannot play its video." (in every kind and on every path: Uploads, Elements, a drop, a
  paste, an empty frame; it would only be a grey box); the desktop app says the same, as it
  plays H.264 and AAC on every system. A file that could not be
  read at all says "Could not import {name}" with the error's details. A video file whose
  container has sound and no video track (an interview saved as `.mp4`) is added as an audio
  clip, not as a blank 16:9 video (`an MP4 with sound and no picture is added as audio, not
as a blank video`): its data URL and type become audio of the container the probe read,
  never of its name (`audio/mp4`, `audio/webm`, `audio/quicktime`), so a video's Music lane
  takes it, PowerPoint stores an MP4's sound as `.m4a` and leaves the others out, the
  `.glad` stores each once (`.weba`, `.qta`; design.md, Media), and Edit in the Audio editor
  opens it as a `.webm` or `.mov`; a recording whose metadata gives no length (a
  MediaRecorder WebM, `Infinity`) gets it from its container (`an audio-only recording
whose metadata has no length gets it from its container`); in an empty picture
  frame it is refused with "Could not import {name}". A video file whose container has a
  picture track (named or not, such as MPEG-4 Part 2) of which the browser shows no picture
  is refused as a video that cannot be played (`a picture track the browser shows no
picture of is refused, named or not`). A file
  of a kind Uploads does not take (an `.avi`, a document) is refused with "Could not import
  {name}", instead of being skipped silently.
  Both are refusals, not errors: a plain toast, without "Copy error details"
  (`media/import.test.ts` `a video file that cannot be decoded is not a video`,
  `components/panels/UploadsPanel.test.ts` `an unsupported file says it could not be
imported`, `a video the browser cannot read is refused with a plain toast`,
  `media/codec-help.test.ts` `a video this browser cannot play says so`).
- **Timeline.** A media element's time bar shows the source's length as a lighter
  extent behind it and, for video, thumbnails of frames along the bar (decoded lazily,
  at most one per 80 px, cached). Dragging the bar's left edge moves `time.start` and
  `offset` together (a trim, as video editors do); the right edge trims the end; with Alt
  the left edge moves the start only (a slip). When the right edge stops at the scene's
  end while the source goes on (or loops), its hover title says "The scene ends here: make
  the scene longer to show more of this clip" (`video/media-clip.test.ts` `a clip whose end
edge stops at the scene end while its source goes on is cut by the scene`). **Split** (S, or the bar's menu) at the
  playhead makes two elements, the second starting where the first stops. Source offsets
  keep fractional milliseconds across cuts, trims and saves
  (`ten edits keep picture and sound on source time after reopening`). The bar's menu
  and the Format panel have Speed (0.25×, 0.5×, 1×, 1.5×, 2×, 4×, or a number), Mute,
  Volume, Fade in, Fade out, Loop. Every change is one undo step.
- **Preview and export.** The preview stage plays the element's own `<video>`/`<audio>`
  at its rate, seeked to the frame for the time shown, muted when `muted`. The video
  export decodes the clip's frames from `offset` at `rate` (WebCodecs; a clip that cannot
  be decoded shows its poster, with the notice); the audio plan plays its sound from
  `offset`, with the volume and fades, resampled for the rate (pitch follows the speed,
  as in simple editors; no time-stretching in this step) and silent when muted. The players of
  the preview, the canvas and the HTML export are told so (`preservesPitch` false), since a
  browser keeps the pitch by itself: `a clip at another speed plays with the speed's pitch, as
the export writes it` (`components/video/PreviewStage-sounds.test.ts`). The
  HyperFrames export writes `data-media-start`, `data-playback-rate`, `data-volume`,
  `data-fade-in`/`-out` and `muted`/`data-has-audio`; its import reads them back.
- **AI and CLI.** `design read` shows a media element's clip (offset, rate, muted, fades)
  and its source length; ops `setMediaClip` (element, offset, rate, muted, fadeIn,
  fadeOut, volume, loop) and `splitElement` (element, at). `design check` warns when a
  clip plays past its source's end without `loop`.
- **As built** (`video/media-clip.ts` pure, `video/model.ts` the first-open part,
  `video/ops.ts`; `components/video/ClipFields.svelte`, `ClipMenu.svelte`,
  `ClipThumbs.svelte`, `thumbs.ts`, `stage-media.ts`; `agent/video-clips.ts`):
  - Model: the source's length is `MediaElement.duration` (ms, measured from the file's
    metadata when it is added, `media/import.ts`; absent: unknown, and such a clip never
    ends). The file reader keeps a clip's fields in range and drops the rest
    (`sanitizeMediaClip`). A looped clip starts again from the source's start, not from
    its offset.
  - Engine: `buildTimeline` in a video (`clipSteps`) gives every media step the clip's
    offset, rate and mute (`Step.clip`) and adds, for a clip without media commands, a Play
    step at its start and a Pause at its end. The export's frames read them (`clipState`
    in `export/video/scene.ts`: a Play after a Pause goes on from where it stopped, from
    the offset at the earliest); the sound is the source read as if recorded at its rate
    times `rate` (`sourceKey` in `audio-mix.ts`). The show's player runtime is unchanged
    (its 14 KB budget): the show's `<video>`/`<audio>` (`MediaBody`) seeks to the offset
    when it starts playing, at the rate, muted when muted; the preview stage seeks every
    clip to the moment the export draws (`stage-media.ts`). The HTML export does the same
    outside the player: in a video document its players carry `data-media-start` (s),
    `data-playback-rate` and `muted` (`export/html/render.ts`), and the page's media
    runtime (`MEDIA_RUNTIME`, `shells.ts`, beside the volume) sets the rate and seeks a clip
    that starts below its offset to it.
  - Adding: the timeline sets `editor.placeAdded` while it is open, so any video or audio
    element added without a time (Insert, Uploads, drop, paste, a recording) is placed in
    the same undo step. On an empty scene it starts at 0 (the scene took its length), else
    at the playhead (at 0 when the playhead is on another scene).
  - Timeline: the extent is a dashed lighter box behind the bar; thumbnails come from one
    hidden `<video>` seeking one frame at a time, cached by source and 100 ms
    until the timeline goes (`the thumbnails go with the timeline, and those still waiting are
not decoded`, `thumbs.test.ts`). A trim stops
    where the offset reaches 0. The bar's menu opens on a right-click, the context-menu
    key or Shift+F10, and from a `⋯` button ("Clip menu") at the end of the selected
    clip's bar (owner decision 2026-11-13, V-N6). While one video or audio element is
    selected the transport bar shows Split (scissors, "Split at the playhead (S)"), the
    same action as S; it is disabled while the playhead is not at least 100 ms inside the
    clip. Split: the first part keeps its effects and fade in, the second has
    no effects (it plays by itself) and keeps the fade out. The Format panel is the media
    toolbar (`MediaControls`), which loads `ClipFields` only in a video document: Speed,
    Mute, Fade in, Fade out (Volume and Loop are already on it).
  - HyperFrames: `data-playback-rate` on video and audio clips, `data-volume` only when
    set. On import, an `<audio>` clip with a rate other than 1 becomes an audio element of
    the scene (the audio lanes have no rate); a video's `muted` becomes the clip's mute.
  - AI: `setMediaClip {id, offset?, rate?, muted?, fadeIn?, fadeOut?, volume?, loop?}`
    and `splitElement {id, at, newId?}` (video and audio elements only; `at` at least
    100 ms inside the element's time); `design read` adds `kind`, `source` (the length)
    and `clip` to a media element's entry; `design check` warns `video_clip`.
  - HTML export: a clip's fades ramp its volume in the page's media script (`shells.ts`,
    outside the player runtime): `data-fade-in`/`-out` in seconds of the clip, and
    `data-media-end` (seconds into the source) when the element's time has an end. While
    the clip plays, each frame sets the volume to its own volume times a linear ramp
    from `data-media-start` over the fade in and down to the clip's end (else the
    source's end) over the fade out, both scaled by the rate; silent past the end.
  - `render --time`, `--every` and `--around` (CLI and MCP) draw each video clip's own frame
    at that moment, decoded as the MP4 export decodes it (`clipReader`, WebCodecs through
    Mediabunny, already a dependency; the page opens with a secure context for it) and
    placed in its box contained or covering it (`fit`); a page rendered at rest in a video
    shows the frame its scene opens on (its offset). A clip that cannot be decoded keeps its
    poster, as in the export. Before 2026-11-21 render showed the poster, or a play icon
    when there was none (`packages/cli/tests/design-video-media.test.ts`: `render draws a
clip at its moment, as the export does`).
- **Slots for the user's material** (owner-approved, 2026-11-15). A template or a design
  leaves a frame for the user's own clip, picture or screenshot. One model, the editor's
  existing empty picture frame (`src: ""`, `components/canvas/placeholders.ts`), marked as
  meant: `ImageElement.slot?: 'picture' | 'video' | 'screenshot'`. The kind picks the
  frame's label and icon only; every slot takes a picture or a video.
  - **Sample content** (lead decision, 2026-11-15: empty slots made slot-heavy templates
    look unfinished in the gallery, previews and review films). A slot may hold a sample
    picture: a `slot` on an image with a `src` (a library picture in a template). It draws
    and exports as that picture everywhere; it is replaced in place exactly as an empty
    slot is filled. Templates should prefer a sample; an empty slot stays valid. A sample
    video is not in this step (a video element has no `slot`).
  - **Editor.** On the editing canvas an empty slot shows the empty frame's checkerboard, an
    icon of its kind and its label: "Drop your picture here", "Drop your video here", "Drop
    your screenshot here" (the label scales with the frame and is left out below 80 px). A
    sample slot shows its picture with a small icon of its kind in its top-left corner at
    rest, and the label beside the icon while it is selected or hovered. A slot's Upload
    button (shown while it is selected, a sample slot's too) and an empty slot's
    double-click open a file chooser for pictures and videos; a sample slot's double-click
    crops its picture, as any picture's does. The timeline's preview stage (paused,
    scrubbed or playing), Play full screen and the template preview's page draw an empty
    slot the same way, its checkerboard, icon and label (owner request, 2026-11-21: a plain
    frame there read as a white box, not as a place for the user's video); a sample slot's
    badge stays on the editing canvas (`provideSlotHints`, `media/playing.svelte.ts`).
  - **Everywhere else** (thumbnails, the gallery card, the show, PNG, PDF, print, the HTML
    export, the MP4 export, `gladoffice render`, SVG): an empty slot is a quiet neutral frame
    (`#eef0f4`, the SVG export's empty frame) with no icon and no text, a sample slot its
    picture. UI words never reach an export: the MP4, HTML and PNG exports draw what they
    drew before the preview stage showed the label.
  - **Filling.** A picture or a video dropped on the frame, pasted while it is selected,
    placed from Uploads or chosen with its Upload button fills it in one undo step, the
    same for any empty frame and for a sample slot (its sample goes). A picture: Replace's
    own path (`setImageSource`), and the `slot` goes: the user's own material is in. A video: the frame becomes a video element in place, keeping its id, box,
    rotation, opacity, name, role, effects (keyframes included), `time`, layout and its own
    `clipShape` and `blend`; a corner radius becomes a `clipShape` (an inset with that
    round, a circle an ellipse), and the clip fills its box: `MediaElement.fit: 'cover'`
    (absent: contained, as before), in the editor's player, the preview, the HTML and
    Remotion exports and the MP4 export. The picture's own fields go (crop, filters,
    flips, border, shadow, a library mask). In a video it keeps the slot's time instead of
    being placed at the playhead. Audio dropped on a slot goes where audio always goes.
  - **File and checks.** The reader keeps `slot` only on an image, with a known kind,
    and `fit` only as `'cover'`. `design check` takes a slot in any design; the design
    critic does not count it as an empty frame. A template may hold a slot only in a video
    template, and each one, sample or empty, names what goes in it (`name`, "Product
    clip"); IMAGES.md, No empty frames, has this one exception.
  - **AI.** `design read` shows a slot's src as `(empty video slot)` or `(video slot,
sample: <name>)` (its kind; the library picture's name, else the src summary). No new
    ops: `updateElement` with a picture `src` fills it; a video `src` (a `data:video/…`
    URL; in the CLI a local `.mp4`, `.m4v`, `.webm` or `.mov` path) turns any image into a
    video element in place as above.
  - Acceptance (`media/slot.test.ts`, `components/canvas/ImageBody.test.ts`,
    `components/canvas/placeholders.test.ts`, `export/gladoffice-file.test.ts`,
    `packages/templates/src/assets-validate.test.ts`, `agent/critic.test.ts`,
    `agent/video-ops.test.ts`, `export/video/composite.test.ts`,
    `packages/cli/tests/design-video.test.ts`): `a video filling a slot keeps its box,
effects, time and clip`, `a slot's corner radius becomes the video's clip shape`, `a
slot shows its label only on the editing canvas`, `a video dropped on a slot becomes a
video element in place in one undo step`, `the reader keeps a slot only on an image`,
    `a sample slot draws its picture and shows its badge in the editor`, `an empty slot keeps its icon and label on the preview stage and the template preview`, `the preview stage shows an empty video slot's icon and label` (`components/video/PlayFullScreen.test.ts`), `a sample slot is
replaced in place`, `a video template may hold a named sample slot`, `a video template may leave a named slot for the user's material`, `a slot
outside a video template fails validation`, `a slot is not an empty frame`, `design
read lists a slot and a video src fills it in place`, `a cover clip fills its box in
the video export`, `a video file path in src is embedded and fills a slot as a video`.
  - Not yet: a video's own mask from a library shape (a slot's `mask` is dropped when a
    video fills it), effects that work on a picture only (`shader-bg`) on a video slot, and
    applying a template to kept content still drops an unused slot (`keep/fill.ts`).
- **Clips from outside** (owner-approved 2026-11-21, from the hybrid-film experiment): a
  shot made elsewhere (an MP4 from another tool) goes into a video as the video element
  Insert › Video makes.
  - **Ops.** `addElement` with an image whose `src` is a video (a `data:video/…` URL; in
    the CLI a local `.mp4`, `.m4v`, `.webm` or `.mov` path) adds a video element from the
    start, as `updateElement` turns an image into one (Slots, above): `type: 'media'`,
    `kind: 'video'`, its box, name and effects; `setMediaClip` takes it in the same batch.
    The CLI gives each clip without a length its file's (`duration`, ms), as Insert ›
    Video reads it on import, from the container by the export's own reader
    (`media/probe.ts`, Mediabunny, nothing decoded). No poster: the CLI decodes no frames.
  - **Storage.** The format holds a clip only inside the `.glad`, as a data URL (about 4/3
    of the file's size), as Insert › Video stores it; there is no second format.
  - **design check** (CLI and MCP) cannot see inside a clip, and says so: each video and
    audio clip (library music left out) is an info line `media_clip` with its length,
    picture size, whether its file has sound, and its bytes (the file's and in the
    `.glad`), ending "design check does not look inside a clip: its frames and its sound
    are not checked, and the motion findings see a video as one still picture"
    (`agent/media-report.ts`). A file over the media budget, the 50 MB an audio clip may
    have (`CLIP_MAX_BYTES`), is a warning `media_size` instead, with the fix to compress
    or trim it first. No exemption from the motion findings: a hero shot's scene still
    reads as a hold, and the line says why.
  - Acceptance (`agent/video-media.test.ts`, `packages/cli/tests/design-video-media.test.ts`):
    `addElement with a video src makes a video element`, `a video file path in addElement
is a video element with its length`, `a clip from outside is read for its length, size
and sound`, `design check reports each clip and that its frames are not checked`.
- **Framing a clip** (owner-approved 2026-12-11, from an outside agent's trial: a portrait
  clip on a landscape scene). A video element takes the picture's own framing fields, the
  same numbers with the same meaning: `fit` (`'cover'`; absent: contained), `cropScale`
  (a zoom, at least 1), `cropX` and `cropY` (where the frame sits in its box, 0 to 1 of the
  room left over, 0.5 centred; CSS `object-position`) and `filters` (`ImageFilters`, the
  picture's: blur, brightness, contrast, saturate, grayscale, sepia, hue). One rule draws
  them everywhere (`media/frame.ts`): CSS on the editor's and the preview's player and
  poster, the HTML and HyperFrames exports and `render`, the same numbers on the MP4
  export's canvas (`draw.ts`, the blur scaled to the output). The reader keeps each only
  in range. The Remotion export keeps `fit` only. No editor control in this step.
  - **AI.** `updateElement` on a video takes `fit` (`'cover'` or `'contain'`, which removes
    it), `cropScale`, `cropX`, `cropY` and `filters` (only the ones named change, as on a
    picture); `design read` shows the ones set. `addBlurredBackdrop {id, blur?, brightness?}`
    is the vertical-video treatment in one op: a copy of the clip behind it, covering the
    whole scene, muted, with the same time and clip, blurred (default 20 px) and dimmed
    (brightness default 70); it returns the copy's id.
  - Acceptance (`media/frame.test.ts`, `agent/video-media.test.ts`,
    `export/video/composite.test.ts`): `a clip's fit, crop and filters become one CSS rule`,
    `the reader keeps a video's framing only in range`, `a video's framing is a known field of
the .glad and reads back`, `updateElement frames a video with
fit, crop and filters`, `addBlurredBackdrop puts a muted, blurred, covering copy behind
the clip`, `a cover clip fills its box in the video export` (its crop and blur too).
- Not here: transitions between two clips on one scene, time-stretching that keeps the
  pitch, reverse playback, colour correction beyond the picture filters, proxies for large
  files.

Acceptance (`video/media-clip.test.ts`, `export/video/audio-plan.test.ts`,
`export/video/*.test.ts`, `export/hyperframes/*.test.ts`, `agent/video-ops.test.ts`, E2E
`e2e/web/video-clips.spec.ts`): `a media element in a video plays from when it is shown
without a Play command`, `the source time for a frame follows offset and rate and loops
or holds at the end`, `trimming the left edge moves start and offset together and Alt
slips`, `splitting at the playhead makes two elements that play on without a jump`, `a
muted clip is silent and a faster clip's sound is resampled`, `the export draws the
clip's frame for each time`, `HyperFrames keeps media start, rate, volume and fades both
ways`, `the media clip ops change the document through undoable operations`, `a video's
media clip is exported with its offset, rate and mute` and `a media clip plays from its
offset at its rate` (`export/html/html.test.ts`, `runtime.test.ts`), `a dropped
video becomes a clip the scene's length` (E2E), `trimming and splitting a video on the
timeline` (E2E), `a trimmed, sped-up clip exports with its sound` (E2E).

## 12. 3D clips

Fourth step (2026-11-12, the 3D line; [scene3d.md](scene3d.md), Phase 2: 3D in the other
editors › Video, which defines the clip and its drawing). A 3D model element
([scene3d-embed.md](scene3d-embed.md)) on a scene of a video document is a **3D clip**:
its model's animation plays and its camera turns while it is shown.

- **Adding.** Elements › 3D models (Insert 3D model, From the model library), as in Design
  and Slides; no new control. It takes no time of its own: it shows for the whole scene
  until its time bar is trimmed (section 3). Which animation plays is chosen in the 3D
  editor (Edit in 3D editor); `turn` is set by the AI (`setModel3dCamera`, `turn`) or in
  the toolbar.
- **Turn speed** (owner decision, 2026-11-12): selected in a video document, a 3D model's
  toolbar (`Model3dControls`) shows a number field "Turn speed (°/s)"
  (`components/video/TurnField.svelte`, loaded only in a video document): the element's
  `turn` in degrees a second, −360 to 360 (`clampTurn`; a value beyond is clamped), 0 for
  no turn (the field then removes `turn`). A change is one undo step, through the AI's own
  op (`applyModel3dOp`, `setModel3dCamera` with `turn`, loaded when the value changes).
  Every output follows it: the preview stage, the MP4, WebM and GIF exports and the HTML
  and HyperFrames exports; a model with turn 0 and no animation stays its poster in all of
  them.
- **Clock.** Its motion runs from its `time.start` (else its group's, else the scene's
  start); an entrance still plays over it, as over any element. A 3D model that neither
  animates nor turns (`modelMoves`) is its poster, as in a deck.
- **Timeline.** Its row is an element row (time bar and effects); nothing more.
- **Preview** (`components/video/stage-model3d.ts`, used by `StageScene.svelte`): while
  the stage shows a scene with a moving 3D model, the stage loads
  `@gladoffice/scene3d-core/embed/clip` with `import()`, opens one clip per such element
  at the element's size on the stage (times the device pixel ratio, at most 2048 pixels a
  side) and puts the clip's canvas over the poster, drawn at the element's clock for the
  stage's time on every seek and while it plays. The clips close when the stage closes or
  the scene leaves it; a clip that cannot open (no WebGL) leaves the poster.
- **Export** (`export/video/`): a moving 3D model is a layer of its own, as a playing
  video clip is (`split.ts`, `LayerMeta.media`, with `LayerMeta.clock` its clock's start
  in ms); `sampleAt` gives it its seconds on its clock (none before it starts), and the
  frame loop (`run.ts`) draws `openModelClip`'s frame at the element's size in output
  pixels in its box, in the worker (WebGL on an OffscreenCanvas) or on the page. A clip
  that cannot open draws its poster and the export's notice says so (`poster`, as for a
  video clip that cannot be decoded). The GIF export draws it too.
- **HTML and HyperFrames exports** (decided 2026-11-12): a moving 3D model plays live there
  too, with the exported websites' own viewer (`js/model-viewer.js`, the same file as
  scene3d-embed.md's Live 3D on exported websites, `model3d/site/viewer.ts`; three.js
  inside, no outside request). Only an export with a moving 3D model carries the viewer and
  the GLBs (`model3d/site/clips.ts`, loaded on use): the HTML folder as `js/model-viewer.js`
  and `assets/model-n.glb`, the single HTML file with the viewer inlined and the GLB as its
  data URL, the HyperFrames zip as `js/model-viewer.js` and `media/model-n.glb` (the
  composition's only script). The model's box keeps its poster, which shows before the
  clock starts and without WebGL or script; the page's layout is unchanged (CSS).
  - **Clock.** The box carries a CSS animation, `artboard-model3d-clock` (600 s, linear,
    `both`), and the viewer reads its time: no clock of its own. In the HTML export the
    deck runtime shows a scene by making its slide visible, which starts the animation, so
    its time is the scene's; its delay is the model's clock start (`time.start`, else its
    group's, else 0), as in the preview. In HyperFrames, which seeks CSS animations at the
    time local to the closest `data-start` ancestor (the element's clip, else the scene's),
    the delay is 0. Pausing the page's motion pauses it too. The clock runs 600 s (`CLOCK_MS`): a 3D
    clip on a scene longer than 10 minutes holds its last pose after that.
  - **Pose.** For `s` seconds on the clock the viewer plays what the 3D editor plays,
    planned from the GLB (`model3d/site/clip-plan.ts`, checked against core's
    `openModelClip`): the scene clip when it has keys, else the playing model clips (a plain
    GLB its first), each trimmed, at its speed, looped or held, at `s` modulo the loop; the
    camera is the element's turned by `turn` · `s` degrees (`turnedCamera`), or, when the
    GLB's active scene camera is a perspective camera with keys in the scene clip on the
    camera or any of its ancestors, that camera posed at the same time, `turn` ignored (scene3d.md, Phase 2 › Video, The scene's
    camera; the `camera` of `clip-plan.ts`'s plan, checked against `openModelClip`). The clip takes
    no pointer input (a deck's click still turns the slide).
  - **Look** (the HyperFrames fidelity test, 2026-11-12): the clip is lit as core's stage
    lights the preview and the MP4 (`openModelClip` on `openStage`): the GLB's own lights,
    else core's neutral rig with its key light placed for each frame's camera
    (`neutralRig`, `placeKeyLight`, `sceneSphere` of `@gladoffice/scene3d-core/view/rig`,
    the same code, not a copy; `model3d/site/clip-lights.ts`), every mesh casting and
    receiving the soft shadow, PCF shadow maps, Neutral tone mapping, no light of the
    website viewer's own (the rig joins the scene only when the GLB has no light: an empty
    `add()` makes three.js log an error). The website's interactive mode keeps its own light. While the
    model is drawn, its poster picture, or the stand-in of a model without one, is hidden.
  - HyperFrames' renderer loads the GLB from the zip's folder (`media/model-n.glb`, checked
    with the folder served locally and its CSS animations seeked as the runtime seeks them);
    where it cannot (or has no WebGL), the frame shows the poster, as before.
- **Outside agents** (owner-approved 2026-12-11, from an outside agent's trial, which had to
  base64 a GLB into its ops, got a 40 px stand-in cube from `render` and a HyperFrames zip
  without the model). `addModel3d`'s `src` takes a model-library id as `model:<id>` (the
  ids `model3d search` and `model3d_library_search` give; the shell reads the library's GLB
  before the batch: the CLI from the fetched library, the app from our own origin, as a
  template's library models) and, in the CLI, a local `.glb` path of at most 50 MB (a larger
  one is refused, naming the limit, before it is read); anything else is refused
  with "a 3D model is a GLB (binary glTF): give a GLB data URL, model:<id> from the model
  library, or (CLI) a .glb file; convert .gltf, .obj or .stl to GLB first". The CLI's design
  page draws every 3D model's poster that is missing or stale before it renders or exports
  (as the editor draws it when it shows the element), so `render`, the PNG, PDF and HTML
  exports and the MP4's still models show the model, never the stand-in. The CLI's
  HyperFrames export carries the viewer and the GLB of a moving model as the app's does
  (the composition's page has the secure origin that serves the viewer). `design read`
  shows a 3D model's `turn`. The CLI starts its browser with software WebGL allowed
  (`--enable-unsafe-swiftshader`, as Playwright does): Chrome no longer falls back to it by
  itself, so on a machine without a GPU (a CI runner, a server) every model stayed its
  stand-in; its page reaches no network. A 3D model whose poster cannot be drawn (no WebGL)
  and a
  video without a poster outside a video document are still a placeholder box there: the
  result of `render` and of every export says so by element id (warning `stand_in`).
  `guide search "3D model"` (or `glb`) finds the 3D model ops: the words typed always
  count, also a digit-led word the template lexicon would trade for its concepts, and an
  op's name is also split before a digit, so `guide search "3d"` ranks `addModel3d` among
  its first three. `render --time` (and `--frames`) draws a moving 3D model at that
  moment on its clock, as the preview stage does, not at its starting pose. Acceptance
  (`packages/cli/tests/guide-search.test.ts`: `ranks addModel3d among the first matches
of "3d"`; `packages/cli/tests/design-video-model3d.test.ts`: `render --time turns a turning
3D model`). Acceptance (`agent/model3d-ops.test.ts`,
  `packages/cli/tests/design-video-model3d.test.ts`): `addModel3d refuses what is not a GLB
and says what it takes`, `the in-app agent reads a library model before the batch`, `design
read shows a 3D model's turn`, `addModel3d takes a
library id and a .glb path in the CLI`, `render draws a 3D model added by the CLI, not its
stand-in`, `render says which element it draws as a placeholder box`, `the CLI's
HyperFrames export carries a moving 3D model's viewer and GLB`; `packages/cli/tests/guide-search.test.ts`
  `finds the 3D model ops of a design by "3D model"`.
- **Budgets.** Nothing of three.js or of core (`./embed` included) is in a video's first
  open (Design's first open and the timeline's chunks): `tools/check-web-build.mjs`,
  `model3dLazyErrors`. Whether a 3D model moves is asked of artboard's at-rest copy
  (`model3d/moves.ts`: `glbBytes`, `modelMoves`, checked against core's).

Acceptance (`export/video/model3d.test.ts`, `components/video/stage-model3d.test.ts`,
`tools/tests/check-web-build-lazy.test.mjs`): `a moving 3D model in a video is a layer of its
own with its clock`, `a still 3D model and a 3D model in a deck stay in their layer`,
`a 3D clip's frame is drawn at its seconds on its clock and its poster before`,
`the Turn speed field sets a 3D clip's turn in one undo step and only in a video`
(`components/video/turn-field.test.ts`), `every export follows a 3D clip's turn speed`,
`a 3D clip that cannot open draws its poster with the notice`, `the preview stage draws
a moving 3D model's frame at the stage's time over its poster`, `three.js and the 3D clip
stay out of a video's first open`, `the exported viewer plays what the 3D editor plays, with
the same loop`, `a model clip's time follows its trim, speed and loop`, `the clip's clock is its box's CSS
animation, less its delay` (`model3d/site/clip-plan.test.ts`), `the clip's lights are core's stage lights for the same frame`, `a
model without a poster hides its stand-in while it is drawn` (`model3d/site/clip-lights.test.ts`), `a moving 3D model plays in the HTML export on the
scene's clock and a still one stays its poster` (`model3d/site/clips.test.ts`), `the
HyperFrames export carries the viewer and the GLB only for a moving 3D model`
(`export/hyperframes/model3d.test.ts`); in the browser (`e2e/web/video-model3d.spec.ts`): `a 3D
model in a video plays its animation and the exported MP4's frames change`;
(`e2e/web/video-model3d-html.spec.ts`): `a 3D model in a video plays live in the exported HTML
file`, `the HyperFrames export of a moving 3D model loads its GLB from its folder and draws the
model after a seek`.

## 13. Remotion project export

Owner request (TODO Beta, 2026-11-12); the decisions below are the implementer's. A video
document or a deck exports as a ready-to-run [Remotion](https://www.remotion.dev) project: a zip the
user unpacks, installs and runs with Remotion themselves. We never run Remotion, never
depend on it and copy no Remotion code; the project is written from Remotion's public
documentation (remotion.dev/docs: `brownfield`, `composition`, `sequence`, `absolute-fill`,
`use-current-frame`, `interpolate`, `html5-audio`, `html5-video`, `img`, `static-file`,
`register-root`, `delay-render`, `react-19`, read 2026-11-12; `transitions/transitionseries`,
`transitions/timings/lineartiming` and the `fade`, `wipe`, `iris` and `none` presentations,
read 2026-12-10). Remotion's licence
(remotion.dev/license) is free for individuals and companies of up to three people and
needs a company licence otherwise; the generated README says so first.

- **Where.** Export dialog, video documents and decks (`exportsToRemotion`): "Remotion
  project (.zip)" (`export/remotion/`, loaded with `import()` when chosen, as HyperFrames;
  nothing of it in any first open); the workspace control's `exportAs('remotion')` and Batch
  convert likewise. The CLI and MCP `convert x.glad --to remotion` (a `.pptx`, `.pptm`, `.ppsx` or `.potx` deck too) run the same `exportRemotion` on the CLI's design page in the local
  browser and write `<name>-remotion.zip`; a design, website or app refuses with
  `unsupported`; what is left out is `detail.lossy`.
- **Files.** `package.json` (scripts `studio` and `render`; dependencies of the generated
  project only, pinned exactly: `remotion` 4.0.543 and `@remotion/cli` 4.0.543 as the
  docs' brownfield page installs them, `react` and `react-dom` 19.0.0 as its React 19
  page lists them), `tsconfig.json`, `src/index.ts` (`registerRoot`), `src/Root.tsx` (one
  `Composition`, id `Video`, the document's size, 30 fps, `durationInFrames` the sum of the
  scenes' frames), `src/Video.tsx` (the scenes chained as `<Sequence from durationInFrames>`,
  the sounds, the captions, the fonts' `@font-face` rules), `src/scenes/Scene<n>.tsx` per
  scene, `public/media/…` (pictures, posters, clips, sounds) and `public/fonts/…` (as the
  HTML export carries them, with their licences), `README.md` (what it is, `npm i`,
  `npx remotion studio`, `npx remotion render`, the licence note, what is approximated and
  what was left out).
- **Frames.** A time `ms` is frame `round(ms · 30 / 1000)`. A scene starts at its own start's
  frame, as the sounds and captions do, so rounding never drifts them apart; a scene shown
  for no time still gets one frame (a `Sequence` lasts at least one) and the next starts a
  frame later, catching up after. Its `Sequence` lasts its own frames plus the next scene's
  transition (it stays under it, as in HyperFrames); a transition never lasts longer than
  the scene it enters.
- **Scenes.** Each scene is the HTML export's page markup (`renderPageMarkup`) turned into
  real JSX by walking the parsed markup (no `dangerouslySetInnerHTML`; the markup is parsed
  through the svelte-html Trusted Types policy): `style` strings become style objects,
  attributes their React names, text a string literal, pictures `<Img src={staticFile(…)}>`,
  any `url(…)` of a carried file a `staticFile` call. An embed is its placeholder card, as in
  the HyperFrames export: the project asks no outside address. An element with a time is wrapped in
  `<Sequence from durationInFrames layout="none">`.
- **Motion.** Each scene's timeline is sampled with the sampler (`sampleTimeline`) at every
  frame, as the HyperFrames writer samples it. An element whose motion moves only opacity,
  position (px or %), scale and rotation gets those as `interpolate(frame, [frames…],
[values…], clamp)` on the scene's `useCurrentFrame()` (points on a straight line between
  their neighbours dropped), written as the same `opacity`, `translate`, `scale` and
  `rotate` properties the keyframes write. A width or height that changes alone (`wh`) is a
  `transform` after the element's own turn. Text played by letter (2026-12-31) or by word (2027-01-01)
  whose letters move only those, their own width and height, size, weight, underline or colour is written
  with a `<span>` each, with its own style (`export/remotion/letters.ts`); the effects by letters of one
  text must all split it alike. Anything else (clip paths,
  filters, turns in perspective, squash, text by lines or in clips, pieces, parts, count ups) shows the element
  statically for its window, as the markup draws it, and is listed as left out. A scene's
  transition is drawn as below.
- **Transitions.** Without any transition the scenes chain as `<Sequence from
durationInFrames>`. When a scene enters with one (of at least one frame), the scenes chain
  as `<TransitionSeries.Sequence durationInFrames>` in a `<TransitionSeries>` of
  `@remotion/transitions` (added to the generated `package.json` at the same version as
  `remotion`, never to ours), each transition a `<TransitionSeries.Transition>` of the
  transition's frames before its scene; a scene's sequence still lasts its own frames plus
  the next scene's transition, so the scenes start where the plain chain starts them and the
  composition lasts the same. Presentations: fade (not through black) → `fade()`; wipe and
  uncover from a side → `wipe({ direction: 'from-<side>' })`; circle → `iris({ width,
height })`; each with `linearTiming({ durationInFrames, easing: Easing.bezier(…) })` of
  the transition's own cubic curve. Any other transition is `presentation={none()}` with
  `linearTiming` and the scene interpolates itself over it when it moves only opacity,
  position, scale and rotation (dissolve, push, parallax push, cover, zoom, newsflash,
  shared axis, fade through); else the scene cuts in and the transition is listed. A Morph
  plays as a fade and is listed.
- **Decks.** A deck plays as the video export plays it (`planVideo`): hidden slides
  skipped; a slide with its own timing (`advanceAfter`) stays it, its click builds starting
  as the show would play them; a slide without stays 5 s, or until 1.5 s after its last
  animation, its builds one second after the one before has ended; a slide shown for no time
  gets one frame. The builds are the scene's motion (above). Each `Scene<n>.tsx` starts with
  `// Slide n` and the slide's speaker notes as `//` lines (every line terminator, U+2028
  and U+2029 included, starts a new comment line, so no note can end the comment). Slides
  are named `Slide n` in the sequences and the notice. The README says the slides play on
  their own and how their times are chosen.
- **Fly-through.** A deck or video with a fly-through that is not `flat`
  (fly-through.md, 14) writes its camera as the slides' planes on one shared canvas, the
  composition's frame (`export/remotion/fly-through.ts`). The export loads the kind's planes
  (`flyThroughPlanes`, as the video export does). The move a slide enters with
  (`PlannedPage.move`) overlaps the slide before as a transition does, as a
  `<TransitionSeries.Transition presentation={none()}>` of the move's frames. At every frame
  of the move, the driver the video export plays (`t = moveT(track, from, to, u · full)`,
  `flyThroughDrive`) gives each stop's plane (`planes(t)`). Its transform is reduced to the
  2D matrix the video export draws with (`planeMatrix`), and its opacity and stacking are
  taken as they are. The arriving slide's scene writes them over its first frames and the
  leaving slide's over its last. Each is written as `transform: matrix(a, b, c, d, e, f)`
  with `transformOrigin: '0 0'`, `opacity` and `zIndex` (rounded), each part an
  `interpolate()` of the scene's frame (points on a straight line dropped). At rest a
  slide stays its full frame. On a 2D canvas (`slides: 'canvas'`) it stays its plane at its
  own stop; a stop without a board there (a camera stop's overview) fills the frame, as the
  video export draws it, and keeps that through a move it has no board in. A stop out of view at a frame is hidden where it next shows, so it never jumps
  through the frame. Each slide's world is its still (`flyThroughStillsFor`, as the HTML
  export draws it), a file `public/media/world-<n>.<ext>`.
  - **A flat world** (the 2D canvas kind, no depth) is one picture under one camera, so the
    world moves between the stops: each scene's still is an `<Img>` in a `<Sequence>` over
    the scene's frames, under the slides, never inside them. Its transform is the camera at
    the frame's driver times the inverse of the camera at its own stop (the still was taken
    there): `matrix(camera(t) · camera(stop)⁻¹)`, `camera(t)` the world's 2D matrix to the
    frame (`nodeMatrix(cameraAt(…, t))` at the world's origin, the code the stills and the
    video draw with), written as `interpolate()` of the composition's frame. The arriving
    still fades in over the move above the leaving one. Near a wide zoom-out the still's
    edges show the black behind it.
  - **Any other world** (strip, road, space, a 3D model, the fixed kind, a canvas with
    depth) is drawn in layers or in depth, not one picture: each slide shows its still behind
    it, moving with the slide, listed once as "Fly-through".
  - **Zoom reveal** (fly-through.md, 11.3): a revealing stop's elements (`revealing`, the
    ids `videoFlyThrough` gives) get `opacity` at `revealAt(track, t, stop)` of each frame's
    driver, an `interpolate()` of the scene's frame, times their own build opacity: they fade
    in as the camera arrives and out as it leaves, by the camera, as the video export draws
    them. Zoom reveal changes only opacity, so no scale is written.

  Without the kind's planes (a writer called without them), the slides cut and
  "Fly-through" is listed.

- **Sounds.** The HyperFrames writer's list (`compositionSounds`: audio clips, background
  music, effect and transition sounds, audio elements' plays) as `<Html5Audio>` (the
  documented name of what was `<Audio>`) in a `<Sequence>` at the sound's start for its
  length: `trimBefore` the offset in frames (`startFrom`/`endAt` are deprecated since
  4.0.319; the `Sequence` ends the clip), `playbackRate`, `loop`, `volume` a number, or with
  fades an `interpolate` of the composition's frame.
- **Video clips.** A video element is `<Html5Video>` in a `<Sequence>` over the window it
  plays (from its Play to its Pause or Stop, else its time) with `trimBefore` its offset,
  `playbackRate` its rate, `muted` when its clip is muted or it never plays, `volume` its
  volume with its fades interpolated, `loop`.
- **Captions.** Each cue (`cueClips`) is a `<Sequence>` over its window holding the caption
  page the HTML export draws (`captionPage`): absolutely positioned text with its plate.
- **3D clips.** A 3D model shows its poster picture; a moving one is listed as left out.
- **Fonts.** The `@font-face` rules in a `<style>` of the video, their files in
  `public/fonts/`; the video holds its first frame (`delayRender`) until
  `document.fonts.ready`.
- **Notice.** The dialog's toast names the elements left out ("Exported. Some motion is
  left out: …"), as the HyperFrames export's does.
- **Command line and MCP** (2026-12-24). `convert clip.glad --to remotion` runs the same export on
  the CLI's design page and writes `<name>-remotion.zip`; `detail.lossy` names what is left out
  (`packages/cli/tests/conversion-matrix.test.ts`, `glad→remotion`).

Acceptance (`export/remotion/write.test.ts`): `a video exports a Remotion project with its
files`, `the composition lasts the sum of the scene frames and the scenes chain as
sequences`, `a fade and a move become interpolate ranges on the scene's frame`, `an
element's time becomes a sequence`, `audio clips become Html5Audio with trim, volume and
fades`, `a video clip keeps its offset, rate and mute`, `captions show for their cue
windows`, `what does not map is left out and listed`, `text played letter by letter has a span
and a style for each letter`, `media and fonts are copied into public`, `the generated TSX parses`, `scenes without transitions chain as plain sequences`;
decks: `a deck exports a Remotion project: each slide a sequence for its timing`,
`transitions become TransitionSeries presentations, or play on the slide over none()`, `a
transition nothing draws cuts in over none() and is listed`, `click builds play as automatic
steps on the slide's frame`, `speaker notes become comments that no line of them can end`,
`slides start on their own time's frame, as the sounds do`, `a deck's sounds play on the
deck's clock`, `the deck's TSX type-checks and its tree matches the
snapshot`; `letters.test.ts`: `by %s (inline: %s), %s is cut once`; `one-side.test.ts`: `a width or a height that changes alone is written along the
sides of the shape, turned or not`; fly-through: `a fly-through's move becomes the slides' interpolated planes on the
shared canvas`, `a stop without a board fills the frame at rest`, `a flat world is one layer
under the slides, moved by the camera's inverse`, `zoom reveal fades the stop’s elements in
as the camera arrives`, `a fly-through deck's world stills land in public/media`, `a flat
canvas deck's world stills are the layer under its slides`, `without the kind planes a
fly-through deck cuts and is listed`; CLI and MCP
(`packages/cli/tests/design-exports.test.ts`): `convert glad→remotion and pptx→remotion write
a deck as a Remotion project` (a `.potx` too), `the MCP convert tool exports a deck as
a Remotion project`, `convert refuses a Remotion project of a design`; E2E
(`e2e/web/video-remotion.spec.ts`, Chromium): `the Export dialog downloads a Remotion project
of a video` (its files, the composition's length, and the page root's size and background in
the scene, which jsdom does not serialise), `the Export dialog downloads a Remotion project
of a deck`.

## 14. Light fields

Owner request, 2026-11-21 (`tmp/openmotion-compare/REPORT.md`): the abstract hero shots
outside AI films make (many glowing lines whose shape changes every frame, a camera flying
through them, light that adds up and blooms) as a document element, declarative and
deterministic. Data only: no code in a document, no GSAP, no WebGL, no three.js.

- **The element.** `LightFieldElement` (`type: 'lightfield'`, `types-lightfield.ts`): a box
  like any element (selected, moved, resized, rotated, timed, animated) holding a `field`:
  `layers` (at most 8), a `camera`, `bloom`, `exposure`, `flash`, a `background` colour
  (absent: see-through), a `blend` (`light` or `ink`, below), a `seed`, a `still` moment,
  a `speed` (below) and `keys`. The video ops add one, and since 2026-11-26 the Elements
  panel's Insert light field does in every artboard editor (editors/design-objects.md,
  Light fields). A deck, a
  design, a website or an app holds one from a template, a paste, a file or that panel and plays it live
  in Present, the presenter view, the Animate panel's page preview and the exported HTML,
  and shows its picture everywhere else (editors/design-objects.md, Light fields; owner
  request, 2026-11-25). Its name in the UI: "Light field" (a template gives its layer no `name`, so the layers
  list shows that name in the UI language).
- **Layers.** `strands` (`count` strands of `points` points, drawn as lines), `dust`
  (`count` seeded specks) and `glow` (a soft round light at a point). A strands layer's
  `form` is one of five formulas (`lightfield/forms.ts`), each a pure function of the
  strand, the point along it, the layer's numbers and the seconds:
  - `ribbon`: strands side by side across `spread`, `length` long, waving (`amp`, `freq`,
    `phase`, `flow`, `phaseSpread`) and twisting about their length (`twist`, `spin`); seen
    end on (`ry` 90) it is a vortex and a tunnel the camera flies down; `reveal` grows it
    from a point (0) through a hair line (all strands on one line while `spread` and `amp`
    are 0) to its whole length;
  - `tunnel`: strands round a tube of `radius` along z, waving and twisting;
  - `vortex`: strands spiralling from a rim of `radius` into its centre, `twist` turns,
    the centre `depth` behind;
  - `rings`: orbit rings of `radius` (the rings fill `spread` of it) whose planes lean
    apart by `tilt`, each turning at its own seeded speed (`turn`), waving round (`wobble`);
    with `tilt` 0 and `radius` keyed up from 0 they burst out to a ring;
  - `grid` (`lightfield/grid.ts`): a straight-line wireframe tube along z with a rectangular
    cross-section, `spread` half its width and `radius` half its height, `length` half its
    length. Of its `count` strands, `freq` rings a 1000 units (`round(2 × length × freq /
1000)`, at most `count` − 4) are cross rings (closed rectangles, corners kept) evenly
    along z; the rest are straight longitudinal lines spread evenly round the rectangle's
    four walls from a corner, by its written size (keyed `spread` and `radius` move the
    walls and their lines with them: the floor keeps its lines as it narrows; 68 strands,
    640 × 360, `length` 2680, `freq` 3.36: 50 lines and 18 rings, as film 01). The rings travel `phase` + `flow` × seconds units towards +z
    and come back at the far end (one ring gap apart, fading in and out within 170 units of
    either end), so `phase` keyed with the camera's speed curve is the rush; `reveal`
    scales the cross-section (0: every line on the axis, seen end on a dot), `spin` and
    `turn` turn it about z; `amp`, `twist`, `wobble` are not read. Keying `spread` down
    squeezes it into a slit (then key `alpha` down too, about 0.22 + 0.78 × share^0.7, as
    the lines pile up).
    Every form takes `reveal`, `stagger` (each strand's reveal lags the one before),
    `gather` (everything drawn into the layer's centre: converge to a point), `blast`
    (thrown out from it), the layer's centre `x y z` and turn `rx ry rz`. Dust lies in a
    `sphere`, on a `shell`, on a `disc` or flies out in a `burst` (`blast`), twinkling.
    Colours: 1 to 8 stops spread over the strands (or specks). A strand's light fades at its
    ends and close to the camera; its width follows its depth. Every ninth strand is brighter
    (the "hero" strands of the reference film).
- **Sampled targets, converge, flow and trails** (dust; `lightfield/targets.ts`, `flow.ts`,
  `specks.ts`, `sample.ts`). A dust layer's `from` and `to` are descriptions, never code: a
  text (`text`, `font` (absent Inter), `weight`, `size` and `tracking` in units) or a picture
  or SVG already in the document as a data URL (`picture`, its opaque pixels, in a box of
  `width` × `height` units, absent 540 high), its ink centred `x y` units from the layer's
  centre, flat, facing the default camera. The page samples each one where fonts and pictures
  are at hand (the stage, the element's picture, the export's page side: `sampleField`): the
  mask drawn on a canvas, then a jittered grid over it (cell √(area / count), one seeded point
  a cell kept by the mask's alpha), made exactly `count` points, sorted by x, cached by the
  description and the count. The points reach the drawing as data (`FieldSamples`; in an
  export inside the clip view the worker takes, as Float32Arrays); the drawing never samples.
  The specks lie on their samples of `from` (instead of `shape`); `converge` (0 to 1, keyed)
  brings each one from its place (after flow, scatter and the layer's moves) onto a sample of
  `to`, the leftmost speck to the leftmost sample, on a closing spiral of `spiral` radians,
  each speck's start lagging by its target's x as `stagger` says (left to right); a speck with
  a target takes its colour by the target's x. A seeded flow carries the specks: curl noise of
  `curl` units a second (its rms), largest whirl `curlScale`, `octaves` 1 to 3, plus a `swirl`
  about the layer's centre (units a second at `radius`, on an ellipse 1.6 times as wide as
  tall, negative clockwise) and a soft rim beyond 1.35 radii that draws them back. Each speck's
  path through it is worked out once (RK2, a knot every sixth of a flow second, cached; at most
  about 32 MB a layer, then it holds) and read with Catmull-Rom at its flow time: the integral
  of the keyed `wind` since the keyed `front` (an x in units) passed its x, so the same moment
  always gives the same places with no state kept between frames; specks right of the front
  are not drawn yet. `scatter` lets each speck wander off its path (a cloud, not a ribbon).
  `trail` seconds of each speck's path are drawn behind it (its place that much earlier, so
  the length follows its speed), fading out; a trail longer than 18 px spreads the same light.
  `curl`, `curlScale`, `swirl` and `octaves` shape the paths and are never keyed.
- **Dust is drawn into a float buffer**: every speck a square of its size added with its
  coverage of each pixel (as `fillRect` would), each trail a dot a pixel back along it, into a
  Float32 buffer over the box the specks light, written with one `putImageData` and added to
  the layer. Measured at 1080p against a `fillRect` a speck and a stroke a trail: 30 000 specks
  with trails about 3 times faster, without trails about 1.5 times, 8 000 still faster; at
  4 000 specks or fewer without trails (the orbit recipe's 3 000 shell lights the whole frame,
  which the buffer would write) a `fillRect` each stays, as cheap or cheaper there.
- **Camera.** A perspective camera at `x y z` looking at `tx ty tz` with a vertical `fov`
  and a `roll`; up is +y. World units: from the default camera (0, 0, 1400, looking at the
  origin, fov 42) one unit at the origin is one pixel of a 1080 pixel high frame, at any
  element size (the drawing scales with the box's height).
- **Speed** (`field.speed`, 0.25–4, absent 1; owner-approved fix, 2026-11-26, for the light
  field panel's Speed): how fast the field's own clock runs against the element's. `fieldAt`
  (`lightfield/params.ts`) takes the element's ms, multiplies it by `speed` and works out
  everything from that field time: the keys' `at`, the strands' `flow`, the layers' `turn`,
  the dust's flow, wind and trails (a trail looks back that many field seconds, so
  `fieldAtClock` takes field time and does not scale it again) and the `still` moment, which
  is on the element's clock like every other ms. Every renderer reads the field through
  `fieldAt`, so the preview, the editing picture, Present, the HTML export and the video
  export agree. It does not key (a keyed speed would make time run backwards); `sanitizeField`
  clamps it, `setLightField` and `addLightField` take it.
- **Keys.** Every number but `count`, `points` and `seed` keyframes: `keys` maps a path
  (`camera.z`, `bloom`, `exposure`, `flash`, `layers.<n>.<number>`) to keys `{ at, value,
ease? }`, `at` in ms on the element's clock (from its `time.start`, else its group's,
  else the scene's start, as a 3D clip's clock, section 12); between two keys the value
  eases with the first key's `ease` (an easing id of the motion engine, `easing()`), before
  the first and after the last it holds. The element's own effects (entrances, keyframes
  effect, time) work on its box as on any element.
- **Drawing** (`lightfield/draw.ts`, Canvas 2D): each layer projected through the camera
  onto a see-through layer the size of the output, strands as polylines whose alpha follows
  them in steps (a strand's neighbouring pieces of the same alpha step, 16 steps of the
  alpha's square root with a per-strand offset so no step lines up across strands, and of the
  same width, in eighth pixels, are one stroke; a piece whose ends differ by more than a sixth
  of the brightest keeps its gradient, alone, as a step there would line up across strands
  seen end on). Strokes are never shared between strands: overlapping strands add up
  (`lighter`), which one stroke over several would lose; then bloom in two levels (the layer drawn a
  quarter and a twelfth of its size, blurred, added back over the sharp layer, `bloom` times
  as strong); then `flash` (a warm white over everything). Randomness only from `seed`
  (`mulberry32`), never `Math.random` or the clock: the same moment gives the same pixels in
  the preview, the editor and every export.
- **Ink** (`blend: 'ink'`; absent `light`): a light field drawn on a pale ground (a paper
  page, film 05's glass fibres on #e7e3e2), where added light washes pale colours to white
  and multiply turns them black. Its layers are drawn normal-over (`source-over`, never
  `lighter`), each piece's alpha capped at 0.6 (hero strands and `exposure` included), and
  no bloom; its `background`, `flash` and keys are as for light (depth of field's softer
  layers are laid over the same way).
- **Depth of field** (`lightfield/dof.ts`, the camera's `focus` and `aperture`, both keyed:
  `camera.focus`, `camera.aperture`). `focus` is the distance from the camera that is sharp
  (default 1400); `aperture` the blur, in px of a 1080 px frame, of light far behind it
  (0 to 200, default 0). Light `d` from the camera has a circle of confusion of
  `aperture × |d − focus| / d` px, so nearer light blurs more. Each strand piece (by its
  middle's depth) and each speck goes into one of three blur classes: sharp (the full-size
  layer, as without depth of field), soft (circle 6 px: a layer half the size) and very
  soft (circle 0.7 × aperture, from 18 to 64 px: a quarter the size). A piece in the middle
  half of the way between two classes' circles is drawn in both, its light split by weight,
  so nothing pops as the focus moves. Strokes stay per strand: a strand's runs go to the
  class of their piece, each class's runs merged as on the sharp layer. Each smaller layer
  is blurred once (σ its circle over 3) and added to the sharp layer before the bloom. A
  speck whose circle is over 1.5 px is a bokeh: a round sprite (a flat disc with a faint
  bright rim) of diameter `hypot(size, circle)` on the half-size layer, its alpha spread so
  its light stays the square speck's (a small one, up to 6 px, a square there, rounded by
  the blur); its colour in eighths of the palette, one pre-drawn sprite each. Glows are
  drawn as they are. With `aperture` 0 nothing of it runs and the frame is drawn exactly as
  without it. Cost: at most three blur classes (the lesson of a six-layer depth of field
  whose stroke batches multiplied), never over 3 times the frame without it (measured at
  1080p, mean over frames: silk with a rack focus 0.8 times, with its pieces split between
  classes 1.2 times, the orbit field 1.6 times, a 12 000-speck dust disc with bokeh 1.6
  times; the most for one frame 1.9 times).
- **Safety.** A file's field is read through `sanitizeField` (`lightfield/params.ts`):
  numbers clamped to their ranges, at most 60 000 strand points and 30 000 specks a field,
  8 layers, 64 keys a number, colours `#rrggbb` only; a field with no layer drops the element.
- **Picture.** Where nothing plays (the editing canvas, thumbnails, PNG, JPEG, PDF, SVG,
  PPTX, print, the HTML export before its runtime draws and under reduced motion), the
  element is its `still` moment: the editing
  canvas draws it and stores it as `poster` (a PNG, no undo step, `posterOf` the key it was
  drawn for), as a 3D model's poster; a page drawn without the editor (the CLI's render and
  exports) draws the still moment itself. An export that only takes pictures and finds no
  poster leaves the element out with its notice.
- **Preview** (`video/stage-lightfield.ts`, from `StageScene.svelte`; the CLI's frame renders use it too): the stage
  loads the drawing with `import()` when the scene shown has a light field, puts a canvas
  over the element (its size on the stage times the device pixel ratio, at most 2048 a side)
  and draws it at the element's clock for the stage's time on every seek and while playing.
  The element's own picture (`[data-lightfield]`) is hidden from the canvas's first frame
  until the canvas goes: a see-through field otherwise showed its still moment under every
  frame (found on a deck, 2026-11-25).
- **Frame renders** (the CLI's `render --time` and `--every`, the guide's frame-check loop):
  each light field is drawn at its clock for the frame's moment with the stage's drawing
  (`stageLightFields`, waiting with `settled()` for the drawing and its samples), as the
  export draws it, never its still picture. Acceptance (`packages/cli/tests/render-time.test.ts`):
  `render --time draws a light field at its clock, as the export does`.
- **Video export** (`export/video/`): a light field is a layer of its own, as a moving 3D
  model (`split.ts`, `LayerMeta.media`), whose frames the frame loop draws at the element's
  size in output pixels for its seconds on its clock (`lightfield/clip.ts`), in the worker or
  on the page; MP4, WebM and GIF alike. The video export of a design, a deck or a website draws
  it still, and its notice says so (`a light field that stands still in the video is named`,
  `components/dialogs/export-formats.test.ts`).
- **HyperFrames and Remotion exports**: the poster as a picture, listed as left out (it does
  not move there); no script is added.
- **Decks, designs, websites and apps** (editors/design-objects.md, Light fields): the same
  drawing, played live from the moment the page shows (`lightfield/play.ts`), in the app and
  in the exported HTML through a small runtime of our own built from these sources
  (`lightfield/runtime.ts`), carried only by exports that have a light field.
- **AI, the CLI and MCP** (the video op group, `agent/video-lightfield.ts`): `addLightField`
  (a page, an optional box, default the whole scene, and the field), `setLightField` (the
  field's fields given replace its own; `camera` merges) and `keyLightField` (one number's
  keys by path; null removes them). `design read` lists a light field with its layers' kinds
  and forms. The `video-motion` guide has a section on when to use one (hero, abstract, light
  and energy shots; never behind text that must be read) with recipes with numbers:
  silk ribbon, vortex and tunnel fly-through, orbit field with collapse, white flash and ring,
  the grid tunnel (unfold from a dot, rush, squeeze to a slit) and rack focus (depth of
  field), with a line on ink.
- **Cost.** A field draws at most 60 000 strand points and 30 000 specks (`sanitizeField`):
  about 1 s a 1080p frame at worst on one core; the guide asks for at most about 30 000
  (the silk recipe, 26 400 points: about 0.45 s a 1080p frame; the orbit field about 0.2 s;
  the grid rush, 68 × 29 points but about 650 strokes as its lines fade with depth: about
  0.15 s; the word-to-word recipe, 30 000 specks flowing with trails, about 0.05 to 0.13 s).
- **Budgets.** Nothing of the light field's drawing is in any first open: the stage, the
  export, the show and the element's picture load `lightfield/draw.ts` (with `specks.ts`,
  `flow.ts`) and `sample.ts` with `import()`, and the HTML export loads the runtime's text
  only for a document that has a light field (`tools/check-web-build.mjs`).

Acceptance: (`lightfield/params.test.ts`) `a file's light field is clamped, capped and its
keys kept to known paths`, `a keyframed number eases between its keys and holds outside them`;
(`lightfield/forms.test.ts`) `each form puts its strands where its formula says`,
`gather draws a layer into its centre and reveal 0 is a point`;
(`lightfield/grid.test.ts`) `a grid's lines lie on its rectangle's walls and its rings are
closed rectangles`, `a grid's rings travel with phase and come back at the far end`, `a grid
unfolds from a dot and squeezes to a slit`;
(`lightfield/draw.test.ts`) `the same moment draws the same frame` (the canvas calls hashed),
`a light field draws with lighter and two bloom levels`, `ink never uses lighter, draws no
bloom and caps its alpha`, `aperture 0 draws exactly as without
depth of field`, `depth of field draws out-of-focus light on two smaller layers, each blurred
once`; (`lightfield/dof.test.ts`) `the circle of confusion is 0 at the focus and grows away from
it, faster in front`, `a piece between two blur classes is split by weight, and only near the
middle`, `an out-of-focus speck becomes a bokeh sprite that keeps its light`;
(`lightfield/params.test.ts`) `the camera focus and aperture key, clamp and default to all sharp`,
`speed multiplies the field's clock, clamps to 0.25 to 4 and defaults to 1`;
(`lightfield/draw.test.ts`) `a field at speed 2 draws at ms exactly as speed 1 at twice the ms,
trails included`; (`agent/video-lightfield.test.ts`) `addLightField and setLightField take speed`;
(`video/stage-lightfield.test.ts`) `the preview stage draws a light field at the
element's clock over its box`, `the preview stage samples a light field's targets before
drawing it`, `the preview stage hides the element's picture while its canvas is over it`;
(`lightfield/targets.test.ts`) `a target is sampled on a jittered grid into exactly
n points sorted by x`, `a target is a text or a picture data URL, never a web address`,
`converge brings each speck onto its target left to right on a closing spiral`, `a dust layer's
specks lie on their samples of from and converge onto those of to`; (`lightfield/flow.test.ts`)
`curl is the flow’s rms speed and a positive swirl turns counterclockwise`, `the same moment
gives the same places, however the paths were worked out`, `wind keys integrate into flow time
and the front releases specks left to right`; (`lightfield/specks.test.ts`) `specks and their
trails are added into one buffer over the box they light, written once`;
(`export/video/lightfield.test.ts`) `a light field's targets are sampled on the page and cross
to the worker as points`; (`agent/video-lightfield.test.ts`) `addLightField takes dust sampled
from a text that flows and converges onto another`; (`export/video/lightfield.test.ts`) `a light field in a video
is a layer of its own with its clock`; (`agent/video-lightfield.test.ts`) `addLightField adds
a light field filling the scene`, `keyLightField refuses an unknown path and clamps values`;
(`e2e/web/video-lightfield.spec.ts`) `a light field plays in a video and the exported MP4's
frames change`.

## 15. Screen recording and zooms

Decision 2026-12-31. In a video, Elements › Video and audio › Screen recording records the
screen as a scene, with the person's voice and camera when they ask for them, and zooms in where
things happen. In the other kinds the button records at once and inserts a video, as before
(editors/design-objects.md, Screen Recording). Size budget of the first version: 850 source
lines with the desktop part, tests not counted; all of it loads on use.

- **The dialog** ("Record the screen"): Microphone, Camera (its picture and the choice of camera
  are those of Record a talk, `CameraPicture.svelte`) and "Zoom in where things happen", which is
  on; Cancel and Record. The microphone and the camera are off until they are chosen. It says that
  a recording goes on in the next scene after 10 minutes (a scene's limit) and stays on this
  device.
- **Record.** The browser asks first what to share, as its question needs the press; then the
  microphone is opened. If that is refused the sharing ends and the dialog says why. The bar with
  the time and Stop recording is the one the other kinds have; the browser's own Stop sharing ends
  it too, and it ends by itself after 30 minutes (the longest video) or when screen, voice and
  camera together reach 380 MB, which a toast says: the video in one HTML file is one string, and
  a string holds 2^29 characters. That is 11 minutes of a screen in motion all the time; one
  mostly at rest takes far less. Both limits are counted by the recorder's own pieces, one a
  second: the page is in the background then, where timers hardly run.
- **What lands**, in one undo step: the scene the recording was started on when it is empty and
  not hidden, else a new scene after it, as long as the recording, with
  - the recording as a video element, as large as the scene takes it, centred;
  - the camera's picture over it, muted, in the corner and shape a recorded talk begins with
    (`talk/camera.ts`);
  - the voice as an audio element of the scene (`clip.voice: true`), its player beside the picture. It
    is no clip on the Voice lane, whose clips have their times on the whole video's clock: there
    the words of a deleted or hidden scene would be exported with what is left, and would stay
    where they are when scenes move (decision 2027-01-01). Music ducks under it as under the Voice
    lane (4, Ducking), and captions made from the voice hear it. Files from before keep their
    clip on the lane. The mark comes from a recording only; agents put a voice of their own on
    the Voice lane, as before.

  All three are ordinary clips. A recording the video cannot take (it cannot be read, or it is
  longer than what is left of the video's 30 minutes) is offered as files, the voice and the
  camera too. Nothing of it is imported when there is no room, as an imported clip stays in memory
  for the visit.

- **Longer than a scene** (`video/split-recording.ts`). After every 10 minutes the recording goes
  on in a scene of its own, right after the one before, with a cut between them; a rest under
  500 ms takes what it needs from the scene before. When the recording has stopped it is cut into
  a file for each scene, the camera and the voice too, so a deleted scene's picture is gone from
  the document. The packets are copied, nothing is encoded again, and no frame is missing or in
  two scenes.
  - A picture is whole only from a key frame on, so a scene ends at the last one before its 10
    minutes. The recorder is asked for one every 5 seconds (Chrome; others give them as they do).
    A screen that has not changed since a key frame shows that one again, and the cut is at the
    mark. A recording without a key frame to cut at is offered as files.
  - A file may begin a moment before its scene, and the clip's own trim (`offset`) leaves that
    out: the sound 200 ms or a packet more, which a decoder needs to come to its level, and the
    camera, whose key frames are its own, up to a second (longer where the browser gives fewer key
    frames). The file begins with a packet, and the trim is measured from it: players leave out a
    silence before the first one.
  - WebM, MP4 and, for the voice, Ogg are cut, each into its own kind. Pictures may come in the order
    they are decoded instead of shown.
  - The CLI gives its browser each long file once, in pieces: a duplicated scene holds its
    recording again, and a string of Node's holds 512 MB.
  - It all lands in the one undo step.

- **Zooms** follow as an undo step of their own, so that undoing them keeps the recording: they
  are looked for once the recording is safe in the document, and a long one takes a while. Each is
  a Custom motion step on the recording's element (`params.zoomPath`), which the timeline's
  keyframe lane and the Animate panel move, change and delete as any other. A toast says that they
  came, or that there was nothing to zoom in on. A recording that was trimmed, split or deleted
  meanwhile gets none; of a longer one, only the scene where that was done. Where a longer
  recording is cut the camera does not jump: a place over the cut goes on in the next scene, and a
  way in or out that would cross the cut is done before or after it.
- **Where things happen.** What can be known depends on where GladOffice runs:
  - A browser tells a page nothing of the pointer outside it. So the recording itself is watched:
    two frames a second, 320 × 180, each compared with the one before. A change of a few pixels
    (a caret, a clock) is nothing; one of more than a fifth of the picture (a page turned, a
    window opened), or spread over more than one place can hold (scrolling text), is a change of
    view; else its place is where most of it is. This runs in a worker.
  - The desktop app reads the pointer (Electron's `screen`) ten times a second while a whole
    screen is recorded, and uses that; when the pointer never moved (typing), the recording is
    watched. It knows no window's place, and no pointer over other
    programs on Wayland or behind macOS's own picker: there the recording is watched as in a
    browser. The pointer's clicks are not known; nothing is installed to hear them.
  - From these marks (`video/action-zooms.ts`): marks that stay within 45 % of the picture's width
    and height, less than 2.5 s apart, for a second or more are one place. The camera is on it from
    its first mark to 1.5 s after its last, or until the view changes. It zooms to 2×, less
    where the place is wide.
- **The camera's way** (`video/zoom-path.ts`): 0.8 s in, 0.8 s out, and straight from one place to
  the next when there is no time for both. The scaled element always covers its own box, so a
  place at the edge is shown at the edge. At most 31 places a step (a step holds 64 keyframes).
- **Agents, CLI and MCP.** The video op `zoomPath {id, stops: [{at, until, x, y, scale?}]}` writes
  the same steps on any element: the times are ms on the scene's clock (`at`: the camera is there),
  `x` and `y` the place in % of the element, `scale` 1.1 to 6 (default 2). Called again it replaces
  what it wrote. Without `stops`, for a video clip, the places are found as below; when there are
  none the clip stays as it was and the record warns. The assistant watches the clip in the app's
  worker, the CLI and MCP on their page in a local Chrome, Chromium or Edge (without one the op is
  refused and says so). An agent cannot record a screen.
- **A clip recorded elsewhere** (`video/clip-zooms.ts`). A video clip's menu on the timeline has
  "Zoom in where things happen". The clip's file (MP4, MOV, WebM) is watched as above, behind the
  editor, with percent and Cancel in the notice a transcription has (one such job at a time). The
  zooms land as one undo step in place of the clip's earlier zooms; its other effects stay.
  - The places are put on the scene's clock by the clip's trim, speed and start as they are when
    the watching ends, and only what the clip shows counts (of a loop, its first run). They are
    put in the clip's box by its fit and crop.
  - **A film gets none**, and the person is told that nothing to zoom in on was found. A screen
    stands still between the things done on it; a film never does, if only for the camera's noise.
    So when more than 0.5 % of the picture differs at all (by more than one level of 255) in more
    than half of the compared frames, the file is a film. This holds for recordings made here too.
    A screen with a film playing in it, or with the speaker's camera picture in its corner, counts
    as one: too few zooms rather than too many.
  - A pointer that only rests changes nothing in the picture, so it gives no place; what it opens
    or points out does.

  Measured 2027-01-01 in headless Chrome, in the worker, on a machine under load; all files made
  up with ffmpeg at 1920 × 1080, or films rendered by GladOffice:

  | File                                                                              | Zooms                          | Picture that differs, median | Time         |
  | --------------------------------------------------------------------------------- | ------------------------------ | ---------------------------- | ------------ |
  | An editor, 30 s: typing, then a menu with the choice going down it, a clock       | 2, on the typing and the menu  | 0.0 %                        | 4.6 s        |
  | A form, 36 s: three fields far apart, then another page                           | 3, one for each field          | 0.0 %                        | 3.7 s        |
  | A spreadsheet, 32 s: cells, a dialog with typing, a pointer that crosses          | 2, on the cells and the dialog | 0.0 %                        | 2.5 s        |
  | Reading, 30 s: a page that scrolls                                                | none                           | 0.0 %                        | 3.4 s        |
  | The form with a camera picture in the corner, 36 s                                | none                           | 1.6 %                        | 3.8 s        |
  | A screen with a film in a window, 24 s                                            | none                           | 11.8 %                       | 3.2 s        |
  | A camera going over a landscape, 24 s                                             | none                           | 58 %                         | 2.2 s        |
  | A head before a still wall, 24 s, moving, talking, and nearly still at 700 kbit/s | none                           | 19 %, 12 %, 1.8 %            | 2.1 s        |
  | 14 films made with GladOffice, 25 to 65 s                                         | none                           | not noted                    | 2.2 to 6.1 s |

  Without the film rule the heads would have got 2 to 5 zooms and most of the 14 films 1 to 8. The
  page never stood still for more than 32 ms. Cancel stops the worker at once. Not measured: real
  recordings and camera films, and clips of many minutes.

- **Not in this step:** the pointer drawn larger or smoothed, clicks shown, a part of the screen, a
  countdown.

Acceptance: (`video/zoom-path.test.ts`) `the camera is on each place at its time and back at rest
after it`, `the zoomed element covers its own box, also for a place at the edge`, `it goes straight
from place to place when there is no time to zoom out`, `a zoom at the scene's end stays until
the cut`, `the camera does not jump where a longer recording is cut, wherever the cut falls`,
`more places than a step holds go on in the next one`;
(`video/action-zooms.test.ts`) `typing in one place is one zoom, from its first change to a moment
after the last`, `a pointer that only passes gives no zoom`, `one change by itself gives no zoom`, `a change of view ends the zoom`,
`two places far apart are two stops the camera has time to reach`, `a caret and a clock are nothing,
a turned page is a change of view`, `a page of thin text that scrolls is a change of view`, `a screen
with typing and a caret stands still, a film moves all over`, `the place of a change is where most of
it is`;
(`video/clip-zooms.test.ts`) `the zooms of a trimmed, faster clip come when its picture is shown`,
`what the clip does not show gives no zoom, and its zooms stay as they were`, `a second time replaces
the zooms and keeps the other effects`, `a place is where the picture lies in its box: with bars,
filled or cropped`;
(`components/video/clip-zooms-job.test.ts`) `the zooms of a clip land as one undo step, and a sound
has no such command`, `a film gets no zooms and the person is told`, `Cancel stops the watching, and a
second time joins the first`;
(`packages/cli/tests/design-video.test.ts`) `zoomPath without stops finds the typing in a screen
recording, and nothing in a film`;
(`media/screenRecording.test.ts`) `a recording ends by itself at its limit`;
(`video/screen-scene.test.ts`) `a recording fills an empty scene, with the camera over it and the
voice in it`, `the voice of a scene goes, moves, is hidden and is cut with it`, `music ducks under
the voice of a scene, in the export and in the preview`, `a scene that holds something stays, and the recording is the next one`,
`an empty scene that is hidden stays so, and the recording is the next one`,
`a recording longer than a scene goes on in the next one, the camera and the voice too`, `at the
cut no frame is missing or shown twice, and the sound goes on`,
`a deleted scene is not in the exported page`, `what is left of the 30 minutes counts the empty
scene it fills`;
(`video/split-recording.test.ts`) `every scene has its own pictures, none missing or in two files,
from a key frame on`, `a screen that never changed is cut at the mark and shows its picture in both
scenes`, `a rest too short for a scene takes some of the one before`, `the sound has a moment before
the cut to come to its level, which the clip trims`, `the camera and the voice are cut where the
screen is`, `the voice goes on at the cut wherever its packets begin`, `no picture is lost where the
file has them in the order they are decoded`, `a voice recorded as Ogg is cut into Ogg files`,
`a recording without a key frame to cut at is refused`;
(`packages/cli/tests/design-shared-clip.test.ts`) `the browser's page gets a clip that several
scenes play once, in pieces`;
(`components/dialogs/record-screen.test.ts`) `a recording of 25 minutes is three scenes, taken back
by one undo after its zooms`, `screen, voice and camera together stop at 380 MB, with a message, and
land`, `a recording past the 30 minutes of the video is offered as a file`,
`a scene filled while the recording is read leaves no room for it`, `Record asks for the screen first, then the
microphone, and only for what was chosen`, `a microphone refused ends the sharing and says so`,
`the recording lands in one undo step and its zooms in another`, `a recording the video cannot take
is offered as files`, `on the desktop the zooms follow the pointer`, `typing with a still pointer is found in the picture`, `a voice that cannot be read leaves the recording`, `closing the editor lets every device go`;
(`agent/video-zoom.test.ts`) `zoomPath zooms in on each place and replaces what it wrote before`,
`zoomPath without stops takes them from what the host saw in the clip`,
`zoomPath refuses places that overlap or leave the scene`; E2E (`e2e/web/record-screen.spec.ts`, a
drawn canvas for the screen): `a recorded screen is a scene that zooms in on what changed`.
Desktop: desktop-electron.md, Sharing the screen.
