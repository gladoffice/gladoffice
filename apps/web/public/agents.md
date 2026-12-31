<!-- SPDX-License-Identifier: Apache-2.0 -->

# Writing GladOffice files

This guide is for an AI that makes a file for a user to open in GladOffice
(https://gladoffice.com), a free office suite in the browser.

- **Word, Excel and PowerPoint:** write standard `.docx`, `.xlsx` or `.pptx` files with
  any library you like. GladOffice opens them as they are; nothing here applies to them.
- **Designs, presentations, websites, app mockups and videos:** write a `.glad` file,
  the project the GladOffice Design, Website & App, Slides and Video editors save. The
  rest of this guide is about it.

## The package

A `.glad` file is a ZIP archive (any zip library writes one):

1. `mimetype`, the first entry, stored without compression: the text
   `application/vnd.gladoffice.design+zip`, nothing else.
2. `kind` (optional), stored: the document's `kind` word, as in `document.json`.
3. `document.json`: the document's own fields and the order of its pages (below).
4. `pages/<name>.json`, one per page: the page, one JSON object (below). `<name>` is the
   page's `id` (letters, digits, `_` and `-`).
5. `media/…` (optional): pictures, audio and video the document uses, named
   `media/<16 hex digits>.<ext>` (`webp`, `jpg`, `png`, `gif`, `svg`, `mp3`, `m4a`, `ogg`,
   `wav`, `mp4`, `webm`, …). A string in a JSON file that is exactly such a path stands
   for that file. A `data:` URL inline works too.

A folder that holds these same entries as files (`mimetype`, `kind`, `document.json`,
`pages/…`, `media/…`) is a `.glad` too: GladOffice opens and saves it as a folder, the form
to keep in git (https://gladoffice.com/docs/file-formats/glad).

The exact rules GladOffice applies are published as a JSON Schema (2020-12), generated
from the app's own file reader: https://gladoffice.com/schema/glad.json (this version,
pinned: https://gladoffice.com/schema/glad-6.1.json). Its root checks `document.json`, and
`#/$defs/page` checks a page file. A file with a newer `schema` than the app reads is
refused with "made with a newer GladOffice".

## The document

`document.json` is one JSON object:

| Field | Required | Meaning |
| --- | --- | --- |
| `schema` | yes | always `6` |
| `name` | yes | the document's name (a string) |
| `width`, `height` | yes | the page size in px, both greater than 0 |
| `pages` | yes | the page ids in order, at least one; each is the file `pages/<id>.json` |
| `kind` | no | `"design"` (the default), `"deck"` (a presentation), `"site"` (a website), `"app"` (mobile app screens) or `"video"` (a video, scenes on a timeline) |
| `id` | write it | a string that names this document |

The `kind` decides the editor: `"deck"` opens in Slides, `"video"` in Video, every other
kind in Design (`"site"` and `"app"` as Website & App). Write the same word in the
package's `kind` entry.
Common sizes: a deck 1920 × 1080, a website 1440 wide (each page sets its own `height`
when it scrolls), an app screen 390 × 844, a square post 1080 × 1080.

### Bulk create and version history

To fill a template page, call `design_apply` with an op such as
`{"op":"bulkCreate","page":0,"rows":[{"Name":"Ada"},{"Name":"Lin"}]}`.
A text box containing `{{Name}}` becomes “Ada” on the first new page and “Lin” on the
second. The new pages replace the template. Use the returned `ids` for later edits.
Send `bulkCreate` alone with up to 100 rows. The copied template data and filled text
share a 16 MiB budget. In a video, the visible scenes must fit within 30 minutes.

Call `document_version_history` (MCP `live_document_version_history`) to list an open
document's saved versions. To restore one, call it again with its `versionId` and the
same tab. Restore reopens the document as unsaved and keeps a background tab in the
background. Restoring the conversation's own tab ends the conversation.

### Pages

Each page is its own file, `pages/<id>.json`, and `document.json`'s `pages` lists the ids
in page order. Give pages short ids made of letters, digits, `_` and `-` (such as `s1`,
`home`, `about`), different even ignoring case.

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | yes | the page's id, the same as its file's name; links point at it |
| `background` | no | a colour (`"#f7f3ea"`) or a gradient (below); white when left out |
| `elements` | yes | the page's elements, back to front (may be empty) |
| `name` | no | a website page's or app screen's name (navigation, export file names) |
| `height` | no | this page's height when it differs from the document's (50 to 50000), for long web pages |
| `notes` | no | a slide's speaker notes (plain text) |
| `transition` | no | a slide's transition: `{ "effect": "fade", "duration": 500 }` (also `push`, `wipe`, `zoom`, `cover`, `uncover`, `dissolve`, `split`, `circle`) |

A gradient: `{ "type": "linear", "angle": 135, "stops": [{ "color": "#0f2a44", "offset": 0 }, { "color": "#1f6f8b", "offset": 1 }] }`
(`type` may be `"radial"`; offsets run from 0 to 1, at least two stops).

### Elements

Every element has:

| Field | Required | Meaning |
| --- | --- | --- |
| `type` | yes | `text`, `shape`, `image`, `line`, `group`, `table`, `chart`, `media`, `embed`, `form`, `model3d`, `lightfield` or `code` |
| `x`, `y`, `width`, `height` | yes | its box in px from the page's top left (numbers) |
| `id` | write it | a string, unique in the document |
| `rotation` | no | degrees clockwise, default 0 |
| `opacity` | no | 0 to 1, default 1 |
| `name` | no | a label in the Layers panel |
| `link` | no | `{ "page": "<page id>" }` or `{ "url": "https://…" }` (also `mailto:` and `tel:`) |
| `animation` | no | an effect (below) |
| `app` | no | GladOffice's own fields: `{ "role": "title" }` says what the element is for (`title`, `subtitle`, `body`, `cta`, `picture`, `logo`, …); GladOffice uses it to keep content when the user applies a template |

**Text** (`"type": "text"`):

| Field | Default when absent | Meaning |
| --- | --- | --- |
| `text` | (write it) | the plain text; `\n` separates paragraphs |
| `fontFamily` | `"Inter"` | a GladOffice font (below) |
| `fontSize` | 24 | px |
| `fontWeight` | 400 | 100 to 900 (an integer) |
| `color` | `"#000000"` | a colour |
| `align` | `"left"` | `left`, `center`, `right` or `justify` |
| `lineHeight` | 1.25 | a multiple of the font size |
| `letterSpacing` | 0 | in em (0.05 is 5 %) |
| `italic`, `underline`, `strike` | false | booleans |
| `verticalAlign` | `"top"` | `top`, `middle` or `bottom`, with `"autoHeight": false` |
| `autoHeight` | true | the box grows with its text; `false` keeps `height` |
| `paragraphs` | none | rich text, below |

Rich text: `paragraphs` is a list of `{ "runs": [{ "text": "…", …overrides }], "align"?: … }`.
A run may override `fontFamily`, `fontSize`, `fontWeight`, `italic`, `underline`,
`strike`, `color`, `letterSpacing`, `highlight` and `href` (a link: `"page:<page id>"`
or a web address). The runs' text, paragraphs joined with `\n`, must equal `text`
exactly, or GladOffice keeps the plain `text` and drops the runs.

**Shape** (`"type": "shape"`): `shapeId` (`rect`, `rounded-rect`, `pill`, `circle`,
`triangle`, `diamond`, `hexagon`, `star-5`, `arrow-right`, `speech-bubble` and more of
the editor's shape library), `fill` (a colour, `"transparent"` or a gradient; default
transparent), `stroke` (a colour), `strokeWidth` (default 0).

**Line** (`"type": "line"`): a horizontal line through the middle of its box, `width`
long (turn it with `rotation`; give the box a small `height`, such as the stroke width
plus 2). `stroke` (default `"#1f232d"`), `strokeWidth` (default 3), `strokeStyle` (`solid`,
`dashed`, `dotted`, `dash-dot`), `startCap` and `endCap` (`none`, `arrow`, `triangle`,
`circle`, `square`, `bar`).

**Image** (`"type": "image"`): `src` is a data URL (`data:image/png;base64,…`,
`data:image/svg+xml;base64,…`, `data:image/svg+xml;charset=utf-8,…`, JPEG, WebP or GIF).
`""` opens as an empty frame drawn as a checkerboard, so a finished file never has one
(see Pictures). The user swaps a picture with Replace picture (it offers pictures from
GladOffice's image library). A web address does not load: GladOffice never fetches pictures from other sites, and
drops the address. `cropX`, `cropY` (0 to 1, default 0.5: the part of the picture the
frame shows when the aspect ratios differ), `cropScale` (default 1), `radius` (px, or
`"circle"`), `flipH`, `flipV`, `filters`.

**Group** (`"type": "group"`): `children`, a list of elements whose `x` and `y` are
relative to the group: (0, 0) is the group's top-left corner, and the box should enclose
them. Use it for a button (a shape and its label) or a card.

**Table** (`"type": "table"`): `columns` (widths in px, each above 0), `rows`
(`[{ "height": 48, "cells": [{ "text": "…" }, …] }]`, one cell per column), `fontFamily`,
`fontSize`, `color`, `padding`, `borderColor`, `borderWidth`. A cell may have `fill`.

**Chart** (`"type": "chart"`): `chart` is `{ "type": "column", "categories": ["Q1", "Q2"],
"series": [{ "name": "Sales", "values": [12, 18] }], "legend": "bottom" }`. Types:
`column`, `bar`, `line`, `pie`, `doughnut`, `area`, `scatter` and others of the editor;
`legend` is `none`, `bottom`, `top`, `right` or `left`.

**Diagrams** have no element of their own: draw them from shapes, lines and text, and pick
the form from the content. A hierarchy of levels is a pyramid (stacked bands narrowing
upwards); filtering or conversion is a funnel (bands narrowing downwards, or a bar chart
sorted from the largest stage down); a trade-off is a balance or two columns with the same
rows; an anatomy is the object in the centre with a line from each label to its part; a
journey or steps is a path of numbered nodes; events in time are a timeline with the gaps in
proportion. Numbers and formulas go inside the diagram, not in a separate list, and an
explanatory diagram has no decorative mascots or clip art.

**Media** (`"type": "media"`): `kind` (`video` or `audio`), `src` (the file's `media/…`
path in the package, or a base64 data URL), `mimeType` (`"video/mp4"`).

**Embed** (`"type": "embed"`): content from another site. `kind` (`iframe` or `snippet`)
and `code`, the embed code the site gives under Share › Embed: an `<iframe>` with an
https `src`, or a `<script>` snippet. GladOffice keeps only the checked parts and fills
the other fields from the code; a page address is not an embed code. The editor shows a
placeholder until the user presses Preview; an exported site loads it.

**Form, 3D model, light field and code** (`form`, `model3d`, `lightfield`, `code`): a
website's form control (`control`: `text`, `email`, `checkbox`… and a `label`), a 3D model (`src`: a GLB
as a `media/…` path or data URL, and an orbit `camera`), a video's light field
(`field`) and a drawing made by a script (`src`: a `media/….js` file). Make these in the
editor; the JSON Schema lists what decides whether they open.

### Animations

`animation` is `{ "effect": "fade", "duration": 600, "delay": 0, "trigger": "click", "order": 0 }`.
`duration` and `delay` are milliseconds; `order` counts from 0 on each page.
`trigger` is `click` (a slide's next click) or `auto` (as the page opens). Entrance
effects: `fade`, `fly-up`, `fly-down`, `fly-left`, `fly-right`,
`zoom`, `wipe`, `typewriter` (text). An effect GladOffice does not know is kept in
the file, and the element shows without motion.

## Fonts

Use GladOffice's own fonts: they are served by GladOffice and look the same on every
device. The family names are the keys of `families` in
https://font0.gladoffice.com/manifest.json (about 400 families, with the scripts each
covers in `subsets`). Safe choices: `Inter`, `Roboto`, `Open Sans`, `Montserrat`,
`Poppins`, `DM Sans`, `Space Grotesk`, `Lora`, `Playfair Display`, `Fraunces`,
`Noto Sans`, and `Noto Sans SC` for Chinese. A family that is not a GladOffice font
falls back to the device's fonts.

## Pictures

GladOffice opens no remote pictures. Embed the picture as a data URL in `src`; simple
artwork, such as a line drawing of the subject, can be an SVG data URL (the examples
below draw one). Never leave an empty picture frame (`"src": ""`): it reads as
unfinished. Without a picture, carry the page with large type, colour fields or a
shape instead, and tell the user what picture they could add; they replace a drawing
with their own picture or one from GladOffice's image library.

## Examples

Each example is a complete file: zip the `mimetype` entry first (stored), the `kind`
entry (stored), then `document.json` and every page file, and save it with the `.glad`
extension.

### A design (a square post)

`document.json`:

```json
{
  "schema": 6,
  "name": "Summer reading",
  "kind": "design",
  "width": 1080,
  "height": 1080,
  "pages": ["post"]
}
```

`pages/post.json`:

```json
{
  "id": "post",
  "background": "#f7f3ea",
  "elements": [
    { "id": "band", "type": "shape", "shapeId": "rect", "x": 0, "y": 760, "width": 1080, "height": 320, "rotation": 0, "opacity": 1, "fill": "#1f4e5f", "strokeWidth": 0 },
    { "id": "photo", "type": "image", "x": 540, "y": 120, "width": 420, "height": 560, "rotation": 0, "opacity": 1, "src": "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%20420%20560'%3E%3Crect%20width%3D'420'%20height%3D'560'%20fill%3D'%23e9dfc9'%2F%3E%3Ccircle%20cx%3D'300'%20cy%3D'130'%20r%3D'64'%20fill%3D'%23e8a33d'%2F%3E%3Cg%20stroke%3D'%231f4e5f'%20stroke-width%3D'6'%20stroke-linejoin%3D'round'%3E%3Crect%20x%3D'70'%20y%3D'420'%20width%3D'280'%20height%3D'60'%20fill%3D'%231f4e5f'%2F%3E%3Crect%20x%3D'90'%20y%3D'360'%20width%3D'250'%20height%3D'60'%20fill%3D'%23c8553d'%2F%3E%3Crect%20x%3D'60'%20y%3D'300'%20width%3D'260'%20height%3D'60'%20fill%3D'%23f7f3ea'%2F%3E%3Cpath%20d%3D'M110%20300%20L140%20230%20L330%20230%20L300%20300'%20fill%3D'%23f7f3ea'%2F%3E%3Cpath%20d%3D'M220%20230%20L205%20300'%20fill%3D'none'%2F%3E%3C%2Fg%3E%3Cg%20stroke%3D'%231f4e5f'%20stroke-width%3D'4'%3E%3Cpath%20d%3D'M90%20330%20H290%20M120%20390%20H310'%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E", "cropX": 0.5, "cropY": 0.5, "cropScale": 1, "radius": 24, "flipH": false, "flipV": false, "filters": {"brightness": 100, "contrast": 100, "saturate": 100, "blur": 0, "grayscale": 0, "sepia": 0, "hueRotate": 0}, "app": {"role": "picture"} },
    { "id": "title", "type": "text", "x": 96, "y": 160, "width": 400, "height": 260, "rotation": 0, "opacity": 1, "text": "Summer\nreading", "fontFamily": "Playfair Display", "fontSize": 96, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.05, "letterSpacing": 0, "color": "#1f4e5f", "app": {"role": "title"} },
    { "id": "date", "type": "text", "x": 96, "y": 860, "width": 888, "height": 60, "rotation": 0, "opacity": 1, "text": "Every Saturday in July · City Library", "fontFamily": "Inter", "fontSize": 40, "fontWeight": 500, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.25, "letterSpacing": 0, "color": "#ffffff", "app": {"role": "date"} }
  ]
}
```

### A presentation (opens in Slides)

`document.json`:

```json
{
  "schema": 6,
  "name": "Quarterly review",
  "kind": "deck",
  "width": 1920,
  "height": 1080,
  "pages": ["s1", "s2"]
}
```

`pages/s1.json`:

```json
{
  "id": "s1",
  "background": { "type": "linear", "angle": 135, "stops": [{"color": "#0f2a44", "offset": 0}, {"color": "#1f6f8b", "offset": 1}] },
  "notes": "Welcome everyone.",
  "elements": [
    { "id": "s1-title", "type": "text", "x": 160, "y": 380, "width": 1600, "height": 160, "rotation": 0, "opacity": 1, "text": "Quarterly review", "fontFamily": "Inter", "fontSize": 120, "fontWeight": 800, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.1, "letterSpacing": 0, "color": "#ffffff", "app": {"role": "title"} },
    { "id": "s1-sub", "type": "text", "x": 160, "y": 580, "width": 1600, "height": 70, "rotation": 0, "opacity": 1, "text": "Third quarter, 2026", "fontFamily": "Inter", "fontSize": 48, "fontWeight": 400, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.25, "letterSpacing": 0, "color": "#cfe3ee", "app": {"role": "subtitle"} }
  ]
}
```

`pages/s2.json`:

```json
{
  "id": "s2",
  "background": "#ffffff",
  "transition": { "effect": "fade", "duration": 500 },
  "elements": [
    { "id": "s2-title", "type": "text", "x": 160, "y": 120, "width": 1600, "height": 110, "rotation": 0, "opacity": 1, "text": "Highlights", "fontFamily": "Inter", "fontSize": 80, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.1, "letterSpacing": 0, "color": "#0f2a44", "app": {"role": "title"} },
    { "id": "s2-body", "type": "text", "x": 160, "y": 300, "width": 1600, "height": 400, "rotation": 0, "opacity": 1, "text": "Revenue up 18 %\nTwo new markets\nSupport replies within a day", "paragraphs": [{"runs": [{"text": "Revenue up "}, {"text": "18 %", "fontWeight": 700, "color": "#1f6f8b"}]}, {"runs": [{"text": "Two new markets"}]}, {"runs": [{"text": "Support replies within a day"}]}], "fontFamily": "Inter", "fontSize": 48, "fontWeight": 400, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.5, "letterSpacing": 0, "color": "#1d2733", "animation": {"effect": "fly-up", "duration": 600, "delay": 0, "trigger": "click", "order": 0}, "app": {"role": "list"} }
  ]
}
```

Leave the slide master and layouts out of the file: GladOffice makes them from the slides
when the deck first needs them. To change them afterwards (a logo on every slide, the
default title font, a layout's boxes, a new layout), use the command line:
`gladoffice design read deck.glad --masters` lists the master and its layouts, and
`gladoffice design apply` with the `masters` ops (`editMasters`, `addLayout`,
`renameLayout`, `removeLayout`; `gladoffice guide design masters`) edits them, and the
slides follow.

### A website (two pages, linked)

`document.json`:

```json
{
  "schema": 6,
  "name": "Harbour Bakery",
  "kind": "site",
  "width": 1440,
  "height": 1024,
  "pages": ["home", "about"]
}
```

`pages/home.json`:

```json
{
  "id": "home",
  "name": "Home",
  "height": 1600,
  "background": "#fffaf3",
  "elements": [
    { "id": "brand", "type": "text", "x": 80, "y": 40, "width": 400, "height": 48, "rotation": 0, "opacity": 1, "text": "Harbour Bakery", "fontFamily": "Fraunces", "fontSize": 32, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.25, "letterSpacing": 0, "color": "#3b2a1a", "app": {"role": "brand"} },
    { "id": "nav-about", "type": "text", "x": 1160, "y": 48, "width": 200, "height": 32, "rotation": 0, "opacity": 1, "text": "About us", "fontFamily": "Inter", "fontSize": 20, "fontWeight": 500, "italic": false, "underline": false, "strike": false, "align": "right", "lineHeight": 1.25, "letterSpacing": 0, "color": "#3b2a1a", "link": {"page": "about"}, "app": {"role": "nav"} },
    { "id": "hero", "type": "text", "x": 80, "y": 280, "width": 800, "height": 220, "rotation": 0, "opacity": 1, "text": "Bread from the harbour, every morning", "fontFamily": "Fraunces", "fontSize": 80, "fontWeight": 600, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.1, "letterSpacing": 0, "color": "#3b2a1a", "animation": {"effect": "fade", "duration": 800, "delay": 0, "trigger": "auto", "order": 0}, "app": {"role": "title"} },
    { "id": "hero-photo", "type": "image", "x": 920, "y": 200, "width": 440, "height": 560, "rotation": 0, "opacity": 1, "src": "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%20440%20560'%3E%3Crect%20width%3D'440'%20height%3D'560'%20fill%3D'%23f1e3cf'%2F%3E%3Cg%20stroke%3D'%233b2a1a'%20stroke-width%3D'6'%20stroke-linecap%3D'round'%20stroke-linejoin%3D'round'%3E%3Cpath%20d%3D'M60%20360%20C60%20250%20150%20200%20220%20200%20C290%20200%20380%20250%20380%20360%20Z'%20fill%3D'%23d9a066'%2F%3E%3Cpath%20d%3D'M40%20360%20H400'%20fill%3D'none'%2F%3E%3Cpath%20d%3D'M140%20260%20L170%20300%20M200%20240%20L230%20285%20M260%20245%20L290%20290'%20fill%3D'none'%2F%3E%3C%2Fg%3E%3Cg%20stroke%3D'%23c8553d'%20stroke-width%3D'5'%20stroke-linecap%3D'round'%20fill%3D'none'%3E%3Cpath%20d%3D'M320%20140%20V40%20M320%20120%20L300%20100%20M320%20120%20L340%20100%20M320%2090%20L302%2070%20M320%2090%20L338%2070%20M320%2060%20L306%2044%20M320%2060%20L334%2044'%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E", "cropX": 0.5, "cropY": 0.5, "cropScale": 1, "radius": 16, "flipH": false, "flipV": false, "filters": {"brightness": 100, "contrast": 100, "saturate": 100, "blur": 0, "grayscale": 0, "sepia": 0, "hueRotate": 0}, "app": {"role": "picture"} },
    { "id": "order", "type": "group", "x": 80, "y": 560, "width": 260, "height": 64, "rotation": 0, "opacity": 1, "link": {"url": "mailto:hello@example.com"}, "app": {"role": "cta"}, "children": [
      { "id": "order-bg", "type": "shape", "shapeId": "pill", "x": 0, "y": 0, "width": 260, "height": 64, "rotation": 0, "opacity": 1, "fill": "#c8553d", "strokeWidth": 0 },
      { "id": "order-label", "type": "text", "x": 0, "y": 16, "width": 260, "height": 32, "rotation": 0, "opacity": 1, "text": "Order for pickup", "fontFamily": "Inter", "fontSize": 22, "fontWeight": 600, "italic": false, "underline": false, "strike": false, "align": "center", "lineHeight": 1.25, "letterSpacing": 0, "color": "#ffffff" }
    ] }
  ]
}
```

`pages/about.json`:

```json
{
  "id": "about",
  "name": "About",
  "background": "#fffaf3",
  "elements": [
    { "id": "back", "type": "text", "x": 80, "y": 48, "width": 200, "height": 32, "rotation": 0, "opacity": 1, "text": "Home", "fontFamily": "Inter", "fontSize": 20, "fontWeight": 500, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.25, "letterSpacing": 0, "color": "#3b2a1a", "link": {"page": "home"}, "app": {"role": "nav"} },
    { "id": "about-title", "type": "text", "x": 80, "y": 200, "width": 1280, "height": 100, "rotation": 0, "opacity": 1, "text": "Since 1987", "fontFamily": "Fraunces", "fontSize": 72, "fontWeight": 600, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.1, "letterSpacing": 0, "color": "#3b2a1a", "app": {"role": "title"} }
  ]
}
```

### An app (two screens; the button opens the second)

`document.json`:

```json
{
  "schema": 6,
  "name": "Plant care",
  "kind": "app",
  "width": 390,
  "height": 844,
  "pages": ["welcome", "today"]
}
```

`pages/welcome.json`:

```json
{
  "id": "welcome",
  "name": "Welcome",
  "background": "#eef5ee",
  "elements": [
    { "id": "w-title", "type": "text", "x": 32, "y": 420, "width": 326, "height": 96, "rotation": 0, "opacity": 1, "text": "Your plants, happy", "fontFamily": "DM Sans", "fontSize": 36, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.2, "letterSpacing": 0, "color": "#1d3b2a", "app": {"role": "title"} },
    { "id": "start", "type": "group", "x": 32, "y": 720, "width": 326, "height": 56, "rotation": 0, "opacity": 1, "link": {"page": "today"}, "app": {"role": "cta"}, "children": [
      { "id": "start-bg", "type": "shape", "shapeId": "rounded-rect", "x": 0, "y": 0, "width": 326, "height": 56, "rotation": 0, "opacity": 1, "fill": "#2f6b45", "strokeWidth": 0 },
      { "id": "start-label", "type": "text", "x": 0, "y": 15, "width": 326, "height": 26, "rotation": 0, "opacity": 1, "text": "Get started", "fontFamily": "DM Sans", "fontSize": 18, "fontWeight": 600, "italic": false, "underline": false, "strike": false, "align": "center", "lineHeight": 1.25, "letterSpacing": 0, "color": "#ffffff" }
    ] }
  ]
}
```

`pages/today.json`:

```json
{
  "id": "today",
  "name": "Today",
  "background": "#ffffff",
  "elements": [
    { "id": "t-title", "type": "text", "x": 24, "y": 72, "width": 342, "height": 44, "rotation": 0, "opacity": 1, "text": "Today", "fontFamily": "DM Sans", "fontSize": 32, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.2, "letterSpacing": 0, "color": "#1d3b2a", "app": {"role": "title"} },
    { "id": "t-rule", "type": "line", "x": 24, "y": 132, "width": 342, "height": 4, "rotation": 0, "opacity": 1, "stroke": "#d5e3d8", "strokeWidth": 2, "strokeStyle": "solid", "startCap": "none", "endCap": "none" },
    { "id": "t-item", "type": "text", "x": 24, "y": 156, "width": 342, "height": 30, "rotation": 0, "opacity": 1, "text": "Water the fern", "fontFamily": "DM Sans", "fontSize": 20, "fontWeight": 400, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.4, "letterSpacing": 0, "color": "#1d3b2a", "app": {"role": "body"} }
  ]
}
```

### The shortest file that opens

GladOffice fills the defaults in the tables above when it opens a file, so these two files
open too. Write the full form when you can: it says what you mean.

`document.json`:

```json
{
  "schema": 6,
  "name": "Hello",
  "id": "hello",
  "width": 1080,
  "height": 1080,
  "pages": ["p1"]
}
```

`pages/p1.json`:

```json
{
  "id": "p1",
  "background": "#ffffff",
  "elements": [
    { "id": "hello", "type": "text", "x": 140, "y": 480, "width": 800, "height": 120, "text": "Hello", "fontSize": 96, "align": "center" }
  ]
}
```

## Checking a file

- Validate `document.json` against https://gladoffice.com/schema/glad.json and each page
  file against https://gladoffice.com/schema/glad.json#/$defs/page. The schema checks the
  fields and their values; GladOffice itself is more lenient and resets a malformed
  optional value (such as a colour that is none) to its default or drops it, and
  `gladoffice design check` names each value it reset.
- Write only the fields this guide and the schema name. The document, every page and every
  element refuse any other field (the error names its file and path); put data of your
  own in an `extensions` object on the document, a page or an element, which GladOffice
  keeps as it is and writes back on save.
- List every page file in `document.json`'s `pages`, and no other: a page file the list
  does not name is refused, so a page is never lost.
- Keep every id unique, every `link.page` an existing page id, every colour `#rgb` or
  `#rrggbb`, every box's `width` and `height` above 0, and text inside its box.
- Check a file with the command line: `npx -y gladoffice design check file.glad` (Node 22.12
  or newer; a `.glad` folder works too).

## Opening the file

The user opens GladOffice at https://gladoffice.com and drops the `.glad` file on the
window, or chooses Open (Ctrl+O, ⌘O on a Mac). Once GladOffice is installed from Chrome or
Edge, `.glad` files also open from the computer's file manager. Nothing is
uploaded: the file is read in the browser, and the user saves it back to their device.
