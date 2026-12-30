<!-- SPDX-License-Identifier: Apache-2.0 -->

# 3D models in Docs

Phase 2 of the 3D editor ([scene3d.md](scene3d.md), Phase 2: 3D in the other editors,
Docs). The sibling for Slides and Design is [scene3d-embed.md](scene3d-embed.md); the
PowerPoint format is [pptx-3d.md](pptx-3d.md). Decisions made for this lane (2026-11-12),
all KISS:

- A 3D model in a Word document is **a picture whose 3D model is kept beside it** (a "3D
  picture"). Word, LibreOffice and every other program see an ordinary picture: the
  **poster**, a picture of the model from its camera. GladOffice can turn the model, change
  its view, replace it or open it in the 3D editor again.
- Nothing of three.js or the 3D core's drawing is in Docs' first open, and a document whose
  3D pictures are only shown loads none of it: the poster is the picture.

## Shared code (`@gladoffice/scene3d-core`)

The framework-free parts of the Slides element moved to core, so Docs does not import
`packages/artboard` (artboard's files re-export them, so its imports stay):

| Subpath        | Files                 | Holds                                                                                                                               | three.js |
| -------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `./embed`      | `src/embed/camera.ts` | the orbit camera (`Model3dCamera`, `orbitEye`, `orbitOf`, `clampCamera`, `fitCamera`, `MODEL3D_VIEWS`), `posterKeyOf`, `posterSize` | no       |
|                | `src/embed/glb.ts`    | `glbJson`, `glbBytes`, `glbBounds`                                                                                                  | no       |
| `./embed/draw` | `src/embed/draw.ts`   | `drawPoster` (a transparent PNG through `./render`), `threeCamera`                                                                  | yes      |
| `./embed/live` | `src/embed/live.ts`   | `liveView`: the one shared transparent live view                                                                                    | yes      |
| `./embed/file` | `src/embed/file.ts`   | `readModelFile`: a glb, gltf, obj or stl file as a GLB and its bounding sphere                                                      | yes      |
| `./am3d`       | `src/am3d/model3d.ts` | Office's `am3d:model3d` read and write (was `pptx-artboard/src/model3d.ts`)                                                         | no       |
|                | `src/am3d/camera.ts`  | the am3d camera and transform as three.js numbers, `orbitOfAm3d`, the SDK lights (was `model3d-camera.ts`)                          | no       |

`readModel3d` reads a Word graphic frame (`wp:inline` or `wp:anchor`, `wp:docPr`,
`wp:extent`) as well as PowerPoint's `p:graphicFrame`; `model3dXml` writes the
`am3d:model3d` element for both.

## The 3D picture

A 3D picture is a block picture (`docProtected`, `blockType: 'image'`) with one more
attribute, `model3d`:

```ts
interface DocModel3d {
  src: string // the GLB, `data:model/gltf-binary;base64,…`
  camera: Model3dCamera // the orbit camera of scene3d-embed.md
  bounds: { center: [number, number, number]; radius: number }
  posterOf?: string // posterKeyOf(camera, width / height) the picture was drawn for
  matrix?: number[] // the GLB's coordinates to the scene (Word's am3d:trans)
  posterPart?: string // the opened file's picture part, while the picture is that part
  posterRId?: string // that part's relationship id: save puts the model back on its drawing
  am3d?: Record<string, unknown> // the block's other am3d parts, written back as they came
}
```

- The picture's bytes (`imageDataUrl`, and `genImage` or `imageReplace` as for any
  picture) are the poster: a PNG at twice the picture's size (16 to 2048 pixels a side),
  transparent, drawn by core's `drawPoster` with the neutral rig.
- **Stale poster.** The poster is stale when `posterOf` is not
  `posterKeyOf(camera, imageWidthPx / imageHeightPx)`: after a resize to another aspect, a
  camera set by the AI or the CLI, or a replaced model. A stale poster is drawn again when
  the document is shown in the editor (`Model3dPictures` plugin, the drawing function
  given by the app), in a transaction that makes no undo step. Undo brings back the size
  or camera, and the poster is drawn again for it (a session cache by model and key makes
  that free).
- **Only block pictures.** A 3D model Word placed inside a line of text, in a table, a
  header, a footer or a text box stays what Docs makes of it today (a protected drawing,
  saved as it came). Insert makes block pictures; most Word models are alone in their
  paragraph.
- Picture commands that change the bytes (Remove Background, Crop, Edit picture, Edit
  picture in a new tab, Replace Picture) and Rotate and Flip are disabled for a 3D
  picture: the next poster would undo them. Wrap, alignment, position and size apply.

## Storage in DOCX

Word 365 stores a 3D model as PowerPoint does ([pptx-3d.md](pptx-3d.md)), in the run
that holds the picture. Docs writes this, so Word 365 shows a live 3D model and older
programs the poster:

```xml
<w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
  <mc:Choice xmlns:am3d="http://schemas.microsoft.com/office/drawing/2017/model3d" Requires="am3d">
    <w:drawing><wp:inline …>  (or wp:anchor: the same wrap and position)
      <wp:extent …/><wp:docPr id="…" name="…"/><wp:cNvGraphicFramePr/>
      <a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/drawing/2017/model3d">
        <am3d:model3d r:embed="rIdGlb">…</am3d:model3d>
      </a:graphicData></a:graphic>
    </wp:inline></w:drawing>
  </mc:Choice>
  <mc:Fallback><w:drawing>(the ordinary picture: pic:pic, the poster)</w:drawing></mc:Fallback>
</mc:AlternateContent></w:r>
```

| What                       | Value                                                                                                      | Mark                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| GLB part                   | `word/media/model3dN.glb`, related from `word/document.xml`                                                | [sdk] `MainDocumentPart.json` lists `Model3DReferenceRelationshipPart` |
| Relationship, content type | as in PowerPoint: `…/2017/06/relationships/model3d`, `Default Extension="glb"` `model/gltf-binary`         | [sdk]                                                                  |
| `am3d:model3d` content     | as in PowerPoint; written by `model3dXml`                                                                  | [doc]                                                                  |
| The Word frame             | `w:drawing` → `wp:inline`/`wp:anchor` → `a:graphic` → `a:graphicData uri=…/model3d`, as Word's charts nest | [unverified]: no file saved by Word 365 with a 3D model was at hand    |
| `am3d` declaration         | on `mc:Choice`, as the SDK's PowerPoint sample                                                             | [unverified] where Word itself declares it                             |
| Both branches              | the same `w:drawing` (frame, wrap, position, `docPr`); only the graphic differs                            | [unverified] for Word; [sdk] for PowerPoint                            |
| Viewport, lights, raster   | as Slides writes them: window viewport, the SDK's lights, `am3d:raster rName="GladOffice" rVer="1.0"`      | [unverified] (pptx-3d.md)                                              |

- **The camera** is `am3d:camera` (`threeCameraToAm3d` of the orbit; an opened model's own
  am3d camera is written back while the orbit is the one read). Nothing else is stored:
  the orbit is read back with `orbitOfAm3d`, the bounds with `glbBounds` through the
  transform's matrix.
- **Stale poster in the file.** `am3d:raster` says which renderer drew the picture for the
  camera. A 3D picture whose poster is stale (a camera set in the CLI, which draws
  nothing) is written **without** `am3d:raster`; on open a block without one has a stale
  poster and the app draws it again. A block with one opens with `posterOf` set.
- **A program that ignores the extension** (no `am3d`) reads the Fallback: an ordinary
  picture. A program that drops the `mc:AlternateContent` keeps the picture.
- Validation: `tools/ooxml-validate` with the Choice's `am3d` content taken out, as for
  PowerPoint (the validator has no `am3d` schema).
- No change to `docx-engine`. Two passes in `packages/docs-core/src/model3d/docx.ts`, both
  loaded only when a document has a 3D model:
  - **Open** (`openModel3dDocx(bytes)`): a package whose zip names a `.glb` part. Each
    body paragraph whose only content is one `am3d` `mc:AlternateContent` becomes its
    Fallback picture, the model is read (`readModel3d`), its GLB part and what only
    its `am3d` block named are taken out, and the engine parses the result. `attachModel3d(pmJson, blocks, found)`
    then puts `model3d` on the picture whose drawing names that Fallback picture. Two
    models whose Fallbacks name one relationship each get their own: the second picture is
    given a new relationship to the same part (`two models whose pictures share one
relationship each open with their own model`); so does a model whose Fallback names a
    relationship an ordinary picture of the document also names, which stays a plain picture
    (`a plain picture naming the same picture relationship as a model stays a plain
picture`). A GLB part another relationship still names is kept: every relationships part
    is read for it, with single- or double-quoted attributes and elements with or without a
    namespace prefix (`a GLB a namespace-prefixed relationship names is kept when the body
model opens`), `_rels/.rels` resolving from
    the package root (`a GLB named by a single-quoted or package-level relationship is kept
when the body model opens`), and each part, the body's included, is read once per open
    whatever the number of models (`each relationships part is read once when many body
models open`; retro-hardening review r5). The pass runs on the page before the
    engine's zip gate, so it applies the gate's limits (`DEFAULT_ZIP_LIMITS` of
    `@gladoffice/zip-gate`: parts, bytes a part, bytes in all) before it unpacks a part; a
    package over them is left to the engine, which refuses it (`a part declaring more than
the engine allows is refused before it is unpacked`). A new relationship id is one the part
    does not hold: one more than the highest number any id ends in, whatever its form or
    quoting, checked against every id (`a new relationship id never repeats one written in
single quotes or in another form`).
  - **Save** (`saveModel3dDocx(bytes, pmJson)`, after `saveDocx`, before the repair pass):
    each 3D picture's drawing gets its `am3d` Choice, its GLB part and relationship, and the
    `glb` content type. An opened picture is found by its relationship id (`posterRId`,
    while the document still names it), others by bytes (a new picture's `genImage`, a new
    poster's `imageReplace`), so the engine's own picture writing stays as it is and a plain
    copy of a poster never takes the model (`a plain copy of the poster before the model
stays a plain picture after open and save`).

## Editor

- **Insert › 3D model** (Insert tab, Illustrations, after Picture): a `.glb`, `.gltf`
  (self-contained), `.obj` or `.stl` file, read by core's `readModelFile` (a GLB as it is
  unless it names a picture outside itself, others written as GLB). The picture is 480 × 360 px (4:3) at most the content width,
  framed from `threeQuarter`, its poster drawn before it is inserted (one undo step), as
  Insert Picture places a picture. A file core cannot read shows "Could not import {name}".
- **Picture Format › 3D model group**, shown for a 3D picture: **Turn**, **View** (Reset
  view, Front, Left, Top, Three-quarter), **Replace model**, **Edit in 3D editor** (only
  when the host has linked tabs).
- **Turn** (also a double click on the 3D picture): a live view over the picture (core's
  `liveView`, one renderer for the session); drag turns the model, the wheel moves the
  camera nearer or farther. **Done** (a button on the overlay), Escape or a click outside
  ends it: the poster is drawn for the new camera, then camera and poster change in **one
  undo step** (`setModel3dCamera`). Without WebGL the turn ends and nothing changes.
- **View** and **Replace model** are one undo step each, with their poster drawn first.
  Replace model frames the new model from `threeQuarter` and drops the old transform.
- **Edit in 3D editor** calls the host's `openLinked` (the hook Edit picture in a new tab
  uses, `linkHost.openLinked`) with the GLB as `<name>.glb` (`model/gltf-binary`). A Save
  in that tab puts the new GLB back in the picture at its place now (followed through
  every change, as the picture's linked tab does), keeping the camera, with new bounds and
  a stale poster; a picture that is gone answers `gone`. Which editor opens a `.glb` in a
  linked tab is the shell's (scene3d-embed.md, the 3D model lane).
- **Copy and paste** inside Docs keep the model (`data-image-meta` carries `model3d`);
  other programs get the poster.
- **Exports:** PDF, print, HTML, Markdown and EPUB use the poster, as for any picture.

## Laziness and budgets

- Eager in Docs: the `model3d` attribute (`docs-core/src/model3d/picture.ts`: reading,
  cleaning on paste, the `Model3dPictures` plugin's cheap test whether the document holds
  a 3D picture), the op catalog's entries for the 3D ops (`ai/model3d-op-catalog.ts`:
  names, signatures, keys) and the Insert tab's 3D model button. They import nothing of
  core: the camera clamp and the GLB data URL pattern are repeated in `picture.ts` (a test
  checks they agree with core's).
- On use, docs-core's 3D code as one chunk (`docs-core/src/model3d/lazy.ts`, loaded by
  `loadModel3dCode`): the stale check and the poster drawing (`poster.ts`) and the 3D ops'
  checks and changes (`ai/model3d-ops.ts`), with core's `./embed`. It loads when a document
  holding a 3D picture is shown or `executeTool` runs an `apply_ops` call that holds a 3D op.
