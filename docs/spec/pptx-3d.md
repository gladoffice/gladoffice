<!-- SPDX-License-Identifier: Apache-2.0 -->

# PowerPoint 3D models (`.glb` in a `.pptx`)

Phase 2 of the 3D editor ([scene3d.md](scene3d.md), Phase 2, PowerPoint 3D). This part
covers reading and writing PowerPoint 365's 3D model element in
`packages/scene3d-core/src/am3d/` (`model3d.ts`, `camera.ts`; subpath
`@gladoffice/scene3d-core/am3d`), shared with Docs ([docs-model3d.md](docs-model3d.md)).
`@gladoffice/pptx-artboard/model3d` and `/model3d-camera` re-export it for the Slides
importer and exporter. No DOM and no rendering;
the Slides element that uses it is [scene3d-embed.md](scene3d-embed.md).

The engine packages are not changed. `pptx-engine` already keeps the block (see
[Open and save](#open-and-save)), and its own `addModel3d` (`media-insert.ts`, upstream)
writes no `am3d` XML (a poster picture with a `descr` marker) and stays as it is.

## Evidence

Every fact below carries one of these marks:

- **[doc]**: Microsoft's open specification [MS-ODRAWXML] on learn.microsoft.com:
  section 2.31 (namespace `http://schemas.microsoft.com/office/drawing/2017/model3d`,
  elements 2.31.1.1 and complex types 2.31.3.1-2.31.3.16), section 2.36 and the full
  schemas in Appendix A, 5.29 (prefix `am3d`) and 5.34 (`a3danim`). Read on 2026-11-12.
- **[sdk]**: Microsoft's Open XML SDK (MIT, github.com/dotnet/Open-XML-SDK): the part
  definition `data/parts/Model3DReferenceRelationshipPart.json` and the sample
  `samples/AnimatedModel3DExample/Program.cs`, which builds a slide with a 3D model. It is
  Microsoft's code, not a file PowerPoint saved.
- **[unverified]**: inferred, or taken from a third-party tool; needs a file saved by
  PowerPoint 365 (see [Sample needed](#sample-needed)).

No local file holds a 3D model: the 277 `.pptx` files under the repository, its fixtures
and `../tmp` were searched (zip member names and slide XML for `model3d`, `am3d`, `.glb`)
and none has one. The tests therefore build their block from the SDK sample's values,
and say so.

## Structure

One 3D model is one child of the slide's `p:spTree` **[sdk]**:

```xml
<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
  <mc:Choice xmlns:am3d="http://schemas.microsoft.com/office/drawing/2017/model3d" Requires="am3d">
    <p:graphicFrame>
      <p:nvGraphicFramePr><p:cNvPr id="2" name="3D Model 1" descr="…"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
      <p:xfrm><a:off x="…" y="…"/><a:ext cx="…" cy="…"/></p:xfrm>
      <a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/drawing/2017/model3d">
        <am3d:model3d r:embed="rIdGlb">…</am3d:model3d>
      </a:graphicData></a:graphic>
    </p:graphicFrame>
  </mc:Choice>
  <mc:Fallback>
    <p:pic>
      <p:nvPicPr><p:cNvPr id="2" name="3D Model 1" descr="…"/>
        <p:cNvPicPr><a:picLocks noGrp="1" noRot="1" noChangeAspect="1" noMove="1" noResize="1"
          noEditPoints="1" noAdjustHandles="1" noChangeArrowheads="1" noChangeShapeType="1" noCrop="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="rIdPng"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
      <p:spPr><a:xfrm>(the same frame)</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
    </p:pic>
  </mc:Fallback>
</mc:AlternateContent>
```

- The `mc:Choice` with `Requires="am3d"`, the `am3d` declaration on it, the
  `p:graphicFrame` and the `graphicData` `uri` equal to the namespace: **[sdk]**.
  MS-ODRAWXML does not say where `am3d:model3d` sits.
- Both branches use the same `cNvPr` `id` and `name`; the Fallback `p:pic` locks
  everything and stretches one picture over the same frame: **[sdk]**. The SDK sample also
  writes an `a16:creationId` and a `p14:modId` in the non-visual properties **[sdk]**; we
  read past them and do not write them.
- The Fallback picture and `am3d:raster`'s `am3d:blip` use one image relationship
  **[sdk]**. A file where they differ is read (`rasterPicturePath`) and written back with
  two relationships.

### Parts, relationship and content type

| What                    | Value                                                                                     | Mark                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| GLB part                | `ppt/media/model3dN.glb` (part name `model3d`, extension `.glb`, folder `../media`)       | [sdk] part definition                                                                                                       |
| Relationship type       | `http://schemas.microsoft.com/office/2017/06/relationships/model3d`, from the slide       | [sdk] part definition                                                                                                       |
| Content type            | `model/gltf-binary` (`[Content_Types].xml` `Default Extension="glb"`)                     | [sdk] part definition; IANA's registered type. The task brief said `model/gltf.binary`, which only a third-party tool uses. |
| Fallback picture        | an ordinary image part and relationship (`.../relationships/image`), PNG in the SDK       | [sdk]                                                                                                                       |
| `Default` vs `Override` | we write a `Default` for `glb` (and `png`/`jpeg` when missing), as the SDK does for parts | [unverified] what PowerPoint itself writes                                                                                  |

MS-ODRAWXML's part list (2.1) has no entry for the 3D model part.

### `am3d:model3d` ([MS-ODRAWXML] 2.31.3.3, all [doc])

Children in this order (a sequence): `spPr` (required), `camera` (required), `trans`
(required), `attrSrcUrl?`, `raster?`, `extLst?`, one of `objViewport` / `winViewport`
(required), `ambientLight?`, then any number of `ptLight` / `spotLight` / `dirLight` /
`unkLight` in any mix. Attributes `r:embed` (the GLB) and `r:link` (`AG_Blob`).

| Element             | Content                                                                                                                                                                                                                                    | Model field                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| `am3d:spPr`         | `a:CT_ShapeProperties`. PowerPoint fills it with `a:xfrm` at 0,0 with the frame's size and `a:prstGeom prst="rect"` **[sdk]**; anything else is kept                                                                                       | `spPrExtra` (verbatim)          |
| `am3d:camera`       | `pos` (`a:CT_Point3D` x y z), `up` (`a:CT_Vector3D` dx dy dz), `lookAt` (point), then `perspective fov` (ST_FOVAngle, vertical, 0-180°) or `orthographic` with `sz` (ratio n/d, "size of one unit object relative to the viewport height") | `camera`                        |
| `am3d:trans`        | all optional, in order: `meterPerModelUnit` (n/d), `preTrans` (vector), `scale` (`sx`, `sy`, `sz`: `a:CT_Ratio` n/d), `rot` (`ax`, `ay`, `az`: ST_Angle, default 0), `postTrans` (vector), `extLst`                                        | `transform`                     |
| `am3d:attrSrcUrl`   | `a1611:CT_PictureAttributionSourceURL`, the model's source page                                                                                                                                                                            | `attrSrcUrl` (verbatim)         |
| `am3d:raster`       | `am3d:blip` (`a:CT_Blip`, the picture), required `rName`, `rVer` (the renderer that drew it; `Office3DRenderer`, `16.0.8326` in the SDK sample **[sdk]**)                                                                                  | `raster`, `fallbackPicturePath` |
| `am3d:extLst`       | extensions; PowerPoint keeps embedded animations here (below)                                                                                                                                                                              | `extLst` (verbatim)             |
| `am3d:objViewport`  | `viewportSz` (EMU): object mode, the frame fits the visible model; the default mode                                                                                                                                                        | `viewport {type:'object'}`      |
| `am3d:winViewport`  | window mode: the frame keeps its size, the camera can pan                                                                                                                                                                                  | `viewport {type:'window'}`      |
| `am3d:ambientLight` | `clr` (`a:CT_Color`), `illuminance` (n/d, lux), `enabled` (default true)                                                                                                                                                                   | `ambientLight`                  |
| `am3d:ptLight`      | `clr`, `intensity` (n/d, candela), `pos`; `rad` (EMU, required), `enabled`                                                                                                                                                                 | `lights[] {type:'point'}`       |
| `am3d:spotLight`    | `clr`, `intensity`, `pos`, `lookAt`; `rad`, `spotAng` (ST_FOVAngle), `enabled`                                                                                                                                                             | `lights[] {type:'spot'}`        |
| `am3d:dirLight`     | `clr`, `illuminance` (lux), `pos` (only drawn, no effect), `lookAt`; `angularRad` (0-90°, 0 = sharp shadows), `enabled`                                                                                                                    | `lights[] {type:'directional'}` |
| `am3d:unkLight`     | empty                                                                                                                                                                                                                                      | `lights[] {type:'unknown'}`     |

Colours: `a:scrgbClr` (r, g, b in 1000ths of a percent, as PowerPoint writes them
**[sdk]**) and `a:srgbClr` are read as values; any other colour is kept as XML.
The `extLst` of `camera`, `trans` and the lights are not kept (none is known).

### Animation ([MS-ODRAWXML] 2.36, 5.34 [doc]; placement [sdk])

The namespace `http://schemas.microsoft.com/office/drawing/2018/animation/model3d`
(`a3danim`) has `embedAnim` (`animId`, with `animPr` from
`http://schemas.microsoft.com/office/drawing/2018/animation`) and `posterFrame`
(`animId`, `frame`). The SDK sample puts them in `am3d:extLst` under the `a:ext` uris
`{9A65AA19-BECB-4387-8358-8AD5134E1D82}` (embedAnim, `animPr length="1899"
count="indefinite"`) and `{E9DE012E-A134-456F-84FE-255F9AAD75C6}` (posterFrame), and
plays the clip with an ordinary emphasis effect in `p:timing` (`presetID="100"`,
`presetClass="emph"`, `p:anim` on the attribute `embedded1` from 0 to 1). We keep
`am3d:extLst` verbatim and do not read or write the timing; there is no `p159` part in
it. PowerPoint's Morph between two 3D models and its other 3D animations (arrive, turn
table, swing, jump and turn, leave) are **[unverified]**: no sample.

## Module (`scene3d-core/src/am3d/model3d.ts`)

- `readModel3d(xml, { slidePath, relsXml }) → Model3d | null`: `xml` is the
  `mc:AlternateContent` block (or a bare `p:graphicFrame`); relationship ids resolve
  through the slide's `.rels`. Any prefix bound to the `am3d` namespace reads as `am3d`.
  `Model3d` holds `id`, `name`, `descr`, `frame` (x, y, cx, cy in EMU, `rot` in
  60,000ths of a degree), `glbPartPath`, `fallbackPicturePath`, `rasterPicturePath?`,
  `raster`, `camera`, `transform`, `viewport`, `ambientLight`, `lights` (in document
  order), `spPrExtra`, `attrSrcUrl`, `extLst`.
- `writeModel3d(model, { slidePath, relsXml?, glb?, picture? }) → { slideXmlFragment,
relationships, contentTypes, parts }`: the block above, new relationship ids above
  those in `relsXml`, targets relative to the slide, `Default` content types, and the
  parts at `glbPartPath` and `fallbackPicturePath` when their bytes are given. It writes
  the `am3d` children in the schema's order. A frame `rot` goes on both branches' frames
  **[unverified]** (whether PowerPoint turns a 3D frame in 2D).
- `addModel3dToPackage(files, slidePath, model, { glb, picture })` applies that to an
  unzipped package; `nextMediaPath(names, 'model3d', 'glb')` names a free part.
- `setModel3dFrame(xml, frame)`: a block moved, resized or turned; see below.

## Open and save

Today, with no engine change:

- **Open:** `pptx-engine` scans `mc:AlternateContent` as one element; the
  `am3d` graphic frame has no renderer, so the engine's element is the Fallback picture
  (`parse.ts`, `mc:AlternateContent`). Slides makes a **3D model element** of it
  ([scene3d-embed.md](scene3d-embed.md), Files): the GLB part, the camera mapped back, and
  the fallback picture as its poster. A block whose GLB part is missing stays a picture.
- **Save onto the original** (`savePptxOnto`): the untouched block, its relationships,
  the GLB part and the `glb` content type stay byte for byte, also when other elements
  on the slide change and the slide is written again.
- **Moved, resized or turned frame:** the engine patches only the branch it modelled
  (the Fallback), which would leave PowerPoint 365 showing the model in its old place.
  `save-elements.ts` (`moveFrame`) now writes such a block with `setModel3dFrame` instead: both
  branches' frames and `am3d:spPr`'s size, everything else as it was.
- **Deleted:** the engine's resource cleanup drops the block's relationships and the
  GLB and picture parts.
- **Other edits** (a new camera, poster or model) write the block again through the
  export's writer, with the parts Slides does not edit taken back from the element's
  `pptx` record; the model is kept.
- **Export of a new deck** (`exportPptx`) writes a 3D model element with `writeModel3d`
  ([scene3d-embed.md](scene3d-embed.md), Files).

## Camera mapping (`scene3d-core/src/am3d/camera.ts`)

Pure functions; a caller passes the numbers to three.js.

- Units: `a:CT_Point3D` and `a:CT_Vector3D` take DrawingML coordinates, EMU (ISO/IEC
  29500-1; not re-read for this spec), and 360,000 EMU = 1 cm (914,400 per inch, as
  everywhere in this repository), so **36,000,000 EMU = 1 m** (`EMU_PER_METER`). The SDK sample's
  up vector is `dy="36000000"`, a 1 m unit vector **[sdk]**. That the am3d scene is in
  metres follows from `meterPerModelUnit` and the light units (lux, candela) **[doc]**.
  three.js and glTF use metres, so the three.js world unit is 1 m.
- `am3dCameraToThree(camera, { cx, cy })`: position and target = EMU / 36,000,000; up
  normalised; `fov` = `fov / 60000` degrees, vertical, as three.js's
  `PerspectiveCamera.fov` **[doc]**; `aspect` = `cx / cy`. Orthographic: `height` =
  `d / n` metres **[unverified]** (what "one unit object" means).
- `threeCameraToAm3d(settings)`: the inverse; up written as a 36,000,000 EMU vector, as
  PowerPoint does **[sdk]**. A camera with a 1 m up vector converts there and back
  unchanged.
- `am3dModelMatrix(transform)`: the column-major matrix (`Matrix4.fromArray`) from the
  GLB's own coordinates to the scene: scale by `meterPerModelUnit`, then `preTrans`,
  `scale`, rotate, `postTrans` (this order **[doc]**: "preTrans, scale, rotate,
  postTrans"). **[unverified]**: that `meterPerModelUnit` applies first and the
  translations are in scene EMU; the rotation order (we apply `ax`, then `ay`, then `az`
  about the fixed axes, three.js Euler order `ZYX`, `ROTATION_ORDER`); the handedness
  (we take glTF's: right-handed, y up; the SDK camera at +z looking at the origin with
  +y up fits it).

## Validation

- The written deck passes `tools/ooxml-validate` (ISO schemas, with `xmllint`): the
  Fallback picture, and the Choice with the `am3d` content taken out. The validator has
  no `am3d` schema.
- The `am3d:model3d` the writer produces (a model with every optional part, a window-mode
  orthographic one, and the SDK-shaped block read and written again), and the SDK-shaped
  block itself, were validated once with `xmllint` against MS-ODRAWXML's 5.29 schema over
  the repository's DrawingML schema (2026-11-12, by hand; the Microsoft schema text is not
  in the repository). All passed; a block without a viewport failed, as it should.
- Not validated: the `a3danim` content (its schema imports the 2018 animation schema,
  which was not used) and how PowerPoint itself judges the file.

## Sample needed

A `.pptx` saved by PowerPoint 365 (Windows or Mac), made with Insert › 3D Models ›
From a file, with:

1. one model (an animated `.glb`, such as a bird, so `embedAnim` appears), turned by hand
   in the frame, and resized;
2. a second slide with the same model and Morph between the slides;
3. one of the 3D animations (Turntable);
4. one model in window mode (Pan & Zoom), and one with a lighting preset other than the
   default.

It settles every **[unverified]** above: the content type and `Default`/`Override`
entry, the part names, the rotation order and handedness, the units of `preTrans` and
`postTrans`, the orthographic size, a 2D `rot` on the frame, and the animation and Morph
XML. The tests then gain a fixture from it.

## Acceptance

In `packages/pptx-artboard/tests/model3d.test.ts`:

- `a model3d frame reads its GLB part, fallback picture, camera and transform`
- `a written model3d frame reads back the same`
- `a written deck declares the GLB content type and relationship`
- `a 3D model in a pptx survives open and save`
- `a moved 3D model moves in both PowerPoint branches`
- `the am3d camera converts to a three.js camera and back`
