<!-- SPDX-License-Identifier: Apache-2.0 -->

# Format changelog

What each version of GladOffice's own file formats added, newest first. A minor version only
adds what an older reader of the same major may skip; a new major is a format an older
reader refuses ([README.md](README.md), Versions and extensions). Each entry names the
version as `<schema>.<minor>`, the numbers a file carries in `schema` and `minor`. The
newest entry of each format is the version GladOffice reads and writes.

## .glad

### 6.1

Fields written as minor 1 only when a document has one; a file with none is still written as 6.0.
A reader of 6.0 opens a 6.1 file read-only, everything drawn in place, without them.

- A page's `fold`: `{type, direction?, panels?, side?}`, the page as one side of a folded leaflet
  ([glad.md](glad.md), Folded pages).
- A page's `timeline`: a slide that plays on a clock with pause points, and speaker notes for each
  segment ([glad.md](glad.md), A slide's timeline).
- A deck's `recording`: a talk that was recorded while presenting, with the speaker's voice and
  camera picture ([glad.md](glad.md), A recorded talk).
- A page's `hidesGraphics`: the slide hides its master's and layout's graphics, also when these have
  none now ([glad.md](glad.md), Pages).
- Four optional fields ([glad.md](glad.md)): a group's `diagram` and `diagramParts` (a SmartArt
  diagram that can still be edited as one), an animation's `pptxPreset` (the PowerPoint preset it
  came from) and a copied layout's `copyOf`.
- The diagram layouts `mind-map`, `flowchart-down` and `flowchart-right` with a node's `kind`,
  `label` and `links`, and a connector's `bend`: where an elbow's middle segment crosses, as a
  share of the way ([glad.md](glad.md), A diagram).
- A diagram node's `collapsed` and the part `more:<node>`: a branch that is not drawn (2026-12-31).
- A media element's `clip.still`: it stands still over its scene's transition
  ([video.md](../spec/video.md), 11).
- A media element's `clip.voice`: a voice recorded with the screen, under which music ducks
  ([video.md](../spec/video.md), 15; 2027-01-01).
- A chart's and a group's `alt`: the text alternative, as an image has it (2026-12-31).
- A website's `site.publish`: where it was last published, by target ([glad.md](glad.md),
  the document's fields; 2026-12-31).
- An `ink` stroke of a `recording` may be the `highlighter`'s (2026-12-30, compatible).
- The time of a `recording` on a page no longer in the file is not played; before, the slide before
  it stayed on show (2027-01-01, no field changed).

### 6.0

The first released version (Alpha): the package, the folder form, pages, elements,
animation and time, media, the document's `info` (the common metadata and Office's
`subject`, `category` and `company`) and the `extensions` object, as [glad.md](glad.md)
describes them. Earlier schemas were never released, and no reader converts them.
An image's optional `pixelated` (2026-12-04, compatible): `true` draws the picture with
nearest-neighbour pixels at any size; a reader without it draws it smooth.
A video element's optional `cropScale`, `cropX`, `cropY` and `filters` (2026-12-11,
compatible): its framing, as a picture's; a reader without them shows the whole clip,
contained or covering by `fit`, unfiltered.

A group's optional `map` (2026-12-11, compatible): the spec of a map whose parts the group
holds (docs/spec/map-element.md); a reader without it keeps the group and its parts. A shape
path may be 500,000 characters long (before, 20,000), in such a group or out of one. A map
route's `delay` is at most 10,000 ms, a camera stop's `at` and `duration` at most 20,000 and
its `easing` never `on-twos` or `on-threes` (2026-12-16, the document check's step limits;
a reader drops a field past them).
A link's `show` may be `last-viewed` or `end` (2026-12-24, compatible), a run's `href`
`show:last-viewed` or `show:end`: PowerPoint's Last Slide Viewed and End Show; a reader without
them drops the link.

A font family name (2026-12-24, compatible) may hold any character but control characters
and `" \ , : ; { } < >`; before, only letters, digits, spaces, `_`, `.` and `-`. A reader
without this opens the file and draws such a text in Inter.

