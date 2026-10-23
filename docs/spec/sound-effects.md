<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sound effects on slides

Owner request, 2026-10-23, before launch: slide transitions and animation effects can play a
sound, as in PowerPoint. Every sound is made by GladOffice's own synthesizer
(`packages/music-core`, docs/spec/music.md, Synthesizer) from a recipe: no audio file ships,
nothing is fetched. A deck keeps its sounds through PowerPoint, the HTML export and `.glad`.

## Sounds

22 sounds: the useful ones of PowerPoint's built-in list, a few modern interface sounds and
three for the humour motion families (docs/spec/motion.md, 3.12). `id` is what files and the
AI use; the label's artboard dictionary key is the label with the `|sound` context
(`Push|sound`: "Push" is also a transition), listed in `sound/sounds.ts` `SOUND_LABELS`; the file name is the name
written into a PowerPoint file (PowerPoint's own for its built-ins, so PowerPoint's Sound
menu shows them by their usual name). Every sound has an author (`author` in the list, as
templates have `author` and pieces `meta.composer`): a synthesized sound's is the recipe's
writer, "Claude Opus 5.5"; a recorded one's (owner, 2026-10-23: five recipes did not sound
like the real thing) is its recordist, with the source page and licence (CC0 or public
domain only, never CC-BY).

| `id`             | Label          | File name        | Length | What it is                                                                                    |
| ---------------- | -------------- | ---------------- | ------ | --------------------------------------------------------------------------------------------- |
| `applause`       | Applause       | `applause.wav`   | 3.2 s  | recorded: a small crowd in a medium room (AudioSea, CC0)                                      |
| `arrow`          | Arrow          | `arrow.wav`      | 0.6 s  | a short rising whoosh, then a wooden thunk                                                    |
| `breeze`         | Breeze         | `breeze.wav`     | 2.0 s  | soft filtered noise that rises and falls                                                      |
| `camera`         | Camera         | `camera.wav`     | 0.6 s  | recorded: a film SLR's shutter, mirror up and down (cabled_mess, CC0)                         |
| `cash-register`  | Cash register  | `cashreg.wav`    | 1.7 s  | recorded: an antique register's key and bell, "ka-ching" (kyles, CC0)                         |
| `chime`          | Chime          | `chime.wav`      | 2.0 s  | three bell tones, falling                                                                     |
| `click`          | Click          | `click.wav`      | 0.08 s | a dry tick                                                                                    |
| `coin`           | Coin           | `coin.wav`       | 0.6 s  | the two-note square-wave pickup                                                               |
| `drum-roll`      | Drum roll      | `drumroll.wav`   | 3.0 s  | a snare roll that grows, ending on a cymbal crash                                             |
| `hammer`         | Hammer         | `hammer.wav`     | 0.64 s | recorded: two hammer blows on a nail in wood (Julien_Matthey, CC0)                            |
| `laser`          | Laser          | `laser.wav`      | 0.5 s  | a falling zap                                                                                 |
| `push`           | Push           | `push.wav`       | 0.6 s  | a low swish with a soft bump                                                                  |
| `typewriter`     | Typewriter     | `typewriter.wav` | 1.6 s  | keys at an uneven pace, then the carriage bell                                                |
| `whoosh`         | Whoosh         | `whoosh.wav`     | 0.8 s  | a band of noise sweeping up and down                                                          |
| `wind`           | Wind           | `wind.wav`       | 2.4 s  | low gusting noise                                                                             |
| `pop`            | Pop            | `pop.wav`        | 0.15 s | a bubble pop: a fast falling sine                                                             |
| `page-turn`      | Page turn      | `pageturn.wav`   | 1.07 s | recorded: a paper page turned (davidbain, CC0)                                                |
| `sparkle`        | Sparkle        | `sparkle.wav`    | 1.2 s  | high bell partials in a quick random run                                                      |
| `success`        | Success        | `success.wav`    | 1.0 s  | a bright major arpeggio                                                                       |
| `boing`          | Boing          | `boing.wav`      | 0.9 s  | a spring: a wobbling falling tone                                                             |
| `record-scratch` | Record scratch | `scratch.wav`    | 0.7 s  | a vinyl scratch back and forth                                                                |
| `thud`           | Thud           | `thud.wav`       | 0.5 s  | a heavy impact: a sub-bass body, a 150-600 Hz wooden knock and a transient, lightly saturated |

Left out: PowerPoint's Bomb, Explosion, Suction and Voltage (rarely wanted, and loud), a
"tap" (the same as Click) and a "ding" (the same as Chime).