- On use, the DOCX passes as a chunk of their own (`docx.ts`, with core's `./embed` and
  `./am3d`, loaded by `apps/docs/src/renderer/model3d-open.ts`): when a file whose package
  names a `.glb` part opens, or a document with a 3D picture is saved (in the save Worker).
  Apart from `lazy.ts` because a Worker's kept part brings its lazy imports, and `poster.ts`'s
  `import()` of the drawing would bring three.js and its decoders (about 1.78 MB).
- Offline (shell.md, Idle preload of the main editors): Docs' `onUseAfterOpen` names
  `docx.ts` and `lazy.ts`, and its `workerPartsOnUse` the save Worker's `docx.ts`, so a
  .docx with a 3D picture opens and saves for the first time offline. Three.js stays out: a
  stale poster that cannot be drawn offline keeps the picture it has (E2E `a .docx with a 3D
picture whose poster is %s opens and saves for the first time offline`,
  `e2e/web/offline.spec.ts`). Also on use: the Picture
  tab's 3D model group (`PictureTab3d.svelte`), loaded when a 3D picture is first
  selected; core's `./embed/{draw,live,file}`, three.js,
  `apps/docs/src/web-svelte/model3d-actions.ts` (through the one loader
  `model3d-load.ts`) and `Model3dTurn.svelte`.
