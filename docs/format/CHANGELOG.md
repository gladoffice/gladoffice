<!-- SPDX-License-Identifier: Apache-2.0 -->

# Format changelog

What each version of GladOffice's own file formats added, newest first. A minor version only
adds what an older reader of the same major may skip; a new major is a format an older
reader refuses ([README.md](README.md), Versions and extensions). Each entry names the
version as `<schema>.<minor>`, the numbers a file carries in `schema` and `minor`. The
newest entry of each format is the version GladOffice reads and writes.

## .glad

### 6.0

The first released version (Alpha): the package, the folder form, pages, elements,
animation and time, media and the `extensions` object, as [glad.md](glad.md) describes
them. Earlier schemas were never released, and no reader converts them.

## .gladdoc

### 1.0

The first released version (Alpha): `document.json`, the `.gdt` text, ids and symbols,
namespaces and the declared normalisations, as [gladdoc.md](gladdoc.md) describes them.

## .gladsheet

### 1.0

The first released version (Alpha): `workbook.json`, the `.gst` sheet files, styles, names,
the layout marks and the declared normalisations, as [gladsheet.md](gladsheet.md) describes
them.

## .gladaudio

### 1.1

`meta` holds the common metadata ([README.md](README.md), Common metadata): `description`,
`keywords`, `authors` with roles, `license`, `licenseText`, `source` and `language` beside
`title`, `album` and `date`. The older `artist` and `comment` are still read (as an author
with role `artist` and as `description`) and no longer written. A file says minor 1 only when
its `meta` uses one of the new fields.

### 1.0

The first released version (Alpha): the package and its folder form, `project.json` with
sources, tracks (gain, pan, colour, ducking), clips (gain, fades with curves), labels and the
project's tags, sounds kept as their bytes under `media/`, as [gladaudio.md](gladaudio.md)
describes them. The 2026-11-19 JSON draft was never released, and no reader converts it.

## .gladmusic

### 2.0

The first released version (Alpha): the envelope, tracks, sections and bars, and the bar,
event and pattern strings, as [gladmusic.md](gladmusic.md) describes them. Schema 1, the
preview before 2.0, was never released, and GladOffice does not read it.
