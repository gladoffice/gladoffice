<!-- SPDX-License-Identifier: Apache-2.0 -->

# `.gladimage`: the image editor's git-friendly layered format

Decided 2026-11-24 (Beta; TODO.md, Image editor git-friendly layered folder). A layered
picture saved so git can track it: one PNG per layer and mask plus a JSON layer stack, in the
spirit of OpenRaster, under the same rules as `.gladdoc` and `.gladsheet` ([gladdoc.md](gladdoc.md)):
a ZIP or an identical folder, pretty stable JSON, media by hash. It keeps everything the
image editor's layer model has ([image-editor.md](image-editor.md), Full image editor ›
Layer model): groups, blend modes, opacity, masks, adjustment layers with their values,
text and shape sources, layer styles, locks, frame delays, the Frames group and the pixels
outside the canvas; and the picture's paper, Info and colour profile. It does not keep an opened
photo's EXIF, XMP or save options.

## Entries

| Entry                | What                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `mimetype`           | `application/vnd.gladoffice.image+zip`, first and stored in the ZIP form                                                |
| `image.json`         | the picture: format version, size and the layer stack                                                                   |
| `media/<sha256>.png` | one 8-bit RGBA PNG of the picture's size per layer pixels and per mask, and one of each one's pixels outside the canvas |

- **The PNGs** are written by `src/formats/layer-png.ts`: each row behind the PNG filter (none, left,
  above, Paeth) that leaves the smallest bytes, where that makes the file smaller, as it does for a
  photo, and without filters otherwise, as for flat colours. A layer of up to 16 MB of pixels is made
  both ways and the smaller kept; a larger one is tried on eight bands of its rows. The same pixels
  always give the same bytes. A file saved before 2027-01-02 has unfiltered PNGs, so its first save
  after that gives its layers new names.
- **`image.json`**: `{ "format": "gladimage", "schema": 1, "info", "width", "height", "color",
"paper", "layers" }`, the envelope of the other formats (docs/format/README.md, Versions and
  extensions; `minor` only when above 0); `info` (document-info.md, Image) and `paper` (a
  paper's id) only when set.
  `color` says what the samples of every layer mean, and is always written: `"srgb"`, or the
  media path of an ICC profile (`media/<sha256-16>.icc`) when the opened file's samples are in
  its RGB profile unconverted (image-editor.md, What a file holds beside the picture › Colour
  profile). The next saves keep it, and a PNG, JPEG, WebP, TIFF or PSD made from the picture
  takes it (`src/formats/carry.ts`). A file without the field is read as sRGB.
  `layers` is the stack **top first** (as the Layers panel shows it); a group holds its
  layers in its own `layers`, so no ids are needed for nesting. Each layer has `id`, `name`,
  `visible`, `opacity` (0–1) and, when it has pixels, `pixels` (the media path); then, only
  when set: `outside` (`{ "x", "y", "pixels" }`: the box holding its pixels past the canvas,
  from the canvas's top left; image-editor.md, Pixels outside the canvas), `mask`
  (`{ "pixels", "outside", "visible" }`), `kind` (`group` or `adjustment`), `blend`,
  `adjustment` (`{ "id", "values" }`), `text`, `shape`, `style`, `locked`, `folded`,
  `delay`, `anim`, `active`. Keys are written in that order, two-space indent, one array
  element per line (`stableJson`, `@gladoffice/gladformat`).
- **Layer ids:** six characters of `.gladsheet`'s id alphabet (`freshId`,
  `@gladoffice/gladformat/ids`). A layer keeps its id from open to save (`Layer.key`; the
  editor puts the ids on the document when it writes a `.gladimage`, `src/layer-keys.ts`),
  so a git diff names the same layer the same way. A layer without one, and a copy whose
  source below it holds the same id (Duplicate), gets a new id derived from its place and
  name, so a picture saved twice for the first time gets the same ids both times. An undo
  of a layer change may take an id off a layer; the next save derives it again.
- **Media by hash:** a PNG's name is the first 16 hex digits of the SHA-256 of its bytes
  (`media/<sha256-16>.png`, the `.glad` rule), so an unchanged layer keeps
  its file and two identical layers share one. The reader never compares a name with its
  bytes. A name of the pixels alone would outlive a change of our PNG encoder, but a folder save
  takes the same name and size for the same bytes (`writePackage`, the `.glad` rule), so the
  name stays the bytes' own; a changed encoder rewrites each layer file once. A group and an adjustment layer have no
  pixels entry. The PNGs are written by our own encoder (deterministic); a PNG saved by
  another program is read when it is 8-bit RGB or RGBA, not interlaced, of the picture's
  size.
- **Folder form:** the same entries as files in a folder named `Name.gladimage/` (its
  `mimetype` file says what it is, as for `.gladdoc`). The CLI reads both forms; it writes
  the folder form with `--folder`, when the output path ends in a separator or already is a
  folder (so `image apply` on a folder edits it in place), else the ZIP form. A folder is
  written as the editor's folder save writes it (`writePackage` with
  `gladimageFolderFormat`): only changed entries, a layer file no longer named removed,
  anything else in the folder left alone.

## Reading