### How they are made

- `packages/music-core/src/sfx/ids.ts` is the list above (ids, labels, file names,
  lengths, authors, a recording's source and licence) with no signal code, so the editor
  can import it cheaply. `src/sfx/recipes.ts` holds one recipe per synthesized sound (17),
  built from the synthesizer's primitives (sine and FM oscillators,
  PolyBLEP pulses, seeded noise, one-pole and state-variable filters, exponential
  envelopes). `@gladoffice/music-core/sfx` exports `renderSfx(id, sampleRate)` (mono
  `Float32Array`), `sfxWav(id)` and `sfxFromWav(bytes)`; the editor imports it lazily.
- **Deterministic:** each recipe's randomness comes from `mulberry32(hash32('sfx:' + id))`;
  a sound renders the same every time at a given rate. Renders are cached per id and rate.
- **Lengths:** under 2.5 s, except Applause and Drum roll (at most 3.5 s).
- **Finishing**, the same for every sound: a DC blocker (one-pole high-pass at 20 Hz), a
  2 ms raised-cosine fade-in and a 30 ms fade-out (15 ms for sounds under 0.2 s), then
  loudness normalisation: K-weighting as in ITU-R BS.1770 (its two filters, from the RBJ
  formulas at any rate), the loudest 400 ms window brought to −16 LUFS, with the peak held
  at −1 dBFS or below. A short sound (Click, Pop) reaches the peak ceiling before the target.
- **Thud on small speakers** (owner, 2026-10-23: inaudible on a laptop): besides its
  sub-bass body it has a wooden knock (150 Hz falling from 190 Hz with harmonics, noise
  resonances at 320 and 560 Hz), a short transient at 2.4 kHz and a gentle `tanh`
  saturation that lowers its crest so the knock comes through. `laptopLoudness` (a 4th-order
  high-pass at 200 Hz, then the loudness above) measures it at about −21 LUFS, as loud as
  the other sounds on a laptop, with about 30 % of its energy still under 120 Hz.
- **Files** (PowerPoint and the HTML export) are 22,050 Hz 16-bit mono WAV, as PowerPoint's
  own sounds are. `encodeWav` takes an optional `LIST/INFO` chunk, written after the data:
  `ISFT` "GladOffice" and `ICMT` `gladoffice-sfx:<id>`, so an imported file can be told
  to be GladOffice's sound `<id>` (`sfxFromWav`).

### Recorded sounds

Applause, Camera, Cash register, Hammer and Page turn are recordings (their recipes are
removed). Each source is CC0 1.0, checked on its own Freesound page; `ASSET-MODIFICATIONS.md`
records the cuts and fades.

| `id`            | Recordist      | Source                                                     | Licence |
| --------------- | -------------- | ---------------------------------------------------------- | ------- |
| `applause`      | AudioSea       | https://freesound.org/people/AudioSea/sounds/583130/       | CC0 1.0 |
| `camera`        | cabled_mess    | https://freesound.org/people/cabled_mess/sounds/338220/    | CC0 1.0 |
| `cash-register` | kyles          | https://freesound.org/people/kyles/sounds/452572/          | CC0 1.0 |
| `hammer`        | Julien_Matthey | https://freesound.org/people/Julien_Matthey/sounds/118341/ | CC0 1.0 |
| `page-turn`     | davidbain      | https://freesound.org/people/davidbain/sounds/136778/      | CC0 1.0 |

- `packages/music-core/scripts/sfx-recordings.ts` makes them from the sources: mono
  22,050 Hz, cut, DC blocker, fades, the same −16 LUFS / −1 dBFS levelling, the marked WAV
  (documents) and an Ogg Opus copy at 48 kb/s (the app; 4–20 KB each, under 40 KB).
- They live in `packages/music-core/assets/sfx/` and are referenced with
  `new URL(file, import.meta.url)`, so the bundler emits them as files of our own origin,
  never inside a JS chunk; they are fetched only when played or written (`fetchSfxFile`;
  Node reads them from disk).
- `renderSfx` refuses them. `preloadSfx(ids)` loads their WAVs; the PowerPoint export and
  save and the HTML export call it first, then `sfxWav(id)` returns the file as it is (the
  writers stay synchronous).
- The editor plays a recording from its Opus file, and from its WAV where the browser cannot
  decode Opus.
- A recording's id, labels and file name are the same as before, so `.glad`, PowerPoint and
  HTML files keep working; only the audio changed.

## Model

