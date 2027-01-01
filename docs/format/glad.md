<!-- SPDX-License-Identifier: Apache-2.0 -->

# The `.glad` format (schema 6)

A `.glad` file is a document of the GladOffice canvas apps: a design, a presentation, a
website, a set of app screens or a video. It is a ZIP package (or a folder with the same
files) around a few JSON files: `document.json` with the document's own fields and the
order of its pages, and one file per page. Every picture, sound, video, 3D model and music
score the document uses is stored once beside them. Fonts are named by their family; a
document may also carry the files of the fonts it uses (`fonts`, below).

**Status: compatible from Alpha on.** From Alpha on, changes are additive and compatible;
a file of a newer minor version opens read-only ([README.md](README.md), Status).

|                 |                                          |
| --------------- | ---------------------------------------- |
| Extension       | `.glad`                                  |
| Media type      | `application/vnd.gladoffice.design+zip`  |
| Container       | ZIP, or a folder with the same files     |
| Version fields  | `"format": "glad"`, `"schema": 6` and `"minor"` (absent: 0) in `document.json` |
| JSON Schema     | [gladoffice.com/schema/glad.json](https://gladoffice.com/schema/glad.json) (this version, pinned: [glad-6.1.json](https://gladoffice.com/schema/glad-6.1.json)) |
| Reader, writer  | `readGlad`, `writeGlad` (`packages/artboard/src/export/glad-package.ts`) |
| The JSON files  | `packageJson`, `assemblePackage` (`packages/artboard/src/export/glad-files.ts`) |
| Folder form     | `readPackageFolder`, `writePackageFolder`, `packPackage` (`packages/platform/src/package-folder.ts`) |

The specification the code follows is
[docs/spec/editors/design.md](../spec/editors/design.md) (The .glad file). For people,
the Help page [gladoffice.com/help/formats/glad](https://gladoffice.com/help/formats/glad)
explains the format; for an AI agent that writes a file for someone to open,
[gladoffice.com/agents.md](https://gladoffice.com/agents.md) is a shorter guide with an
example of each kind. This page is the reference for someone who writes a reader or a
writer.

## The package

A `.glad` file is a ZIP archive with these entries, in this order:

1. **`mimetype`**, stored (not compressed), with no extra field and its sizes in its
   local header: the ASCII text `application/vnd.gladoffice.design+zip`. It must be the
   first entry. It is how a program tells a `.glad` from any other ZIP (EPUB and
   OpenDocument do the same).
2. **`kind`**, stored, only when the document has a `kind` (below): the same word as
   `document.json`'s `kind`. GladOffice reads it without unzipping, to choose the editor
   and draw the file's tile before any other code loads. The reader of the document
   ignores it; `document.json` is the truth: for a package without the entry, GladOffice
   reads `document.json`'s `kind` before it chooses the editor. Write it whenever
   `document.json` has a `kind`, so the file opens without that extra read.
3. **`document.json`**, deflated: the document's own fields and the order of its pages
   (below).
4. **`media/<name>.<ext>`**, one entry per distinct embedded file (Media, below), and
   **`pages/<name>.json`**, deflated, one per page (Pages, below), all in the order of
   their names.

Every entry has its sizes in its local header (no data descriptors); the reader needs it
of `mimetype` and `kind`, which it reads by their local headers. Nothing else is written.
A file that is not a ZIP, whose first entry is not that stored `mimetype`, or that has no
`document.json` is refused. GladOffice reads at most 20 000 entries, 1 GiB an entry and
2 GiB in all.

GladOffice writes every entry with the same date (1980-01-01), so an unchanged document
saves to the same bytes.

## The folder form

The same package can be a folder whose files are exactly its entries, with the same bytes:

```text
launch.glad/
  mimetype          application/vnd.gladoffice.design+zip
  kind              design
  document.json
  media/
    2886e94c0bf10508.svg
    9c1d0e7a44b2f310.webp
  pages/
    cover.json
    Xk2pQ7rLm0.json
```

It is the form to keep in git (Keeping a design in git, below): each page and each picture
is a file of its own, and the JSON files change by lines. A folder is a `.glad` folder when
it has a `mimetype` file whose text is `application/vnd.gladoffice.design+zip`; a final
newline (LF or CR LF) after it is allowed. GladOffice names the folder `<name>.glad`, but
the name is a convention, as with the unpacked forms of EPUB and OpenDocument: nothing in
the folder depends on it, so renaming the folder changes no file. Dot-files and
dot-folders (`.git`, `.gitattributes`) are never read or touched; keep other notes outside
the folder, since a save removes any other file that is not part of the package
(`gladoffice design check` names each one, `unknown_entry`).

A folder is read by the same reader as a ZIP, with the same checks: a media file whose
bytes do not match its name is refused. GladOffice saves a folder by writing only the
files whose bytes change and removing the files the document no longer has (a media file
no longer used, the file of a deleted page), so an unchanged document changes no file.

Zipping a folder GladOffice wrote, with the entries in the order above (`packPackage`), gives
the very bytes of the `.glad` file GladOffice writes for that document; unzipping that
file gives the folder. On the command line:

```sh
gladoffice design unpack launch.glad launch-src.glad   # a file as a folder
gladoffice design pack launch-src.glad launch.glad     # and back
```

Every other `gladoffice design` command, `info`, `render`, `convert` and the MCP `design_*`
tools take a `.glad` folder wherever they take a `.glad` file, and write a folder back as
a folder.

## Keeping a design in git

The desktop app can keep a folder's history in git by itself: there each save of a `.glad` is
a version, its folder form kept as its files ([docs/spec/git-folder.md](../spec/git-folder.md)).
By hand:

1. Turn the design into a folder: save it as a folder in GladOffice, or run
   `gladoffice design unpack launch.glad launch.glad-src` (any folder name works; GladOffice
   itself names the folder `launch.glad`).
2. Add the `.gitattributes` below to the repository, then commit the folder as any other
   files.
3. Work on branches as usual. GladOffice and the command line save only the files that
   changed, so a commit shows the lines that changed in `document.json` and in the page
   files, and the pictures added or removed.

What a change touches:

- **Editing a page** (moving an element, changing its colour, adding one) changes lines of
  that page's file only.
- **Moving a page** changes one or two lines of `document.json` (the list of pages) and no
  page file.
- **Adding a page** adds a line to `document.json` and a page file; deleting one removes
  the line and the file.
- **Renaming the document** changes its `name` line.

Two branches merge with plain `git merge` when they change different things: elements on
different pages, different elements of one page (not side by side), a page moved on one
branch and edited on the other, or different media (each picture is a file named by its
hash, so two branches that add the same picture add the same file). They conflict when
both insert at the same place, such as two pages added after the same page (two lines at
one place of the list) or two elements added at the end of the same page, or when both
change the same line or lines next to each other (two fields of one element, say: git
merges by lines and needs an unchanged line between two changes). Resolve such a conflict
as in any JSON file: keep both insertions (each item is whole lines; mind the comma
between them), or keep one side (`git checkout --ours` or `--theirs` on the file). A media
file never conflicts: keep every media file either side added; one no longer used is
removed at the next save. Keep every page file a side added, and its line in the list:
the reader refuses a page file the list does not name, so a page is never dropped unseen.
Then check the result with the real reader before you commit:

```sh
gladoffice design check launch.glad-src
```

It reads the folder as GladOffice opens it and names any field or JSON error with its file
and path. To hand the design to someone as one file, `gladoffice design pack
launch.glad-src launch.glad` writes the `.glad` file.

### .gitattributes

```gitattributes
**/*.glad/media/** binary
**/*.glad/*.json text eol=lf
**/*.glad/pages/*.json text eol=lf
**/*.glad/mimetype -text
**/*.glad/kind -text
```

Git must never change the bytes of these files. A media file is named by the hash of its
bytes, so a checkout that turned an SVG's line ends into CR LF (Git for Windows does this
to files it takes for text by default) would make the file disagree with its name, and the
reader would refuse the design. `binary` keeps every media file as it is and out of line
diffs; `eol=lf` keeps the JSON files as GladOffice writes them (LF line ends) on every
system, while they still diff and merge by lines, so a save on Windows does not rewrite
every line; `-text` keeps `mimetype` and `kind` byte for byte. The patterns start with
`**/` so that they match a `.glad` folder at any depth; a pattern with a slash in it is
otherwise matched from the folder of the `.gitattributes` only. They match folders named
`<name>.glad`: for a folder named otherwise, write its path instead of `**/*.glad`.

## Media

In the JSON files, a string that is exactly `media/<16 hex digits>.<ext>` and names an
entry of the package stands for that file: the reader replaces it with the file as a
`data:` URL of the extension's media type before it checks the document. A `media/` path
with no entry stays a plain string (and a picture with such a source opens as an empty
frame). A `data:` URL may also stay inline in a JSON file; the reader accepts both.

A file is named by the first 16 hex digits of the SHA-256 of its bytes, so a picture used
twice is stored once. The reader checks every name it uses against its bytes and refuses a
file whose media do not match their names ("media/… does not match its contents").
GladOffice writes the files in the order of their names. Files in a format that is
already compressed are stored; the others are deflated.

| Extension   | Media type                               | Stored or deflated |
| ----------- | ---------------------------------------- | ------------------ |
| `webp`      | `image/webp`                             | stored   |
| `jpg`       | `image/jpeg`                             | stored   |
| `png`       | `image/png`                              | stored   |
| `gif`       | `image/gif`                              | stored   |
| `avif`      | `image/avif`                             | stored   |
| `svg`       | `image/svg+xml`                          | deflated |
| `mp3`       | `audio/mpeg`                             | stored   |
| `m4a`       | `audio/mp4`                              | stored   |
| `aac`       | `audio/aac`                              | stored   |
| `ogg`       | `audio/ogg`                              | stored   |
| `opus`      | `audio/opus`                             | stored   |
| `flac`      | `audio/flac`                             | stored   |
| `weba`      | `audio/webm`                             | stored   |
| `qta`       | `audio/quicktime`                        | stored   |
| `wav`       | `audio/wav`                              | deflated |
| `mp4`       | `video/mp4`                              | stored   |
| `webm`      | `video/webm`                             | stored   |
| `mov`       | `video/quicktime`                        | stored   |
| `glb`       | `model/gltf-binary`                      | deflated |
| `ttf`       | `font/ttf`                               | deflated |
| `otf`       | `font/otf`                               | deflated |
| `gladmusic` | `application/vnd.gladoffice.music+json`  | deflated |
| `js`        | `text/javascript`                        | deflated |

The writer moves a `data:<type>;base64,<data>` URL into `media/` only when its type is in
this table and its base64 is canonical, so that the reader gives back exactly the same
URL; any other `data:` URL stays inline. Pictures never come from another site: an image
source that is not a `data:` URL, a `blob:` URL, a path on GladOffice's own origin or `""`
is cleared when the file opens, and a video or audio element must play from the file
itself.

## The JSON files

Each JSON file holds one JSON object, UTF-8. A reader takes any valid JSON, minified
included. GladOffice leaves out the fields equal to their default (Defaults, below) and
lays the rest out for git (Layout, below).

### Layout

GladOffice writes `document.json` and each page file so that a change to a design is a
change to a few lines, and two people's changes to different parts of it merge with plain
`git merge`:

- LF line ends, two spaces of indent, no trailing whitespace and a final newline.
- Keys in one fixed order at every level: `schema`, `id`, `type`, `kind`, `name`, `x`, `y`,
  `width`, `height` first, the other keys in code-point order, then `app`, `extensions`,
  `masters`, `page`, `pages`, `elements`, `children` (the long lists last). The contents of
  `extensions` keep their own order, and `info` has its fields in the order of Info (below).
- An object or a list is written on one line (`{"duration": 500, "effect": "fade"}`, with
  `", "` and `": "` between its parts) when that line, indent included, is at most 120
  characters and holds no list of pages or elements; otherwise one field or one item per
  line. The document, every page (master pages too) and the lists `pages`, `masters`,
  `elements` and `children` are always one field or one item per line, so adding an element
  adds lines and changing a field changes that line only.
- Numbers are JSON's shortest text that reads back as the same number.
- No save times and no counters: a document has no `createdAt` or `updatedAt` (a field the
  format does not define: a reader ignores them; two branches would always
  change that line), and every id it makes is a random
  10-character string, so two branches that each add things never make the same id.

The same document always saves to the same bytes. The layout costs little: on our sample
designs the `.glad` file grows by under 1 % (the uncompressed JSON is two to two and a half
times its minified size).

### The document

`document.json`:

| Field         | Required | Meaning |
| ------------- | -------- | ------- |
| `format`      | no | `"glad"`, the kind of file; GladOffice always writes it (a file from before Alpha may lack it) |
| `schema`      | yes | `6`, the major version (Versions and extensions, below) |
| `minor`       | no | the minor version, a whole number; absent: `0`. GladOffice writes it only above 0 |
| `name`        | yes | the document's name, set by the person or the program that made it; never taken from the file's or folder's name |
| `width`, `height` | yes | the page size in px, both above 0 |
| `pages`       | yes | the pages in order, as the names of their files: at least one (Pages, below); a video's pages are its scenes |
| `id`          | written | a string that names the document |
| `kind`        | no | `design`, `deck`, `site`, `app` or `video` (Kinds, below); another value is dropped |
| `layouts`     | no | a deck's slide layouts when it has no `masters` (a deck imported from PowerPoint); with `masters` they are derived from the layout pages and not written; absent: the built-in set |
| `masters`     | no | a deck's slide masters and layouts, as pages (`{id, name, kind: "master" \| "layout", page, …}`), inline; a layout is of the nearest master before it. A layout made as a copy has `copyOf` (minor 1): `{id, elements}`, the layout it was copied from and a map from that layout's element ids to the copy's |
| `sections`    | no | a deck's sections, in order: `{id, name, start}` (`start` is the page id of its first slide) |
| `flyThrough`  | no | a deck's or video's fly-through: its `kind` (`strip`, `model`, `road`, `space`, `canvas` or `fixed`), its `stops` keyed by page id, its items and settings; an unknown kind is kept verbatim and not drawn ([docs/spec/fly-through.md](../spec/fly-through.md), 1) |
| `theme`       | no | a deck's theme: `colors` (the twelve PowerPoint slots `dk1` … `folHlink` as `#rrggbb`) and `fonts` (`major`, `minor`) |
| `customShows` | no | named runs of slides: `{id, name, pages}` (page ids) |
| `show`        | no | a deck's Set Up Slide Show settings: `{loop?: true}` (Loop until Esc: after the last slide the show starts again at the first) |
| `recording`   | no | minor 1: a deck's recorded talk (A recorded talk, below) |
| `audio`       | no | a video's sound clips, any number (Animation and time, below) |
| `captions`    | no | a video's captions, at most 2000 cues (below) |
| `film`        | no | a video's motion blur, grade and grain ([docs/spec/motion/film-post.md](../spec/motion/film-post.md)) |
| `colorScheme` | no | the light and dark colour schemes by role ([docs/spec/editors/design-styles.md](../spec/editors/design-styles.md), Light and dark colours) |
| `site`        | no | a website's settings: `title`, `description`, `shareImage`, `favicon`, `lang`, `url`, `form`, `standardPages` (`{article?: true, lists?: true}`: the standard pages that are on; absent: both off), `publish` (minor 1: where the site was last published, an entry for each target, [docs/spec/publish-site.md](../spec/publish-site.md); `cloudflare`: `{account, name, address?}`, the account and the Worker; `github`: `{repository, branch?, folder?, astro?: true, hugo?: true, actions?: true}`, `astro` and `hugo` never both; a malformed entry is dropped) |
| `fonts`       | no | embedded fonts: `embed`, `scope`, `families` and `files` (Embedded fonts, below) |
| `info`        | no | Document properties › Info: the common metadata and `subject`, `category`, `company` (Info, below) |
| `app`         | no | GladOffice's own fields (App fields, below) |
| `extensions`  | no | data of other programs, kept verbatim and never interpreted (Versions and extensions, below) |

### Embedded fonts

A document whose user chose to embed fonts ([docs/spec/font-embedding.md](../spec/font-embedding.md))
has `fonts: {embed, scope, families, files}`: `embed` (boolean) and `scope` (`"font"`, `"slices"` or
`"characters"`: Whole font, Used slices or Used characters; absent: Used characters) are the stored
setting, and `files` lists one face each:
`{family, style, src}` with `style` one of `regular`, `bold`, `italic`, `boldItalic` and `src`
a `media/<16 hex>.ttf` or `.otf` entry (a static single-face TrueType or OpenType file). A
reader registers each face under its family and style before it draws text in that family;
an embedded family wins over a reader's own face of that name. `families`, when present, is
the user's explicit choice of families (absent: the default choice).

Reserved for Beta: an optional `weight` on a face (100 to 900, for text set in a weight
other than 400 or 700) and variable fonts (one file for a range of weights). Each arrives
with a higher minor (Versions and extensions), so a file that has them opens read-only in
this version; a writer must not use the names for anything else. This version keeps only
the four styles above: a face with another key is dropped as malformed when the file opens,
and `gladoffice design check` names it (`value_reset`).

### Info

`info` is the document's Document properties › Info
([docs/spec/document-info.md](../spec/document-info.md)): the common metadata
([README.md](README.md), Common metadata: `title`, `description`, `keywords`, `authors`,
`license`, `licenseText`, `source`, `language`) and three strings of Office's own,
`subject`, `category` and `company` (at most 4,096 characters each), in that order. A writer
writes `info` only when one of its fields is not empty, and leaves empty fields out.

```json
"info": {
  "title": "Spring menu",
  "keywords": ["menu", "spring"],
  "authors": [{ "name": "Ann Lee" }, { "name": "Bo Chen", "role": "illustrator" }],
  "license": "CC-BY-4.0",
  "language": ["en"],
  "company": "Lee & Chen"
}
```

`info` is read tolerantly, as an object nested in a field (Unknown keys inside a field): a
value of the wrong shape is dropped, a string over its limit is cut, and `gladoffice design
check` names each (`value_reset`), a key that is not one of the fields above included; an
`info` that is not an object is dropped.

### A recorded talk

A deck presented once and kept (minor 1; [docs/spec/editors/design-slide-tools.md](../spec/editors/design-slide-tools.md),
Record a talk). Every time in `recording` is ms on the recording's own clock, from 0 to `duration`:

- `voice`: the speaker, a list of clips in order of time, `{src, at, duration}`: `src` a `media/<16 hex>.weba` (or
  other audio) entry played from its start at `at` for `duration`; absent when none was kept.
- `camera`: the speaker's picture: `clips` as the voice's, their `src` a `.webm` or `.mp4` entry; `corner`:
  `top-left`, `top-right`, `bottom-left` or `bottom-right` (absent); `size`: `small`, `medium` (absent) or
  `large`; `shape`: `rectangle` (absent), `round`, `hexagon` or `heart`; `place`: `[x, y]`, 0 to 1, in place of
  a corner: how far right and down it is, as shares of the room the slide leaves it; `hidden`: the ids of the pages shown without it.
- `slides`: each slide as it came on show, in order of time, a slide as often as it was shown:
  `{page, at, back?, zoom?, clicks?, on?}`. `page` is the page id (of one no longer in the file a
  reader plays nothing: the time until the next slide is left out, with the sound and picture of it); `back: true` shows it finished,
  `zoom: true` zooms it in (a followed zoom) instead of its own transition; `clicks` are the times its
  click builds were played, in order (of a slide with a `timeline`, by turns when it came to a
  pause point or its end and when a click played on, each the first time); `on` the clicks on elements that start effects of their own
  (`clickOn`), `{at, id}`.
- `screens`: when the screen was `black` or `white`: `{at, end, color}`.
- `ink`: the pen's strokes, and with `highlighter: true` the highlighter's,
  `{page, at, end, gone?, d, highlighter?}`: drawn from `at` to `end` along the SVG path
  `d` (`M` and `L` only, in page px), shown whenever its slide is, until it was erased at `gone`.
- `laser`: where the laser pointed, a list of trails of `[ms, x, y]` in page px on the slide shown
  then; the dot moves evenly between two points and is off between two trails.

```json
"recording": {
  "duration": 9200,
  "voice": [
    { "src": "media/5f0c1f4f3a0d9b21.weba", "at": 0, "duration": 6300 },
    { "src": "media/c21b7e90aa4d5f13.weba", "at": 6300, "duration": 2900 }
  ],
  "camera": {
    "clips": [{ "src": "media/9e07d1b2c8f3a645.webm", "at": 30, "duration": 6270 }],
    "shape": "round"
  },
  "slides": [
    { "page": "p1", "at": 0, "clicks": [2100, 4000] },
    { "page": "p2", "at": 6300 }
  ],
  "screens": [{ "at": 8000, "end": 9200, "color": "black" }]
}
```

A malformed `recording` is dropped whole.

### Pages

`document.json`'s `pages` lists the pages in order, each by the name of its file: the page
named `cover` is the entry `pages/cover.json`. A name is 1 to 64 of the letters `A-Z`,
`a-z`, the digits, `_` and `-`, and starts with a letter or a digit; no two names of a
document are the same ignoring case (so the folder form works on file systems that ignore
case). GladOffice names a page's file after the page's `id` when the id is such a name and
no earlier page took it, and otherwise `page-` and the 8 hex digits of the FNV-1a hash of
the id; either way the name follows the page wherever it moves. The page's `id` is inside
its file. Moving a page changes the list only; editing a page changes its file only.

The reader refuses a list that is not such names, a name listed twice, a listed file that
is missing, and a file under `pages/` that the list does not name, each with the file
named. Masters' pages (a deck's slide master and layouts) stay inline in `document.json`.

A page file holds one page:

| Field          | Required | Meaning |
| -------------- | -------- | ------- |
| `id`           | yes | a string, unique in the document; links point at it ([ids of samples](#ids-of-samples)) |
| `elements`     | yes | the page's elements, back to front (may be empty) |
| `background`   | default | a colour (`"#f7f3ea"`) or a gradient `{type: "linear" \| "radial", angle, stops: [{color, offset}, …]}`; white when absent |
| `height`       | no | this page's height when it differs from the document's (a long web page) |
| `name`         | no | a web page's or app screen's name (navigation, export file names) |
| `notes`        | no | a slide's speaker notes (plain text) |
| `hidden`       | no | a slide skipped when presenting |
| `layout`       | no | the id of the slide layout it was made from |
| `timeline`     | no | minor 1: the slide plays on a clock: `{length, segments}` (A slide's timeline, below) |
| `hidesGraphics` | no | minor 1: `true`: the slide hides its master's and layout's graphics, also when it has no hidden `master` copies of them |
| `transition`   | no | how the page enters in a show or a video: `{effect, duration, params?}` |
| `transitionSound` | no | the sound the page plays when it appears |
| `advanceAfter` | no | milliseconds before the show moves on by itself; a video scene's exact length |
| `camera`       | no | a camera move over the page: `{move, amount?, duration?, direction?}`, `move` one of `drift`, `push-in`, `pull-out`, `depth-parallax` and `rack-focus` |
| `flyThrough`        | no | a website page's fly-through, as the document's, its stops keyed by the section group's element id ([docs/spec/fly-through.md](../spec/fly-through.md), 1) |
| `backgroundImage` | no | a picture over `background` |
| `grain`        | no | a print texture over the page |
| `comments`     | no | review comments |
| `autoLayout`, `responsive` | no | a website page's layout and its tablet and phone changes ([docs/spec/auto-layout.md](../spec/auto-layout.md)) |
| `fold`         | no | minor 1: the page is one side of a folded leaflet: `{type, direction?, panels?, side?}` (Folded pages, below) |
| `post`         | no | a website's `article` page as a post: `{date, author?, category?, tags?, excerpt?, draft?}`; `date` is an ISO 8601 day (`2026-11-27`), `tags` a list of strings, `draft: true` leaves it out of exports ([docs/spec/template-semantics.md](../spec/template-semantics.md), Semantic websites). Content, so a plain field, not in `app` |
| `app`          | no | GladOffice's own fields (App fields, below) |
| `extensions`   | no | data of other programs, kept verbatim and never interpreted |

`post` also has `slug` (decision 2026-12-31): the article's address, `blog/<slug>/`, and the name of its file
in an Astro project. Small letters of any script (NFC), digits and hyphens, at most 80 characters, not digits
alone, and unique in the document. It is set once, when the website is first exported or published, and
stays when the title, the page's name or the order changes. `""`: not set yet, the title will give it.
Absent: the document is older than the field, and the article keeps the address made from the page's name.
A program that copies a page writes `""` in the copy.

### Folded pages

A design's page may be one side of a folded sheet (minor 1; [docs/spec/leaflets.md](../spec/leaflets.md)).
`fold.type` is `half`, `roll` (a trifold whose flap folds in), `z`, `gate`, `accordion` or `cross`
(a row of folds, then one across them). `direction: "horizontal"` runs the fold lines across the page;
absent, they run down it. `panels` holds the panels' widths in proportion, as on the outside from its
left (top) edge: 2 for `half`, 3 for `roll`, `z` and `gate`, 3 to 12 for `accordion`, 2 to 8 for
`cross`; absent, the type's own widths. `side: "inside"` marks the sheet's other side, whose widths
are mirrored. The fold changes nothing that is drawn; a malformed one is dropped.

```json
"fold": { "type": "roll", "panels": [97, 100, 100], "side": "inside" }
```

### Elements

Every element has these fields:

| Field      | Required | Meaning |
| ---------- | -------- | ------- |
| `type`     | yes | a string. Known types are `text`, `image`, `shape`, `line`, `group`, `table`, `chart`, `media`, `embed`, `form`, `model3d`, `lightfield` or `code` |
| `x`, `y`, `width`, `height` | yes | its box in px from the page's top left (in a group, from the group's) |
| `id`       | written | a string, unique in the document ([ids of samples](#ids-of-samples)) |
| `rotation` | default | degrees clockwise around the centre; 0 |
| `opacity`  | default | 0 to 1; 1 |
| `name`     | no | a label in the Layers panel |
| `poster`   | no | a static picture of the element, stored like other pictures under `media/` |
| `link`     | no | `{page: "<page id>"}` or `{url: "https://…"}` (also `mailto:` and `tel:`) |
| `animation`, `animations` | no | the element's first effect, and further effects (Animation and time, below) |
| `time`     | no | when it shows on a video scene's clock (below) |
| `locked`, `hidden` | no | booleans |
| `master`   | no | drawn by a slide master or layout (Hide background graphics hides it) |
| `motionBlur` | no | `false`: never motion-blurred in a video's export |
| `chrome`   | no | `"status-bar"`: a phone's status bar drawn in an app design |
| `depth`    | no | −1 (far) to 1 (near), or `null` (fixed), for camera moves |
| `reveal`   | no | on a fly-through stop with zoom reveal ([docs/spec/fly-through.md](../spec/fly-through.md), 11.3): `true` fades the element in as the camera arrives, `false` keeps it visible; absent: a title or heading stays and the rest reveals |
| `layout`, `responsive` | no | auto layout and breakpoints (websites) |
| `clipShape`, `blend` | no | a mask shape and a blend mode |
| `app`      | no | GladOffice's own fields (App fields, below) |
| `extensions` | no | data of other programs, kept verbatim and never interpreted |

#### Ids of samples

An id is any string, and a reader needs to know nothing about its form. GladOffice gives an
element that comes in with a template an id of 10 letters or digits, `_` and 7 characters, a
print of the element's fields without its look and place, and gives the template's pages such an
id for their notes. While
the print fits, another template takes the element away as a sample; an element with any other id,
or changed since, is the user's and is kept
([docs/spec/template-semantics.md](../spec/template-semantics.md), Samples). A program that writes
`.glad` files gives its elements ids of its own, such as `t1`. The page GladOffice adds for what
had no room on a page has that page's id, `_rest_` and 7 characters, a print of what the user has
on it; a page with any other id, or changed since, is a page of the user's.

Each type adds its own fields. The required ones decide whether the file opens:

| Type         | Required besides the common fields | Main other fields |
| ------------ | ---------------------------------- | ----------------- |
| `text`       | (none) | `text` (`\n` between paragraphs), `paragraphs` (rich text runs; runs that do not join to `text` are dropped. `text` is written even when `paragraphs` holds the same words, on purpose: a tool that knows only plain text reads, searches and diffs the words, and the reader checks the runs against it), `fontFamily`, `fontSize`, `fontWeight`, `color`, `align`, `lineHeight`, `letterSpacing`, `italic`, `underline`, `strike`, `verticalAlign`, `autoHeight` |
| `image`      | (none) | `src`, `alt` (the picture's text alternative, at most 2,000 characters, before 6.1 at most 250; `""` marks a decorative picture), `cropX`, `cropY`, `cropScale`, `radius` (px or `"circle"`), `flipH`, `flipV`, `filters`, `mask`, `living` (a Living Photo), `pixelated` (`true`: drawn with nearest-neighbour pixels at any size, for pixel art; absent: smooth) |
| `shape`      | (none) | `shapeId`, `fill` (a colour, `"transparent"` or a gradient), `stroke`, `strokeWidth`, `path` (SVG path commands, at most 500,000 characters) |
| `line`       | (none) | `stroke`, `strokeWidth`, `strokeStyle`, `startCap`, `endCap` |
| `group`      | `children` (a list of elements, at most 64 groups deep) | `alt` (as an image's; it speaks for everything in the group; 6.1), `autoLayout`, `scaleContent`, `honeycomb` (`{columns, gap}`: the children are the cells of a hive), `diagram` and `diagramParts` (A diagram, below), `map` (a map: its region, projection, places, routes, highlighted countries, values, camera and colours, from which an editor rebuilds its parts; a reader without it keeps the group, whose parts still draw and animate; [docs/spec/map-element.md](../spec/map-element.md)) |
| `table`      | `columns` (widths above 0), `rows` (each with a `height`) | `cells` in each row, `fontFamily`, `fontSize`, `color`, `padding`, `borderColor`, `borderWidth` |
| `chart`      | `chart: {type, categories, series}` (1 to 255 series, at most 1,000 categories, names of at most 500 characters) | `alt` (as an image's; 6.1), `legend` and the chart's other options |
| `media`      | `kind` (`video` or `audio`), `src` (the file, from the package), `mimeType` | `poster`, `loop`, `volume`, `music` (a library piece, its score as a `.gladmusic` file, `edited: true` when edited in GladOffice); a video's framing, the picture's numbers: `fit` (`"cover"`; absent: contained), `cropScale` (1 to 10), `cropX`, `cropY` (0 to 1; 0.5 centred) and `filters` ([docs/spec/video.md](../spec/video.md), 11, Framing a clip) |
| `embed`      | `kind` (`iframe` or `snippet`), `code` (the embed code a site gives) | the rest is filled from the code |
| `form`       | `control`, `label` | ([docs/spec/editors/website-app.md](../spec/editors/website-app.md)) |
| `model3d`    | `src` (a GLB file, from the package: a `.glad` always carries the model itself, never a library reference), `camera` (`azimuth`, `elevation`, `distance`, `fov`, `target`) | `poster` ([docs/spec/scene3d-embed.md](../spec/scene3d-embed.md)) |
| `lightfield` | `field` with 1 to 8 `layers` | `poster` ([docs/spec/video.md](../spec/video.md), 14) |
| `code`       | `src` (the script, a `media/` `.js` file), `runtime` | `poster`, `params`, `seek`, `posterTime`, `posterOf` (The code element, below) |

A diagram: a group with `diagram` (minor 1) is a SmartArt diagram. `diagram` is
`{layout, nodes, rtl?}`: `rtl` says that it runs from the right (`true`) or the left (`false`);
absent, the first letter with a direction in the outline says it. `layout` is one of `basic-list`, `vertical-bullet-list`,
`basic-process`, `chevron-process`, `basic-cycle`, `org-chart`, `basic-pyramid`,
`basic-matrix`, `basic-venn`, `radial`, `mind-map`, `flowchart-down` and `flowchart-right`, and
`nodes` is the outline in order, 1 to 500 of `{id, text, level, picture?, kind?, label?, links?, collapsed?}`.
`level` is 0 for a top-level node, at most 32; a node's parent is the nearest earlier node one
level up. `collapsed: true` hides what is below a mind map's or a flowchart's node: the children that
draw it are `hidden`. `kind`, `label` and `links` are a flowchart's: `kind` is `start`, `decision` or `end`
(absent: a step), `label` the text on the link into the node, `links` at most 20 of
`{to, label?}`, links to other nodes by id ([docs/spec/diagrams.md](../spec/diagrams.md)).
`diagramParts` maps a child's id to the id of the node it draws, to `label:<node>` or
`link:<node>><target>` for the text on a link, to `more:<node>` for the number of nodes a
collapsed one hides, to `line:<node>` for the line into a node or
`line:<node>><target>` for another one, or to `""` for a line of the other layouts; a child it does not
name is the user's own. The
children are ordinary elements, so a reader that only draws may ignore both fields
([docs/spec/smartart.md](../spec/smartart.md)).

A placeholder paragraph may carry an `inherited` object. It records the resolved
`fontSize`, `fontFamily`, `color`, `fontWeight`, `italic`, `letterSpacing`, `align`,
`lineHeight`, `spaceBefore`, `spaceAfter` and `marker` (including indents) it inherits
at its level, in the same units as the text. No spacing is 0 and no marker is null.
The first paragraph also records inherited box `autofit` (`none`, `resize` or `shrink`).
Change Layout updates only properties present here whose resolved values still match.
Without this object the text keeps its formatting on Change Layout.

An element that misses a required field, or whose `type` is not a string, makes the whole
file refused with the page and the element named ("Not a valid .glad design file: page 2,
element "logo" (image) has no position or size"). A field a document, page or element of a
known type may not have is refused too, with its file and path ("Not a valid .glad design
file: unknown field pages/intro.json: elements[3].note; another tool's data belongs in
"extensions""); put
data of your own in `extensions` (Versions and extensions, below). A malformed value of a
known optional field is reset to its default, or dropped, and the file still opens;
objects inside a field (an animation, a chart, a table cell) keep that rule for their own
values. `gladoffice design check` names every value the reader reset, with its file and
path (`value_reset`), so a writer learns about it.

### Unknown keys inside a field

Only the document, a page (master pages too), an element of a known type and an `app` object
are strict. An object nested in one of their fields (an `animation`, a page's `transition`,
a caption cue, a chart's series) is not: a key it does not define is **kept**, written back
when GladOffice saves, and never read. `gladoffice design check` warns about each one
(`unknown_field`, with its file and path), since a misspelt key there does nothing. The keys
each nested object may have are generated from the model's types (`NESTED_FIELDS`,
`packages/artboard/src/export/glad-nested-fields.ts`); a map keyed by ids or names (an
effect's `params`, `extensions`) takes any key. A few nested objects are rebuilt when the
file opens and lose a key they do not define instead (a caption's `style`, an embedded font
face, a word of a caption); `design check` names each such key (`value_reset`). From Beta
on, a new key inside a field raises the minor like any new field (README.md, Versions and
extensions).

The fields each level may have are generated from the TypeScript types in
`packages/artboard/src/types.ts` (`ArtboardDocument`, `Page`, `ElementBase` and each element
type, which give every field's meaning) into
`packages/artboard/src/export/glad-fields.ts` (`DOC_FIELDS`, `PAGE_FIELDS`,
`ELEMENT_FIELDS` per type); the tables above list the document's and the page's fields
and the fields every element type shares, with GladOffice's own fields moved into `app`.

### Element types added later

An element type added in a later version MUST carry a `poster`: a static picture of the
element. A reader that knows the type keeps the poster and draws the element itself. A
reader that does not know the type, at any minor version, does not drop the element:

- It draws the `poster` fitted into the element's box, or, without a poster, a neutral box
  labelled "Needs a newer GladOffice". The box still needs finite `x`, `y`, `width` and
  `height` (inside a group too); every other field of such an element is opaque.
- The element can be selected, moved, resized, rotated, copied, duplicated, reordered,
  renamed, locked, hidden and deleted; its content cannot be edited.
- Saving, Save As included, writes the element back as it was read, in its original key
  order, with the `media/` files its fields refer to by path; only the common fields the
  person changed (position, size, rotation, opacity, name, locked, hidden) differ. Only the
  `poster` becomes a data URL in memory.
- Exports (PNG, PDF, PPTX, HTML, SVG, video) draw the poster or the box.
- `gladoffice design check` warns (`unknown_element`) and never fails on it.

### The code element

The type `code` is the code layer ([docs/spec/code-layer.md](../spec/code-layer.md)): a box whose own script draws on a canvas, run by GladOffice in a sandboxed
frame with no network, on the host's clock, and only once this device trusts the script. A
reader that does not run code (an older GladOffice among them) draws its `poster`.

```json
{"type": "code", "x": 0, "y": 0, "width": 1080, "height": 1080,
 "poster": "media/<16 hex>.webp", "src": "media/<16 hex>.js",
 "runtime": "canvas2d", "params": {"speed": 1}, "seek": true, "posterTime": 2}
```

- `poster`: a static picture of the element, what a reader that does not run the code draws
  and exports. A writer MUST write it (Element types added later); GladOffice's reader still
  opens a code element without one and draws a neutral box labelled "Code" instead.
- `src` (required): the script, a `media/<16 hex>.js` file of the package (UTF-8), never a
  URL; a `data:text/javascript;base64,` URL in a JSON that leaves media inline.
- `runtime` (required): `canvas2d` or `webgl2`. Another name is kept and saved back, and the
  element shows its poster (a later version may add runtimes).
- `params` (optional): the values the script reads, an object of the author's own.
- `seek: true`: the script draws any moment of the page's clock on request, so a video
  export and a scrub draw the same frame as playing does. GladOffice writes it; a code
  element without it is never run.
- `posterTime` (optional): seconds on the page clock the poster shows; absent 0.
- `posterOf` (optional): what the poster was drawn from, as a light field's.

### App fields

GladOffice keeps its own bookkeeping apart from the fields another program needs to draw
the document: in an `app` object on the document, a page or an element. A reader that only
draws may ignore `app`; a writer that changes a document should keep it as it is, as
GladOffice keeps `extensions`. One of these fields outside `app`, or any other field inside
it, is refused. The list is `APP_FIELDS` (`packages/artboard/src/export/glad-schema.ts`).

| Level | Field | Meaning |
| ----- | ----- | ------- |
| document | `template` | the id of the template the document was made from |
| document | `design` | the visual-style items chosen in the Design panel ([docs/spec/template-semantics.md](../spec/template-semantics.md)) |
| document | `motion` | the motion seed and what auto-animate chose: `seed`, `family`, `palette`, `version`, `policy` |
| document | `guides` | ruler guides: `{orient: "v" \| "h", pos}` |
| document | `ramps` | colour shades in the colour picker: `{base, colors}`, at most 8 |
| document | `defaultShape` | the look new shapes take: `fill`, `stroke`, `strokeWidth`, `strokeStyle`, `shadow` |
| page | `role` | what the page is for ([docs/spec/template-semantics.md](../spec/template-semantics.md), Roles; a website's roles are `home`, `about`, `services`, `work`, `contact`, `events`, `article`, `archive`, `not-found`, `other`) |
| page | `custom` | what the user set by hand, which a visual style leaves |
| page | `decor` | `{texture?, ornaments?}`: the option ids of the texture and ornaments the last whole visual style wrote on the page (no `texture` when the user set the page's own); a change of one design item keeps it; a malformed one is dropped |
| element | `role`, `section` | what the element is for, which keeps content when a template or a style is applied; `section` names a web page's band ([docs/spec/template-semantics.md](../spec/template-semantics.md)). The website text roles include `tag`, `author`, `lead` and `legal`; the band kinds include `intro`, `posts`, `article` and `newsletter` |
| element | `deco`, `ornamentKind` | what a decoration is for a visual style |
| element | `plateCorners` | a button's or badge's plate as its template drew it: `{shapeId, adj?}` with `shapeId` `rect`, `rounded-rect` or `pill` and `adj` 0–50000, which a visual style without its own corners gives back ([docs/spec/stylepick.md](../spec/stylepick.md), 5.8.5) |
| element | `custom` | what the user set by hand, which a visual style leaves |
| element | `picture`, `pictureOrigin`, `slot` | a picture's library name, the template picture it was made with, and an empty frame left for the user's material (images) |
| element | `generated` | how GladOffice made a picture it can make again: an icon or a QR code (images) |
| element | `assetId`, `assetPack`, `assetIds` | the library asset an element came from; `assetIds`, the sorted ids a composed pixel map draws (it is no one asset) |

### Defaults

GladOffice leaves out a field equal to its default when it writes a JSON file, and fills a
missing one back before it checks the document, so a writer may leave them out too. The
table is `GLAD_DEFAULTS` (`packages/artboard/src/export/glad-defaults.ts`); a test
compares this page with it.

| Applies to | Field | Default |
| ---------- | ----- | ------- |
| `page` | `background` | `"#ffffff"` |
| `element` | `rotation` | `0` |
| `element` | `opacity` | `1` |
| `text` | `text` | `""` |
| `text` | `fontFamily` | `"Inter"` |
| `text` | `fontSize` | `24` |
| `text` | `fontWeight` | `400` |
| `text` | `align` | `"left"` |
| `text` | `lineHeight` | `1.25` |
| `text` | `letterSpacing` | `0` |
| `text` | `color` | `"#000000"` |
| `text` | `italic` | `false` |
| `text` | `underline` | `false` |
| `text` | `strike` | `false` |
| `table` | `fontFamily` | `"Inter"` |
| `table` | `fontSize` | `24` |
| `table` | `fontWeight` | `400` |
| `table` | `align` | `"left"` |
| `table` | `lineHeight` | `1.25` |
| `table` | `letterSpacing` | `0` |
| `table` | `color` | `"#000000"` |
| `table` | `padding` | `10` |
| `table` | `borderColor` | `"#9aa1ad"` |
| `table` | `borderWidth` | `1` |
| `image` | `src` | `""` |
| `image` | `cropX` | `0.5` |
| `image` | `cropY` | `0.5` |
| `image` | `cropScale` | `1` |
| `image` | `radius` | `0` |
| `image` | `flipH` | `false` |
| `image` | `flipV` | `false` |
| `image` | `filters` | `{"brightness":100,"contrast":100,"saturate":100,"blur":0,"grayscale":0,"sepia":0,"hueRotate":0}` |
| `shape` | `shapeId` | `"rect"` |
| `shape` | `fill` | `"transparent"` |
| `shape` | `strokeWidth` | `0` |
| `line` | `stroke` | `"#1f232d"` |
| `line` | `strokeWidth` | `3` |
| `line` | `strokeStyle` | `"solid"` |
| `line` | `startCap` | `"none"` |
| `line` | `endCap` | `"none"` |

`element` rows apply to every element, the others to elements of that type, on pages and
on master pages. A field equal to its default is left out only when it is equal as a whole
(`filters` with one value changed is written in full). Optional fields without a row have
no default: absent means unset. Position and size, ids and the document's own fields are
always written.

### Kinds

`kind` says what the document is, which decides the editor it opens in and how it
presents and exports:

| `kind`   | What it is | Opens in |
| -------- | ---------- | -------- |
| `design` (or absent) | a design: a post, a poster, a card | Design |
| `deck`   | a presentation; pages are slides | Presentation |
| `site`   | a website; pages are web pages, often taller than `height` | Website & App (Design on a website canvas) |
| `app`    | app screens; pages are screens | Website & App |
| `video`  | a video; pages are scenes played one after another | Video |

Common sizes: a deck 1920 × 1080, a website 1440 wide, an app screen 390 × 844, a square
post 1080 × 1080.

### Animation and time

- **Effects.** `animation` (and each of `animations`) is `{effect, duration, delay,
  trigger, order}`: `duration` and `delay` in milliseconds, `order` the play order on the
  page from 0, and `trigger` one of `auto` (as the page appears; on a website, when
  scrolled into view), `click` (a slide's next click), `loop` (repeats after the automatic
  sequence), `hover` (websites and apps) and `scroll` (follows the scroll position).
  Optional: `easing`, `params` (the effect's own parameters), `split` (`line`, `word` or
  `grapheme`, for text), `byParagraph`, `path` (a motion path: SVG `M`, `L`, `C`, `Z`
  commands), `sync` (the id of an element whose effect this one follows), `clickOn` (with `click`: the id of the
  element of the same page a click on which starts it, not any click), `sound` and
  `pptxPreset` (minor 1: the PowerPoint preset an imported effect came from, `class:id:subtype`,
  such as `entr:10:0`, and after a `#` an id the open PowerPoint file knows the effect by; an export
  writes the preset back, and nothing else reads it). The
  effects are the names in `ANIMATION_EFFECTS`
  (`packages/artboard/src/template-rules/animation-effects.mjs`): entrances such as
  `fade`, `fly-up`, `zoom`, `wipe`, `typewriter`, exits such as `fade-out` and
  `zoom-out`, emphasis such as `pulse` and many more. An effect with an unknown name is
  kept and written back, and the element shows without motion (README, Names from a
  growing list).
- **Absolute starts.** `at` on an automatic step is milliseconds on the page's (the
  scene's) clock, 0 to 1 800 000: the step starts then, whatever its order and delay.
- **Transitions.** A page's `transition` is `{effect, duration}` with an effect such as
  `fade`, `push`, `wipe`, `zoom`, `cover`, `uncover`, `dissolve`, `split`, `circle`,
  `morph` and the others in `GLAD_TRANSITIONS` (`glad-transitions.ts`). An unknown effect
  is kept and plays as a fade.
- **Scenes.** In a video, a scene lasts its page's `advanceAfter` exactly (5000 ms when
  absent; 500 to 600 000 ms; the whole video at most 30 minutes), and click steps play as
  automatic ones.
- **Element time.** `time: {start?, end?}`, in milliseconds on the scene's clock: the
  element is shown while `start ≤ t < end` (absent `start`: 0; absent `end`: the scene's
  end). Only video documents use it; other kinds keep it. A group's time holds for its
  children unless a child has its own.
- **Sound.** A video's `audio` is a list of clips `{id, track: "music" | "sfx" | "voice",
  src, name, start, duration, offset?, volume?, fadeIn?, fadeOut?, loop?, …}`, times in
  milliseconds on the video's clock; `src` is a built-in sound's id or the audio file. A
  synthesized sound effect has `src` `""` and `synth: {recipe, params?, seed, gainDb,
  pan?}` (a recipe of [sound-effects.md](../spec/sound-effects.md), Recipes: `tone`,
  `noise`, `pluck`, `bell`, `impact` or `tick`, each parameter in its range, else it plays as silence; `seed` a
  whole number, `gainDb` the peak from -60 to 12 dBFS, `pan` from -1 to 1), on the `sfx`
  track only; GladOffice renders it when it plays. A malformed clip is dropped.
  Music from GladOffice's music library also has `piece` (the library piece's id, for
  provenance) and `score`: the piece's `.gladmusic` score as it was when the music was
  added, a `media/<16 hex>.gladmusic` file (Media, above), which every clip of the piece
  shares. GladOffice plays `src`, and renders the music again (for a new trim, say) from
  `score`, never from the library's piece as it is now, so the music in a file stays as
  it was when it was added. A score is about 19 KB, 2–3 KB in the package (deflated).
- **Captions.** A video's `captions` is `{cues: [{id, start, end, text, words?}],
  style?}`, times in milliseconds, each cue at least 200 ms and at most 500 characters.
  `words` times the cue's words for karaoke captions (narration):
  `words: [{t0, t1, text}, …]`, 1 to 500 words, each word's start and end in whole
  milliseconds on the video's clock (`start ≤ t0 < t1 ≤ end`, sorted, never overlapping)
  and its text; together the words spell the cue's `text` (spaces and punctuation aside).
  Words that break a rule are dropped as a whole and the cue shows in one colour; the style's
  `readColor` and `unreadColor` colour the spoken and the coming words
  ([docs/spec/video.md](../spec/video.md), Word-timed captions).

[docs/spec/video.md](../spec/video.md) and [docs/spec/motion.md](../spec/motion.md)
specify the rest.

### A slide's timeline

Minor 1 (animated presentations, [docs/spec/editors/design-animation.md](../spec/editors/design-animation.md),
Animated presentations): a reader of minor 0 opens a file that has it read-only.

- **`timeline`** on a page: `{length, segments}`. The slide plays on a clock like a video
  scene; its elements' `time` and their steps' `at` are on that clock.
  - `length`: the clock's length in milliseconds, 500 to 600,000.
  - `segments`: `[{start, notes?}, …]`, sorted by `start`, the first at 0. A segment plays
    from its `start` to the next one's: every later `start` is a **pause point**, where the
    show stops and waits for a click (a click while it plays jumps to the pause point). After
    the last segment the show waits for the click that leaves the slide. `notes` is the
    segment's speaker notes (plain text), shown in the presenter view while it plays.
- `advanceAfter` keeps its meaning, apart from `timeline`: the time after which a
  self-running show moves on by itself. With a `timeline` it counts from the end of the
  last segment. The page's `notes` stay the whole slide's notes.

## A minimal file

`document.json`:

```json
{"format":"glad","schema":6,"id":"hello","name":"Hello","width":1080,"height":1080,"pages":["p1"]}
```

`pages/p1.json`:

```json
{"id":"p1","elements":[{"id":"t1","type":"text","x":140,"y":480,"width":800,"height":120,"text":"Hello","fontSize":96,"align":"center"}]}
```

The package holds `mimetype`, `document.json` and `pages/p1.json` (there is no `kind`
entry, because the document has no `kind`): a white square page with "Hello" in 96 px
Inter in its middle. The files are minified, which any reader accepts; GladOffice would
save them laid out, one field per line (Layout, above), as in the worked example below.

## A worked example

A video of two scenes with a picture, timed text, a transition and captions. The package:

```text
mimetype                         application/vnd.gladoffice.design+zip (stored)
kind                             video (stored)
document.json                    (below, deflated)
media/2886e94c0bf10508.svg       (below, deflated)
pages/scene-1.json               (below, deflated)
pages/scene-2.json               (below, deflated)
```

`media/2886e94c0bf10508.svg` (the name is the first 16 hex digits of the SHA-256 of these
bytes, with the final newline):

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 1080"><rect width="960" height="1080" fill="#d9a066"/><circle cx="480" cy="540" r="260" fill="#f1e3cf"/><path d="M300 640 C300 520 380 460 480 460 C580 460 660 520 660 640 Z" fill="#b5651d"/></svg>
```

Each JSON file exactly as GladOffice writes it (Layout, above). `document.json`:

```json
{
  "format": "glad",
  "schema": 6,
  "id": "harbour-teaser",
  "kind": "video",
  "name": "Harbour teaser",
  "width": 1920,
  "height": 1080,
  "captions": {
    "cues": [
      {"id": "c1", "end": 3500, "start": 0, "text": "Bread from the harbour"},
      {"id": "c2", "end": 6800, "start": 4000, "text": "Order before nine"}
    ]
  },
  "extensions": {"com.example.planner": {"campaign": "spring", "approved": true}},
  "pages": [
    "scene-1",
    "scene-2"
  ]
}
```

`pages/scene-1.json`:

```json
{
  "id": "scene-1",
  "advanceAfter": 4000,
  "background": "#0f2a44",
  "elements": [
    {
      "id": "bread",
      "type": "image",
      "x": 960,
      "y": 0,
      "width": 960,
      "height": 1080,
      "animation": {"delay": 0, "duration": 800, "effect": "fade", "order": 0, "trigger": "auto"},
      "src": "media/2886e94c0bf10508.svg",
      "app": {"role": "picture"}
    },
    {
      "id": "title",
      "type": "text",
      "x": 120,
      "y": 400,
      "width": 760,
      "height": 140,
      "animation": {"at": 500, "delay": 0, "duration": 700, "effect": "fly-up", "order": 1, "trigger": "auto"},
      "color": "#ffffff",
      "fontFamily": "Fraunces",
      "fontSize": 110,
      "fontWeight": 700,
      "text": "Harbour Bakery",
      "app": {"role": "title"}
    },
    {
      "id": "tagline",
      "type": "text",
      "x": 120,
      "y": 580,
      "width": 760,
      "height": 60,
      "color": "#cfe3ee",
      "fontSize": 44,
      "text": "Fresh every morning",
      "time": {"start": 2000},
      "app": {"role": "subtitle"}
    }
  ]
}
```

`pages/scene-2.json`:

```json
{
  "id": "scene-2",
  "advanceAfter": 3000,
  "background": "#fffaf3",
  "transition": {"duration": 500, "effect": "fade"},
  "elements": [
    {
      "id": "order",
      "type": "group",
      "x": 760,
      "y": 500,
      "width": 400,
      "height": 80,
      "animation": {"delay": 0, "duration": 600, "effect": "zoom", "order": 0, "trigger": "auto"},
      "app": {"role": "cta"},
      "children": [
        {
          "id": "order-bg",
          "type": "shape",
          "x": 0,
          "y": 0,
          "width": 400,
          "height": 80,
          "fill": "#c8553d",
          "shapeId": "pill"
        },
        {
          "id": "order-label",
          "type": "text",
          "x": 0,
          "y": 22,
          "width": 400,
          "height": 36,
          "align": "center",
          "color": "#ffffff",
          "fontSize": 30,
          "fontWeight": 600,
          "text": "Order for pickup"
        }
      ]
    }
  ]
}
```

- `kind: "video"` makes the pages scenes; the first lasts 4 s, the second 3 s and fades in
  over 0.5 s. Their order is `document.json`'s `pages`: swapping the two lines plays scene
  2 first, and no page file changes.
- The picture's `src` is the path of the SVG entry; the reader turns it into
  `data:image/svg+xml;base64,…` before it checks the document.
- The title flies up at 0.5 s whatever its order (`at`); the tagline is not drawn before
  2 s (`time.start`) and stays to the scene's end.
- `rotation`, `opacity`, the shape's `strokeWidth` and the text fields not written take
  their defaults (Defaults, above): the tagline and the button's label are in Inter.
- The `app` objects carry what each element is for (`role`), which GladOffice uses when a
  template or a style is applied; a program that only draws the video can ignore them.
- The captions run on the video's clock across both scenes.
- `extensions` carries another program's data (here a planning tool's campaign name):
  GladOffice keeps it and writes it back unchanged.

## Versions and extensions

The version is `schema`, the major version, 6, and `minor`, the minor version (absent: 0;
GladOffice writes it only above 0). This version of the format is schema 6, minor 1. The
rule, the same for all strict GladOffice formats, is in
[README.md](README.md) (Versions and extensions):

- A file of a higher major is refused as a whole with the `newer_format` error of every
  format: "This design was made with a newer GladOffice (file schema N; this version reads
  6). Update GladOffice to open it." The app shows its newer-file notice with a link to get
  the latest version; the command line gives the `newer_format` code (README.md, Versions
  and extensions). Another major is refused too ("Not a valid .glad design file: schema is
  not 6"); nothing was released before schema 6.
- A writer writes the lowest minor the file actually uses (README.md, Versions and
  extensions). GladOffice writes `"minor": 1` when the document has a field minor 1 brought
  (a page's `fold` or `hidesGraphics`, a slide's `timeline`, a deck's `recording`, a group's `diagram` or
  `diagramParts`, an animation's `pptxPreset`, a layout's `copyOf`, a media element's `clip.still` or `clip.voice`, a website's `site.publish`) and leaves `minor` out
  otherwise. The JSON Schema does not check this, and the reader opens a file with one of these
  fields and no `minor`.
- A file of schema 6 and a higher minor opens: the reader drops the fields it does not
  know (except inside an element of an unknown type), at every level and inside `app`,
  says that the file was made by a newer GladOffice, and keeps the file read-only:
  GladOffice never saves onto it (Save asks for a new file), so the newer data in it is
  never lost. `gladoffice design check` lists the fields it
  dropped, and the command line refuses to write such a file in place.
- A later minor may add element types; a reader keeps them (Element types added later,
  above).
- In a file of minor 0 or 1, a field this version does not define on the document, a page (master
  pages included) or an element of a known type, or inside an `app` object, is refused, and
  the error names its file and path.

The one exception is `extensions` on the document, a page or an element: a JSON object
(anything else is refused) whose contents GladOffice keeps verbatim, writes back when it
saves and never reads or checks. Name the keys inside it so they will not clash with
another program's (the worked example uses `"com.example.planner"`). GladOffice's own keys there
are `"com.gladoffice.pptx"`, on a chart that came from a PowerPoint file: a save onto that file
finds the chart's workbook by it, and a reader may ignore it; `"com.gladoffice.generated"`, on an
image, which says that the user's AI provider made the picture: `{"by": "OpenAI", "model": "…"}`; and
`"com.gladoffice.library-alt"`, on an image, a copy of the `alt` that came with a library picture: while the
two are equal, another picture put in its place takes the `alt` away. Optional; leave it out of an
`alt` you write.

## Validation

- **The JSON Schema.** [gladoffice.com/schema/glad.json](https://gladoffice.com/schema/glad.json)
  is JSON Schema 2020-12, generated by `gladSchema()`
  (`packages/artboard/src/export/glad-schema.ts`) from the tables the reader checks a
  document against. Its root describes `document.json`; `#/$defs/page` describes a page
  file (validate `pages/<name>.json` against `https://gladoffice.com/schema/glad.json#/$defs/page`).
  It constrains the required fields, the fields each level may have
  (`unevaluatedProperties: false`, the `app` fields only inside `app`, `extensions` an
  object) and the types and ranges of the optional fields as the reader accepts them. The
  reader is more lenient than the schema: it opens a file with a malformed optional value
  and resets the value (the design check names it). It describes the JSON as it is in the
  package: a video, audio or 3D model `src` is a `media/<16 hex>.<ext>` path or a `data:`
  URL.
- **GladOffice itself.** Opening the file in GladOffice runs the real reader. The
  command line ([packages/cli/README.md](../../packages/cli/README.md)) reads a file with
  the same code: `gladoffice design read file.glad --json` refuses a file the app would
  refuse, with the same reason, and `gladoffice design check file.glad --json` also runs
  the design checks GladOffice's own templates are held to (an unknown field is one of its
  errors) and warns about every value the reader reset (`value_reset`; an override that
  holds nothing, such as `"responsive": {"tablet": {}}`, is dropped without one; a document
  made from a library template reads back with none: a texture's `seed` is any integer
  0–4294967295, as a fly-through's, because Shuffle draws 0–9999 but a library template's
  seed is its number: `a website template reads back with no value_reset`), every key inside a
  field the format does not define (`unknown_field`, Unknown keys inside a field), every
  entry that is not part of the package (`unknown_entry`: a file someone put in the folder,
  a media file nothing uses; a save leaves it out) and about a newer minor (`newer_minor`).
- **These examples.** The examples on this page are read by the real reader in
  `apps/web/tests/format-docs.test.ts`, packaged as described above, so they cannot drift
  from the code.