`readGladImage` refuses, with a sentence naming the entry: a missing or wrong `mimetype`, a
missing or unparsable `image.json`, another `format`, a size outside 1–8192 px a side or
50 megapixels (the largest picture any engine edits; one larger than this device's limit opens
scaled down, as a PSD does), a layer whose media entry is missing or is not
`media/<16 hex>.png`, a field that holds the wrong kind of value, or a PNG it cannot read or of another size. A PNG is unpacked to at
most the bytes its size needs, and all layers together to 4 GiB; a picture past that is not
written either, with the same sentence. Pixels outside the canvas
follow the editor's own rule for how far a layer reaches (image-editor.md, Pixels outside the
canvas › Limit), so a file the editor wrote opens with all of them. A text layer's box takes its CSS from our own code, never from
the file.

**Unknown fields** are ignored, never an error, and a save keeps them: those of the picture,
of its `info` and of each layer still there (by its `id`), as they were, with the media files
they name (`withKept`, by `src/formats/carry.ts` from the opened file). One inside another field
(a mask, an outside) is ignored only; an author of the Info keeps its own by name and role, `author` being the same as no role (`an
author listed twice, once as author in words, keeps the unknown field of each`), and an Info
whose known fields an op removes keeps the unknown ones (`an Info op keeps what a .gladimage says
beside the known Info fields`, `packages/cli/tests/gladimage.test.ts`). This differs from the other formats, which refuse an
unknown field and keep `extensions` (docs/format/README.md, Versions and extensions).

**Versions.** A minor version adds fields only: it never drops one, and a layer of a new kind
still gives `pixels` for a reader that does not know the kind. A newer major version is refused as every format's is ("made with a newer version
of GladOffice"; the CLI's `newer_format`). A newer minor version opens without the fields this
version does not know: the first Save asks where to save, `image apply` needs `--out`, and
nothing writes over or removes the entries of a folder a newer version made, nor of one whose
`image.json` cannot be read.

## Where it is used

- **Core:** `packages/image-editor/src/formats/gladimage.ts`
  (`@gladoffice/image-editor/formats/gladimage`): `gladImageEntries(picture)`,
  `packGladImage(entries)`, `unpackGladImage(zip)`, `readGladImage(entries)`, over the layer
  model's `LayerData` (`src/codec.ts`); plain JavaScript, so the CLI uses it in Node.
- **CLI and MCP:** `gladoffice convert in.psd out.gladimage` (and every picture the CLI
  reads), `gladoffice image read|apply` on a `.gladimage` (ZIP or folder), and back to any
  picture format; MCP's `convert` and `image_*` tools take the same paths.
- **In the editor:** the Image kind opens `.gladimage` (a file, or its folder, which the shell
  reads as the package's ZIP: `FOLDER_PACKAGES` in `@gladoffice/platform`), by its stored
  `mimetype`, whatever its name; the file pickers offer it. Save As lists "GladOffice Layered
  Image (.gladimage)" and, where the platform writes folders, "GladOffice Layered Image
  Folder (.gladimage)" (`saveFormat_gladimage`, `saveFormat_gladimage_folder`). Both are
  read and written in the formats worker (`decode-gladimage`, `encode-gladimage`), like PSD.
  The folder save asks `gladimageFolderFormat` (the shell's `PACKAGE_FORMATS`): the picture
  owns `mimetype`, `image.json` and the media files image.json names, so a save removes a
  layer file no longer named and leaves anything else in the folder alone; a stack whose
  named layer file is missing is refused. A layered picture saved in it says nothing about
  flattening (it keeps its layers, as PSD).
- **Recovery:** a `.gladimage`'s recovery copy is a `.gladimage`. A layered picture of another
  type is restored from a PSD under its own name (image-editor.md, Recovery copies).
- **Left (Beta):** E2E of the editor's open, Save As (file and folder) and restore; on the
  desktop, opening a `.gladimage` or its folder with a double click and the git folder's
  `.gitattributes` lines ([git-folder.md](git-folder.md)); a page and schema in `docs/format/`.

## Acceptance

`a layered picture survives a .gladimage round trip`, `identical layers share one media
file and the bytes are the same on every save`, `image.json is stable pretty JSON, top
first, groups nested`, `a .gladimage with a missing layer file is refused with its entry`,
`a layer PNG saved by another program is read`, `a layer keeps its id across saves; a
duplicate and a new layer get their own`, `pixels outside the canvas survive the round trip, a
layer’s and a mask’s, cut to what a layer keeps`, `a picture whose layers a reader would refuse as too large together is not written`, `the
paper and the Info survive the round trip`, `a newer
major version is refused as every format’s, a newer minor opens and is named`, `an unknown field is ignored, and a save keeps it on the picture, its
Info and its layer`, `a folder of a
newer version owns nothing, so no save writes over or removes its files`, `a file with a wrong
size, value or layer file is refused before its pixels are read`, `a text box takes its CSS from
us, never from the file` (`packages/image-editor/tests/gladimage.test.ts`);
`convert writes and reads a .gladimage, ZIP and folder`, `the CLI writes a .gladimage
folder: convert --folder, and apply in place`, `a .gladimage folder of a newer version is never
written over`, `the Info and pixels outside the canvas go into a .gladimage and come back`
and `a colour profile goes from a PNG into a .gladimage, through an edit of its folder, and out
again` (`packages/cli/tests/gladimage.test.ts`); `a .gladimage states sRGB, or holds the
profile and gives it back` (`packages/image-editor/tests/carry.test.ts`); `a .gladimage opens with its layers`, `Save As .gladimage keeps every layer and the active
one`, `Save As offers .gladimage as a file and as a folder`, `a .gladimage's recovery copy is a .gladimage`, `a recovery copy keeps the pixels outside the
canvas`, `a folder save owns the layer
files image.json names and refuses a missing one`
(`packages/image-editor/tests/gladimage-editor.test.ts`).