```ts
/** a built-in sound's id, or a sound brought by an opened file */
type EffectSound = SfxId | { name: string; src: string } // src: data:audio/wav;base64,…
interface Page {
  transitionSound?: EffectSound // plays when the page appears (with or without a transition)
}
interface ElementAnimation {
  sound?: EffectSound // plays when the effect starts
}
```

- The transition sound is the page's own field, as `advanceAfter` is: PowerPoint keeps both
  in `<p:transition>` and allows a sound without a transition.
- An imported sound keeps its file name and its bytes as a data URL; it is shown, played,
  saved and exported as it came. Nothing else creates one.
- **`.glad`:** both fields are optional. A string must be a known id; an object needs a
  `name` (a string of at most 200 characters) and a `src` that is a base64 `data:audio/`
  URL. A malformed sound is dropped when the file opens; the JSON Schema leaves both alone
  (it constrains only what decides whether a file opens).
- **Apply to all pages** copies the transition sound with the transition. A visual style never
  changes sounds. Auto-animate adds none.

## UI (Animate panel)

- **Page transition** section, under the transition's options: a **Sound** row: a dropdown
  with None (the default), then the 22 sounds sorted by their label in the UI language, and,
  when the page has an imported sound, that sound as "{name} (from the file)"; next to it a
  ▶ button that plays the chosen sound once (disabled for None). The row shows whether or
  not the page has a transition, in presentations (the document category of the Animate
  panel) and wherever a sound is already set. Picking is one undo step.
- **Effect parameters:** the same row for the edited effect, after Duration and Delay, for
  effects that start with the page or on a click (loops, hover and scroll effects have no
  sound).
- Picking a sound never plays it: **sounds never play while editing**, except the ▶ button.
  Canvas previews (picking an effect, Preview, Preview page) are silent.
- Under the row a small line names who made the chosen sound ("By Claude Opus 5.5", or
  the recordist and licence: "By AudioSea · CC0-1.0"); the dropdown's tooltip says the same.
- Buttons and the dropdown show the pointer cursor; colours come from the theme tokens.
  Every string is a key of the artboard dictionary.

## Playing in Present

- The show plays a page's transition sound when the page appears going forward (a click, a
  key, Advance after, a link, a zoom), whatever the motion level (a sound is not motion).
  Going back shows the page finished, silent.
