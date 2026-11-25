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
3. `document.json`: the document, one JSON object (below).
4. `media/…` (optional): pictures, audio and video the document uses, named
   `media/<16 hex digits>.<ext>` (`webp`, `jpg`, `png`, `gif`, `svg`, `mp3`, `m4a`, `ogg`,
   `wav`, `mp4`, `webm`, …). A string in `document.json` that is exactly such a path
   stands for that file. A `data:` URL inline in `document.json` works too.

A folder that holds these same entries as files (`mimetype`, `kind`, `document.json`,
`media/…`) is a `.glad` too: GladOffice opens and saves it as a folder, the form to keep
in git (https://gladoffice.com/formats/glad).

The exact rules GladOffice applies to `document.json` are published as a JSON Schema
(2020-12), generated from the app's own file reader:
https://gladoffice.com/schema/glad.json (this version, pinned:
https://gladoffice.com/schema/glad-5.json). A document the schema rejects does not open,
and a newer `schema` than the app reads is refused with "made with a newer GladOffice".

## The document

`document.json` is one JSON object:

| Field | Required | Meaning |
| --- | --- | --- |
| `schema` | yes | always `4` |
| `name` | yes | the document's name (a string) |
| `width`, `height` | yes | the page size in px, both greater than 0 |
| `pages` | yes | at least one page |
| `kind` | no | `"design"` (the default), `"deck"` (a presentation), `"site"` (a website), `"app"` (mobile app screens) or `"video"` (a video, scenes on a timeline) |
| `id` | write it | a string that names this document |
| `createdAt`, `updatedAt` | no | milliseconds since 1970; the time of opening when absent |

The `kind` decides the editor: `"deck"` opens in Slides, `"video"` in Video, every other
kind in Design (`"site"` and `"app"` as Website & App). Write the same word in the
package's `kind` entry.
Common sizes: a deck 1920 × 1080, a website 1440 wide (each page sets its own `height`
when it scrolls), an app screen 390 × 844, a square post 1080 × 1080.

### Pages

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | yes | a string, unique in the document; links point at it |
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
| `type` | yes | `text`, `shape`, `image`, `line`, `group`, `table`, `chart`, `media`, `embed`, `form`, `model3d` or `lightfield` |
| `x`, `y`, `width`, `height` | yes | its box in px from the page's top left (numbers) |
| `id` | write it | a string, unique in the document |
| `rotation` | no | degrees clockwise, default 0 |
| `opacity` | no | 0 to 1, default 1 |
| `name` | no | a label in the Layers panel |
| `link` | no | `{ "page": "<page id>" }` or `{ "url": "https://…" }` (also `mailto:` and `tel:`) |
| `animation` | no | an effect (below) |
| `role` | no | what it is for, such as `title`, `subtitle`, `body`, `cta`, `picture`, `logo`; GladOffice uses it to keep content when the user applies a template |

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

**Media** (`"type": "media"`): `kind` (`video` or `audio`), `src` (the file's `media/…`
path in the package, or a base64 data URL), `mimeType` (`"video/mp4"`).

**Embed** (`"type": "embed"`): content from another site. `kind` (`iframe` or `snippet`)
and `code`, the embed code the site gives under Share › Embed: an `<iframe>` with an
https `src`, or a `<script>` snippet. GladOffice keeps only the checked parts and fills
the other fields from the code; a page address is not an embed code. The editor shows a
placeholder until the user presses Preview; an exported site loads it.

**Form, 3D model and light field** (`form`, `model3d`, `lightfield`): a website's form
control (`control`: `text`, `email`, `checkbox`… and a `label`), a 3D model (`src`: a GLB
as a `media/…` path or data URL, and an orbit `camera`) and a video's light field
(`field`). Make these in the editor; the JSON Schema lists what decides whether they open.

### Animations

`animation` is `{ "effect": "fade", "duration": 600, "delay": 0, "trigger": "click", "order": 0 }`.
`duration` and `delay` are milliseconds; `order` counts from 0 on each page.
`trigger` is `click` (a slide's next click) or `auto` (as the page opens). Entrance
effects: `fade`, `fly-up`, `fly-down`, `fly-left`, `fly-right`,
`zoom`, `wipe`, `typewriter` (text). An effect GladOffice does not know is dropped, and
the element stays.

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

Each example is a complete file. Save it with the `.glad` extension.

A design (a square post):

```json
{
  "schema": 4,
  "name": "Summer reading",
  "kind": "design",
  "width": 1080,
  "height": 1080,
  "pages": [
    {
      "id": "post",
      "background": "#f7f3ea",
      "elements": [
        { "id": "band", "type": "shape", "shapeId": "rect", "x": 0, "y": 760, "width": 1080, "height": 320, "rotation": 0, "opacity": 1, "fill": "#1f4e5f", "strokeWidth": 0 },
        { "id": "photo", "type": "image", "role": "picture", "x": 540, "y": 120, "width": 420, "height": 560, "rotation": 0, "opacity": 1, "src": "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%20420%20560'%3E%3Crect%20width%3D'420'%20height%3D'560'%20fill%3D'%23e9dfc9'%2F%3E%3Ccircle%20cx%3D'300'%20cy%3D'130'%20r%3D'64'%20fill%3D'%23e8a33d'%2F%3E%3Cg%20stroke%3D'%231f4e5f'%20stroke-width%3D'6'%20stroke-linejoin%3D'round'%3E%3Crect%20x%3D'70'%20y%3D'420'%20width%3D'280'%20height%3D'60'%20fill%3D'%231f4e5f'%2F%3E%3Crect%20x%3D'90'%20y%3D'360'%20width%3D'250'%20height%3D'60'%20fill%3D'%23c8553d'%2F%3E%3Crect%20x%3D'60'%20y%3D'300'%20width%3D'260'%20height%3D'60'%20fill%3D'%23f7f3ea'%2F%3E%3Cpath%20d%3D'M110%20300%20L140%20230%20L330%20230%20L300%20300'%20fill%3D'%23f7f3ea'%2F%3E%3Cpath%20d%3D'M220%20230%20L205%20300'%20fill%3D'none'%2F%3E%3C%2Fg%3E%3Cg%20stroke%3D'%231f4e5f'%20stroke-width%3D'4'%3E%3Cpath%20d%3D'M90%20330%20H290%20M120%20390%20H310'%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E", "cropX": 0.5, "cropY": 0.5, "cropScale": 1, "radius": 24, "flipH": false, "flipV": false, "filters": { "brightness": 100, "contrast": 100, "saturate": 100, "blur": 0, "grayscale": 0, "sepia": 0, "hueRotate": 0 } },
        { "id": "title", "type": "text", "role": "title", "x": 96, "y": 160, "width": 400, "height": 260, "rotation": 0, "opacity": 1, "text": "Summer\nreading", "fontFamily": "Playfair Display", "fontSize": 96, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.05, "letterSpacing": 0, "color": "#1f4e5f" },
        { "id": "date", "type": "text", "role": "date", "x": 96, "y": 860, "width": 888, "height": 60, "rotation": 0, "opacity": 1, "text": "Every Saturday in July · City Library", "fontFamily": "Inter", "fontSize": 40, "fontWeight": 500, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.25, "letterSpacing": 0, "color": "#ffffff" }
      ]
    }
  ]
}
```

A presentation (opens in Slides):

```json
{
  "schema": 4,
  "name": "Quarterly review",
  "kind": "deck",
  "width": 1920,
  "height": 1080,
  "pages": [
    {
      "id": "s1",
      "background": { "type": "linear", "angle": 135, "stops": [{ "color": "#0f2a44", "offset": 0 }, { "color": "#1f6f8b", "offset": 1 }] },
      "notes": "Welcome everyone.",
      "elements": [
        { "id": "s1-title", "type": "text", "role": "title", "x": 160, "y": 380, "width": 1600, "height": 160, "rotation": 0, "opacity": 1, "text": "Quarterly review", "fontFamily": "Inter", "fontSize": 120, "fontWeight": 800, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.1, "letterSpacing": 0, "color": "#ffffff" },
        { "id": "s1-sub", "type": "text", "role": "subtitle", "x": 160, "y": 580, "width": 1600, "height": 70, "rotation": 0, "opacity": 1, "text": "Third quarter, 2026", "fontFamily": "Inter", "fontSize": 48, "fontWeight": 400, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.25, "letterSpacing": 0, "color": "#cfe3ee" }
      ]
    },
    {
      "id": "s2",
      "background": "#ffffff",
      "transition": { "effect": "fade", "duration": 500 },
      "elements": [
        { "id": "s2-title", "type": "text", "role": "title", "x": 160, "y": 120, "width": 1600, "height": 110, "rotation": 0, "opacity": 1, "text": "Highlights", "fontFamily": "Inter", "fontSize": 80, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.1, "letterSpacing": 0, "color": "#0f2a44" },
        { "id": "s2-body", "type": "text", "role": "list", "x": 160, "y": 300, "width": 1600, "height": 400, "rotation": 0, "opacity": 1, "text": "Revenue up 18 %\nTwo new markets\nSupport replies within a day", "paragraphs": [{ "runs": [{ "text": "Revenue up " }, { "text": "18 %", "fontWeight": 700, "color": "#1f6f8b" }] }, { "runs": [{ "text": "Two new markets" }] }, { "runs": [{ "text": "Support replies within a day" }] }], "fontFamily": "Inter", "fontSize": 48, "fontWeight": 400, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.5, "letterSpacing": 0, "color": "#1d2733", "animation": { "effect": "fly-up", "duration": 600, "delay": 0, "trigger": "click", "order": 0 } }
      ]
    }
  ]
}
```

A website (two pages, linked):

```json
{
  "schema": 4,
  "name": "Harbour Bakery",
  "kind": "site",
  "width": 1440,
  "height": 1024,
  "pages": [
    {
      "id": "home",
      "name": "Home",
      "height": 1600,
      "background": "#fffaf3",
      "elements": [
        { "id": "brand", "type": "text", "role": "brand", "x": 80, "y": 40, "width": 400, "height": 48, "rotation": 0, "opacity": 1, "text": "Harbour Bakery", "fontFamily": "Fraunces", "fontSize": 32, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.25, "letterSpacing": 0, "color": "#3b2a1a" },
        { "id": "nav-about", "type": "text", "role": "nav", "x": 1160, "y": 48, "width": 200, "height": 32, "rotation": 0, "opacity": 1, "text": "About us", "fontFamily": "Inter", "fontSize": 20, "fontWeight": 500, "italic": false, "underline": false, "strike": false, "align": "right", "lineHeight": 1.25, "letterSpacing": 0, "color": "#3b2a1a", "link": { "page": "about" } },
        { "id": "hero", "type": "text", "role": "title", "x": 80, "y": 280, "width": 800, "height": 220, "rotation": 0, "opacity": 1, "text": "Bread from the harbour, every morning", "fontFamily": "Fraunces", "fontSize": 80, "fontWeight": 600, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.1, "letterSpacing": 0, "color": "#3b2a1a", "animation": { "effect": "fade", "duration": 800, "delay": 0, "trigger": "auto", "order": 0 } },
        { "id": "hero-photo", "type": "image", "role": "picture", "x": 920, "y": 200, "width": 440, "height": 560, "rotation": 0, "opacity": 1, "src": "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%20440%20560'%3E%3Crect%20width%3D'440'%20height%3D'560'%20fill%3D'%23f1e3cf'%2F%3E%3Cg%20stroke%3D'%233b2a1a'%20stroke-width%3D'6'%20stroke-linecap%3D'round'%20stroke-linejoin%3D'round'%3E%3Cpath%20d%3D'M60%20360%20C60%20250%20150%20200%20220%20200%20C290%20200%20380%20250%20380%20360%20Z'%20fill%3D'%23d9a066'%2F%3E%3Cpath%20d%3D'M40%20360%20H400'%20fill%3D'none'%2F%3E%3Cpath%20d%3D'M140%20260%20L170%20300%20M200%20240%20L230%20285%20M260%20245%20L290%20290'%20fill%3D'none'%2F%3E%3C%2Fg%3E%3Cg%20stroke%3D'%23c8553d'%20stroke-width%3D'5'%20stroke-linecap%3D'round'%20fill%3D'none'%3E%3Cpath%20d%3D'M320%20140%20V40%20M320%20120%20L300%20100%20M320%20120%20L340%20100%20M320%2090%20L302%2070%20M320%2090%20L338%2070%20M320%2060%20L306%2044%20M320%2060%20L334%2044'%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E", "cropX": 0.5, "cropY": 0.5, "cropScale": 1, "radius": 16, "flipH": false, "flipV": false, "filters": { "brightness": 100, "contrast": 100, "saturate": 100, "blur": 0, "grayscale": 0, "sepia": 0, "hueRotate": 0 } },
        { "id": "order", "type": "group", "role": "cta", "x": 80, "y": 560, "width": 260, "height": 64, "rotation": 0, "opacity": 1, "link": { "url": "mailto:hello@example.com" }, "children": [
          { "id": "order-bg", "type": "shape", "shapeId": "pill", "x": 0, "y": 0, "width": 260, "height": 64, "rotation": 0, "opacity": 1, "fill": "#c8553d", "strokeWidth": 0 },
          { "id": "order-label", "type": "text", "x": 0, "y": 16, "width": 260, "height": 32, "rotation": 0, "opacity": 1, "text": "Order for pickup", "fontFamily": "Inter", "fontSize": 22, "fontWeight": 600, "italic": false, "underline": false, "strike": false, "align": "center", "lineHeight": 1.25, "letterSpacing": 0, "color": "#ffffff" }
        ] }
      ]
    },
    {
      "id": "about",
      "name": "About",
      "background": "#fffaf3",
      "elements": [
        { "id": "back", "type": "text", "role": "nav", "x": 80, "y": 48, "width": 200, "height": 32, "rotation": 0, "opacity": 1, "text": "Home", "fontFamily": "Inter", "fontSize": 20, "fontWeight": 500, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.25, "letterSpacing": 0, "color": "#3b2a1a", "link": { "page": "home" } },
        { "id": "about-title", "type": "text", "role": "title", "x": 80, "y": 200, "width": 1280, "height": 100, "rotation": 0, "opacity": 1, "text": "Since 1987", "fontFamily": "Fraunces", "fontSize": 72, "fontWeight": 600, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.1, "letterSpacing": 0, "color": "#3b2a1a" }
      ]
    }
  ]
}
```

An app (two screens; the button opens the second):

```json
{
  "schema": 4,
  "name": "Plant care",
  "kind": "app",
  "width": 390,
  "height": 844,
  "pages": [
    {
      "id": "welcome",
      "name": "Welcome",
      "background": "#eef5ee",
      "elements": [
        { "id": "w-title", "type": "text", "role": "title", "x": 32, "y": 420, "width": 326, "height": 96, "rotation": 0, "opacity": 1, "text": "Your plants, happy", "fontFamily": "DM Sans", "fontSize": 36, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.2, "letterSpacing": 0, "color": "#1d3b2a" },
        { "id": "start", "type": "group", "role": "cta", "x": 32, "y": 720, "width": 326, "height": 56, "rotation": 0, "opacity": 1, "link": { "page": "today" }, "children": [
          { "id": "start-bg", "type": "shape", "shapeId": "rounded-rect", "x": 0, "y": 0, "width": 326, "height": 56, "rotation": 0, "opacity": 1, "fill": "#2f6b45", "strokeWidth": 0 },
          { "id": "start-label", "type": "text", "x": 0, "y": 15, "width": 326, "height": 26, "rotation": 0, "opacity": 1, "text": "Get started", "fontFamily": "DM Sans", "fontSize": 18, "fontWeight": 600, "italic": false, "underline": false, "strike": false, "align": "center", "lineHeight": 1.25, "letterSpacing": 0, "color": "#ffffff" }
        ] }
      ]
    },
    {
      "id": "today",
      "name": "Today",
      "background": "#ffffff",
      "elements": [
        { "id": "t-title", "type": "text", "role": "title", "x": 24, "y": 72, "width": 342, "height": 44, "rotation": 0, "opacity": 1, "text": "Today", "fontFamily": "DM Sans", "fontSize": 32, "fontWeight": 700, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.2, "letterSpacing": 0, "color": "#1d3b2a" },
        { "id": "t-rule", "type": "line", "x": 24, "y": 132, "width": 342, "height": 4, "rotation": 0, "opacity": 1, "stroke": "#d5e3d8", "strokeWidth": 2, "strokeStyle": "solid", "startCap": "none", "endCap": "none" },
        { "id": "t-item", "type": "text", "role": "body", "x": 24, "y": 156, "width": 342, "height": 30, "rotation": 0, "opacity": 1, "text": "Water the fern", "fontFamily": "DM Sans", "fontSize": 20, "fontWeight": 400, "italic": false, "underline": false, "strike": false, "align": "left", "lineHeight": 1.4, "letterSpacing": 0, "color": "#1d3b2a" }
      ]
    }
  ]
}
```

### The shortest file that opens

GladOffice fills the defaults in the tables above when it opens a file, so this
`document.json` opens too. Write the full form when you can: it says what you mean.

```json
{
  "schema": 4,
  "name": "Hello",
  "id": "hello",
  "width": 1080,
  "height": 1080,
  "pages": [
    {
      "id": "p1",
      "background": "#ffffff",
      "elements": [
        { "id": "hello", "type": "text", "x": 140, "y": 480, "width": 800, "height": 120, "text": "Hello", "fontSize": 96, "align": "center" }
      ]
    }
  ]
}
```

## Checking a file

- Validate `document.json` against https://gladoffice.com/schema/glad.json. The schema checks what
  decides whether the file opens; GladOffice resets a malformed optional value (an
  unknown colour, font or effect) to its default or drops it, without an error.
- Write only the fields this guide and the schema name. The document, every page and every
  element refuse any other field (the error names its path); put data of your own in an
  `extensions` object on the document, a page or an element, which GladOffice keeps as it
  is and writes back on save.
- Keep every id unique, every `link.page` an existing page id, every colour `#rgb` or
  `#rrggbb`, every box's `width` and `height` above 0, and text inside its box.
- The `gladoffice` command line (coming to npm) will check a file with
  `gladoffice design check file.glad` (a `.glad` folder works too).

## Opening the file

The user opens GladOffice at https://gladoffice.com and drops the `.glad` file on the
window, or chooses Open (Ctrl+O, ⌘O on a Mac). Once GladOffice is installed from Chrome or
Edge, `.glad` files also open from the computer's file manager. Nothing is
uploaded: the file is read in the browser, and the user saves it back to their device.
