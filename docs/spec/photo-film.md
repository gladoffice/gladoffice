<!-- SPDX-License-Identifier: Apache-2.0 -->

# Photos to pages, photos and music to a video

Decision 2026-12-31 (TODO.md, Without AI): photos become photo-first pages in colours taken from
the photos; in a video they also become scenes cut on the beat of a piece of music. Without AI,
and nothing leaves the computer. The result is ordinary pages, pictures, effects and one Music
clip ([video.md](video.md)), all of it editable.

## What the user does

In the Uploads panel of a design, a presentation or a video: **Photos to pages…** (a video:
**Photos and music to video…**) opens the file chooser for the photos. A video without music then
opens its own music picker, with the library and an upload; one that has music is cut to it.
Leaving the picker makes nothing. The new pages replace a document of one empty page (`isEmptyPage`: no notes, comments or chosen background), else they
follow the last page. One undo step.

Agents, the CLI and MCP: the op `addPhotos { photos: [{ src, alt? }], title?, piece?, file?, beats? }`
of `design_apply`. `piece` (a music library piece) or `file` (a sound file, attached or local) is a
video's music, refused where the video has a Music clip; without either the video's last Music
clip is used, and listened to when it has no tempo. A website or an app refuses the op.

## The pages (`packages/artboard/src/photos/`)

`readPhoto` (`read.ts`) takes a photo's shape, its colours (`readLogo`'s, stylepick.md 8.1) and
how much there is to see in each of 32 columns and rows: what differs from the photo's mean
colour, fine detail, and skin tones, which outrank the busiest floor while they are less than a
quarter of the photo. No model is downloaded, and no face is recognised as one.

`photoPages` (`layout.ts`) keeps the order given:

- **Full page** when the page keeps at least 70 % of the photo. The crop is where most is to be
  seen, not the middle.
- **Side by side** (stacked on a portrait page): two or three neighbours whose shape is the other
  way, when each keeps 70 % in its part. Up and down, a crop leans towards the upper part, where
  heads are.
- **Whole on a ground**: any other photo, never cropped.
- **Title** (op only): on the first photo, which has its page alone: over a dark foot when it
  fills the page, else on the ground beside or under it.

The ground and the ink come from the hue that weighs most in all the photos together, as one dark
and one light tone; photos that are mostly light get the light tone as the ground.

## The film (`film.ts`)

- **Cuts** are plain and stand on the beat grid (video.md, 3, Beat grid). A photo stays for half a
  bar, one, two or four bars, whichever is nearest to 2.4 s (`beats` sets it); shorter, down to 1 s,
  when only then all photos fit into the music. Times are rounded from the grid's own
  beats, so they do not drift.
- Photos on one page appear one after another, each on a beat; such a page stays twice as long, the
  last page one step longer, a title long enough to read.
- **Motion** is one slow move a scene: into the place where most is to be seen, inside the
  photo's own frame, and in turn the camera drawing back or moving in.
- **Music** starts with the first new scene and ends with the video, fading over its last second;
  a shorter piece repeats.
- **A sound file has no tempo**: `hearBeat` (`video/heard-beat.ts`) finds it from the rises in
  loudness of three bands, one steady tempo of 60 to 200 beats a minute, bars of four, looked for in its first 45 seconds
  and made exact over its first three minutes. Where it
  hears none (speech, free playing), photos change every 2.4 s and the result says so.

## Budget and limits

Planned at 700 lines, built in about 1,000: core 610, op and hosts 260, UI 120. At most 200 photos; the video at most 30 minutes.
A recording whose tempo wanders goes off the beat; after a repeat of a short piece the cuts can
be off its beat. Music that begins with 45 seconds without a beat counts as having none, and so does a
clip that an earlier op of the same batch added without a tempo. The CLI needs a local browser (Chrome, Chromium or Edge) to read JPEG and WebP
photos and sound files other than WAV and FLAC, and says so where there is none; it
embeds photos as they are, where the app draws those over 2,048 px smaller.

## Acceptance

`packages/artboard/src/photos/photos.test.ts`: `a crop keeps the subject at the photo's edge`, `a photo
the page would cut too much is shown whole`, `portrait photos stand side by side in a landscape page`,
`a crop keeps a head over a busy floor`,
`landscape photos stand under one another in a portrait page`, `four portraits make two pages of
two`, `the colours come from the photos`, `every cut is on a beat`, `cuts do not drift over a long film`,
`photos of one page appear on beats`, `the music ends with the film`, `a short piece repeats`, `more
photos than the music has room for change faster`, `music with a pickup is cut at its bars`, `without a
beat photos change evenly`, `an empty document is replaced, another is added to`, `a deck gets pages without
times`, `goes on after older scenes and their music`, `is cut to the music a video has`, `is cut to its own clip,
whatever other music has a tempo`, `every photo of a page is seen, one beat each`, `refuses a film
over 30 minutes and leaves the document`, `a film survives save and reopen unchanged`.

`packages/artboard/src/video/heard-beat.test.ts`: `hears the tempo and the first beat of a bar`, `hears a tempo
that is no whole number`, `looks for the tempo in the first part only, and is exact to the end`, `hears no beat in
noise or silence`.

`packages/artboard/src/agent/photo-ops.test.ts`: `addPhotos makes a film cut on the piece's beat`, `addPhotos
says when the photos follow no beat`, `addPhotos is cut to the beat heard in the video's own music`,
`addPhotos refuses a second piece of music`, `addPhotos refuses what it cannot do`, `the host reads only pictures in
the batch, each once, and hears a file`. `packages/cli/tests/design-photos.test.ts`: `design apply makes a film of photo
files and a sound file`, `a photo is read by the browser at most 512 px a side`, `a photo that cannot be read is
named, with the reason`. `packages/artboard/src/components/panels/UploadsPanel-photos.test.ts`: `the
chosen photos become pages in one undo step`, `a video asks for music and is cut to it`, `music with a tempo is
measured, not listened to`, `a document opened meanwhile gets no photos`, `says when no
beat was heard`, `a website has no photo pages button`.