- An effect's sound plays when its step starts: its delay counted, in the automatic
  sequence or in its click group. A By Paragraph build plays it once, at its first
  paragraph; an effect on a group once, not per child; a chart build once. Loops, hover and
  scroll steps never play one. With the motion level off (the document's No animation, or
  the viewer's Motion setting) effects do not animate and play no sound
  (the show and the exported deck schedule none then); the transition sound still plays.
- The timeline gives the first step of an automatic or click effect its `sound` (a key: the
  id, or `file:` plus a hash of an imported sound's bytes). The player is not changed (its
  exported runtime has a 14 KB budget): the show and the exported deck schedule each
  sounding step of the group they start, at its delays summed as the player sums them
  (`stepSounds`), and drop what is pending when the page changes.
- **Mute:** the show's toolbar has a Mute toggle (`aria-pressed`, a speaker icon) next to
  the show tools; the choice lasts for the session. Muted, nothing is played or rendered.
- Audio: one `AudioContext`, made when the show first plays a sound (the show starts from a
  click, so it may play); synthesized sounds are rendered at its rate, recorded ones decoded
  from their files, and cached as `AudioBuffer`s; the
  sounds a deck uses are rendered when the show starts. Imported sounds are decoded with
  `decodeAudioData`. Sounds overlap; nothing stops a sound early.
- Presenter view plays no motion and no sounds (TODO.md).

## PowerPoint

Mapping (ECMA-376 Part 1, 19.5.73 `snd`, 19.5.94 `sndAc`, 19.5.81 `subTnLst`, 19.5.71
`sndTgt`; as PowerPoint writes them):

- **Transition:** inside `<p:transition>`, after the effect:
  `<p:sndAc><p:stSnd><p:snd r:embed="rIdN" name="applause.wav"/></p:stSnd></p:sndAc>`. In
  an `mc:AlternateContent` transition both the Choice and the Fallback carry it. A sound
  without a transition writes a `<p:transition>` holding only the sound.
- **Effect:** in the effect's own `<p:cTn presetClass=…>`, after its `childTnLst`:

  ```xml
  <p:subTnLst><p:audio><p:cMediaNode showWhenStopped="0">
    <p:cTn id="9" display="0" masterRel="sameClick">
      <p:stCondLst><p:cond evt="begin" delay="0"><p:tn val="5"/></p:cond></p:stCondLst>
      <p:endCondLst><p:cond evt="onStopAudio" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>
    </p:cTn>
    <p:tgtEl><p:sndTgt r:embed="rIdN" name="applause.wav"/></p:tgtEl>
  </p:cMediaNode></p:audio></p:subTnLst>
  ```

  (`5` is the effect's cTn id; ids stay unique in the slide's timing tree). An effect that
  becomes several PowerPoint effects (By Paragraph, a chart build) carries it on the first.

- **Media:** the WAV is a part `ppt/media/soundN.wav` (`N` after the highest media number),
  `<Default Extension="wav" ContentType="audio/wav"/>`, and a slide relationship of type
  `…/officeDocument/2006/relationships/audio`. Bytes equal to a media part already in the
  package reuse it, and an existing audio relationship to it is reused.
- **Import:** the first `<p:snd>` of a slide's transition and the `<p:sndTgt>` of each main
  sequence effect (in the engine's effect order) are read with their relationship's bytes.
  A WAV that names itself GladOffice's sound (`sfxFromWav`) becomes that id; any other is
  kept as `{ name, src }`. `p:endSnd` (stop the previous sound) and `stSnd loop` are not
  modelled: an untouched slide keeps them, a rewritten one drops them.
- **Saving onto the original deck:** an unchanged transition, sound and timing leave the
  slide's bytes alone. A changed transition or sound rewrites `<p:transition>`; a changed
  effect or effect sound rewrites the timing and then the effect sounds: every sound
  `subTnLst` in the main sequence is removed and the current ones are written.
- Everything is written in `packages/pptx-artboard` (`sounds.ts`); no engine package changes.

## HTML export

- A deck's HTML export writes each sound it uses once to `sounds/<id>.wav` (an imported one
  to `sounds/file-<hash>.<ext>`, its type's extension), gives the runtime `SOUNDS` (key → path) and each slide its
  `data-sound`. The page plays a slide's sound when it appears going forward and an
  effect's sound when its step starts (the same schedule), with `new Audio(path)`.
- **After a user gesture only:** nothing plays until the viewer has clicked, pressed a key
  or touched the page, so the first slide at load is silent and no browser blocks or warns.
- Websites, apps and designs carry no sounds.

## Video export

The video export (WebCodecs through Mediabunny, docs/spec/editors.md, Video and animated GIF
export) writes a video track only; it has no audio track. Sounds are therefore not in
videos. Adding an audio track (mixing the sounds at their times and muxing AAC or Opus)
is recorded in TODO.md and not built.

## AI

- `setTransition` takes `sound`: an id, or `null` for none (with `effect: "none"` a page
  can have a sound and no transition). `addAnimation` and `setAnimation` take `sound` the
  same way. Unknown ids are rejected with the list.
- `design read` shows a page's `transitionSound` and an effect's `sound` as the id, or an
  imported one as `{ name }` (never its bytes).
- `guide animation` lists the sound ids.

## Acceptance (test names)

- `sfx every sound renders deterministically` (music-core)
- `sfx every sound is short and lasts its listed length`
- `sfx every sound peaks under -1 dBFS, is normalised to the common loudness, has no DC
offset and fades in and out without a click`
- `every sound has an author; a recording its source and a CC0 or public domain licence`
- `the recorded sounds are small marked files: mono 22.05 kHz WAV and Ogg Opus under 40 KB`
- `the thud is clearly audible on laptop speakers and still heavy`
- `sfx wav files say which GladOffice sound they are`
- `a glad file keeps transition and effect sounds and drops malformed ones`
- `apply to all pages copies the transition sound`
- `the timeline gives an effect's first step its sound and loops none`
- `the steps of a group sound as they start, their delays summed`
- `the sound menu lists none and every sound sorted by label` (component)
- `the preview button plays the chosen sound and picking plays nothing` (component)
- `the show plays the transition sound going forward, not back, and not when muted`
  (component)
- `slide ops set and clear transition and effect sounds`
- `a transition sound exports as p:sndAc with an embedded wav and its file name`
- `an effect sound exports in the effect's subTnLst with a fresh cTn id`
- `transition and effect sounds round-trip through PowerPoint`
- `an imported sound keeps its bytes and name through import, save and export`
- `a deck with sounds passes the OOXML schema check`
- `the deck HTML export carries the sounds it uses and plays them only after a gesture`
- E2E, Chromium (written, not yet run): `the sound menu previews a sound and the show has a
mute toggle` (`e2e/web/slide-sounds.spec.ts`)