## .gladdoc

### 1.0

The first released version (Alpha): `document.json` with its `info` (the common metadata),
the `.gdt` text, ids and symbols, namespaces and the declared normalisations, as
[gladdoc.md](gladdoc.md) describes them.

## .gladsheet

### 1.0

The first released version (Alpha): `workbook.json` with its `info` (the common metadata),
the `.gst` sheet files, styles, names, the layout marks and the declared normalisations, as
[gladsheet.md](gladsheet.md) describes them.

## .gladsound

### 1.0

New (2026-12-31): a sound effect as layers of synthesizer recipes ([gladsound.md](gladsound.md)).

## .gladaudio

### 1.4

- A `.gladsound` among the sounds: `media/….gladsound` ([gladaudio.md](gladaudio.md), Media).

### 1.3

A `.gladmusic` among the sounds (`media/<hash>.gladmusic`): a clip plays the song as the
synthesizer renders it ([gladaudio.md](gladaudio.md), Media). A project without one is written as
before; a reader of 1.2 opens one with a score read-only and its clips are silent.

### 1.2

A track's `curves`: its volume and pan over time ([gladaudio.md](gladaudio.md), Curves). A
project without them is written as before; a reader of 1.1 opens one with them read-only and
plays the steady levels.

### 1.1

`tags` in `project.json`: the text tags of the sound file the project was made from that `meta`
has no field for.

### 1.0

The first released version (Alpha): the package and its folder form, `project.json` with
sources, tracks (gain, pan, colour, ducking), clips (gain, fades with curves), labels and the
project's tags (`meta`: the common metadata of [README.md](README.md), with `album` and
`date`), sounds kept as their bytes under `media/`, as [gladaudio.md](gladaudio.md)
describes them. The 2026-11-19 JSON draft was never released, and no reader converts it.

## .gladmusic

### 2.2

Curves of a track's volume and pan over time, points in the bar strings (`volume[pad]=0:-6,96:0`,
`pan[pad]=0:-1`; [gladmusic.md](gladmusic.md), Bar strings), a transposing part's `transpose`
(Tracks), drum fills at the section ends (`"fills": true` in `global`), clef changes inside a
piece (the bar token `clef[melody]=bass`; Bar strings), and a track's tablature (`tab`; Tracks)
with the string chosen for a note (`strings=2`; Marks). A song with none of
them is written as before, at 2.1 or 2.0; a reader of 2.1 opens a song
with one read-only, plays the track's steady level and pan and the drums without fills, and draws
the part as it sounds, in its track's one clef and without tablature.

### 2.1

A track's kept instrument sound (`instrument.engine` and `instrument.voice`), the song's
lyric versions (`lyrics` and the `lyric[id]` marks), and in `meta` the common metadata ([README.md](README.md), Common metadata:
`description`, `keywords`, `authors`, `license`, `licenseText`, `source`, `language`) with
music's own `transcription` (the record of a transcribed piece), as
[gladmusic.md](gladmusic.md) describes them; `meta.composer` and the `meta.source` object
are gone. A song without kept sounds or lyrics is written without `minor`.

### 2.0

The first released version (Alpha): the envelope, tracks, sections and bars, and the bar,
event and pattern strings, as [gladmusic.md](gladmusic.md) describes them. Schema 1, the
preview before 2.0, was never released, and GladOffice does not read it.

## glad-svg (the SVG editor's model)

### 1.0

The first released version (Alpha): the project model in `<metadata><gladoffice:svg>`, laid
out for git, with its `info`, the common metadata ([README.md](README.md), Common metadata),
also carried in the markup as Dublin Core RDF, as
[docs/spec/svg-editor.md](../spec/svg-editor.md), File format, describes it. Minor 1 adds the
gallery `shape` layer, minor 2 (2026-12-24) a layer's `origin` (Source coordinates there),
minor 3 (2026-12-30) a bone's `scaleX` track ([svg-bones.md](../spec/svg-bones.md), Stretch),
minor 4 (2026-12-31) a path that bends over several bones.