- `tools/check-web-build.mjs` (`model3dLazyErrors`) checks Docs' first open as well as
  Design's, Slides' and a video's, and allows no module of `scene3d-core/src/` in any of
  them (`./embed` included). A video asks whether a 3D model moves through artboard's
  at-rest copy (`packages/artboard/src/model3d/moves.ts`, checked against core's).

## AI and outside agents

The Docs op catalog (`packages/docs-core/src/ai/model3d-op-catalog.ts`, registered with the
other ops; the checks and changes in `model3d-ops.ts`):

| Op                 | Fields                                                                                                                                             | Does                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `insertModel3d`    | `afterBlockIndex`, `src` (a GLB data URL), `view?`, `widthPx?`, `heightPx?`                                                                        | a 3D picture after that block (-1: at the start), framed from `view`; its poster to draw  |
| `setModel3dCamera` | `target` (nodeType `image`), `view?` (`reset`, `front`, `left`, `top`, `threeQuarter`), `azimuth?`, `elevation?`, `distance?`, `fov?`, `target3d?` | sets the camera: a view frames the model, then the numbers change it; the poster is stale |

- No rendering in Node: an op leaves the poster stale. A new 3D picture's poster is a
  transparent 1 × 1 PNG until the app draws it. In the app the stale poster is drawn at
  once; in the CLI the file is written without `am3d:raster`, and the app draws the poster
  when it opens the file.
- `docs_read` (the CLI's document outline) shows a 3D picture as
  `3D model (GLB, … KB; camera azimuth …, elevation …, distance …, fov …)`.

## Strings

English in `packages/docs-core/src/i18n/ribbon/en.ts`; the other dictionaries fall back to
English until the translators run (as for every new key on `beta`): `ribbon3dModel`
("3D model"), `ribbon3dModelTip`, `ribbonGroup3dModel` ("3D model"), `ribbon3dTurn`
("Turn"), `ribbon3dResetView` ("Reset view"), `ribbon3dFront`
("Front"), `ribbon3dLeft` ("Left"), `ribbon3dTop` ("Top"), `ribbon3dThreeQuarter`
("Three-quarter"), `ribbon3dReplace` ("Replace model"), `ribbon3dEdit` ("Edit in 3D
editor"), `ribbon3dDone` ("Done"), `ribbon3dImportFailed` ("Could not import {name}").

## Acceptance

Unit (`packages/docs-core/tests/model3d*.test.ts`):

- `a 3D picture saves as a picture with its model and opens again with the same model and camera`
- `a 3D picture is a plain picture to a reader that ignores the extension`
- `a Word 3D model alone in its paragraph opens as a 3D picture`
- `a Word 3D model beside text is saved back as received, with its GLB part and relationship`
- `a Word-made model keeps its transform, lights and extension data through open and save`
- `a 3D picture written by Docs passes the OOXML schema without the am3d content`
- `a stale poster is written without am3d:raster and opens stale`
- `a GLB a namespace-prefixed relationship names is kept when the body model opens`
- `a new relationship id never repeats one written in single quotes or in another form`
- `a plain copy of the poster before the model stays a plain picture after open and save`
- `turning the model is one undo step and re-renders the poster`
- `a resized 3D picture has a stale poster that is drawn again without an undo step`
- `a copied 3D picture pastes with its model`
- `insertModel3d adds a 3D picture with a stale poster`
- `setModel3dCamera sets a view and numbers and marks the poster stale`
- `Docs loads no 3D code until a model is inserted or turned`
- `Docs' 3D picture at rest imports nothing of core`
- `the at-rest copies of the camera clamp and the GLB pattern agree with core`
- `an apply_ops call with a 3D op loads the 3D ops before it runs`

Core (`packages/scene3d-core/tests/embed.test.ts`, `am3d.test.ts`):

- `the embed camera frames the bounds and keys the poster by camera and aspect`
- `a Word graphic frame reads as a 3D model`

UI (`apps/docs/tests/svelte-model3d.test.ts`):

- `Insert offers 3D model and inserts a 3D picture from a file`
- `Picture Format shows the 3D model group only for a 3D picture`
- `Edit in 3D editor opens the GLB in a linked tab and its Save replaces the model`

CLI (`packages/cli/tests/docx-model3d.test.ts`):
`docs apply inserts a 3D picture and sets its camera; docs read shows the model`

Budgets (`tools/tests/check-web-build-lazy.test.mjs`):
`three.js and the 3D model element's lazy parts stay out of Design's and Slides' first open`
(now also Docs').

E2E (`e2e/web/docs-model3d.spec.ts`, `test.fixme`, run by the lead):
`a GLB inserted in a document turns, saves to docx and opens again as a 3D picture`.
