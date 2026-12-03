<!-- SPDX-License-Identifier: Apache-2.0 -->

# Format changelog

What each version of GladOffice's own file formats added, newest first. A minor version only
adds what an older reader of the same major may skip; a new major is a format an older
reader refuses ([README.md](README.md), Versions and extensions). Each entry names the
version as `<schema>.<minor>`, the numbers a file carries in `schema` and `minor`. The
newest entry of each format is the version GladOffice reads and writes.

## .glad

### 6.1

`info` holds the common metadata ([README.md](README.md), Common metadata): `description`,
`keywords` as a list, `authors` (`{name, role?}`), `license` (SPDX), `licenseText`,
`source` and `language` (BCP 47 tags), beside `title`, `subject`, `category` and `company`.
6.0's `info.author`, `info.keywords` as one string and `info.comments` are read and moved
into `authors`, `keywords` and `description`, and never written. A writer writes
`"minor": 1` only when `info` uses one of these ([glad.md](glad.md), Info); every other file
stays 6.0.

### 6.0

The first released version (Alpha): the package, the folder form, pages, elements,
animation and time, media and the `extensions` object, as [glad.md](glad.md) describes
them. Earlier schemas were never released, and no reader converts them.

## .gladdoc

### 1.1

`info` in `document.json`: the common metadata ([README.md](README.md), Common metadata). The
metadata Word keeps in `docProps/core.xml` (title, creator, keywords, description, language)
moves into `info`, which also keeps what Word cannot hold (the authors' roles, the license,
license text and source, every language). A file without `info` is still minor 0 and reads
as before ([gladdoc.md](gladdoc.md), Info).

### 1.0

The first released version (Alpha): `document.json`, the `.gdt` text, ids and symbols,
namespaces and the declared normalisations, as [gladdoc.md](gladdoc.md) describes them.

## .gladsheet

### 1.1

`info` in `workbook.json`: the common metadata ([README.md](README.md), Common metadata). The
metadata Excel keeps in `docProps/core.xml` (title, creator, keywords, description, language)
moves into `info`, which also keeps what Excel cannot hold (the authors' roles, the license,
license text and source, every language). A file without `info` is still minor 0 and reads
as before ([gladsheet.md](gladsheet.md), Info).

### 1.0

The first released version (Alpha): `workbook.json`, the `.gst` sheet files, styles, names,
the layout marks and the declared normalisations, as [gladsheet.md](gladsheet.md) describes
them.

## .gladmusic

### 2.0

The first released version (Alpha): the envelope, tracks, sections and bars, and the bar,
event and pattern strings, as [gladmusic.md](gladmusic.md) describes them. Schema 1, the
preview before 2.0, was never released, and GladOffice does not read it.

## glad-svg (the SVG editor's model)

### 1.1

`info`, the common metadata ([README.md](README.md), Common metadata), carried in the markup
too as Dublin Core RDF ([docs/spec/svg-editor.md](../spec/svg-editor.md), File format, Info).
A model without `info` is still written as 1.0.

### 1.0

The first released version (Alpha): the project model in `<metadata><gladoffice:svg>`, laid
out for git, as [docs/spec/svg-editor.md](../spec/svg-editor.md), File format, describes it.
