<!-- SPDX-License-Identifier: Apache-2.0; Modified by GladOffice. -->

<!-- cli -->

# Deck spec for `gladoffice create --type pptx --spec`

<!-- /cli -->
<!-- mcp -->

# Deck spec for `create_pptx {"spec":{"pages":[…]},"out":"deck.pptx"}`

<!-- /mcp -->

The designed-deck path (`gladoffice guide slides design`) keeps one page per file:

```
deck/pages/01.json   { "title": "The 40% squeeze", "type": "cover", "layout": "cover_typography_hero", "background": "#0E1A2B", "elements": [ ... ] }
deck/pages/02.json   { "title": "Where the margin went", "type": "content", "layout": "three_column_cards", "background": "#FFFFFF", "elements": [ ... ] }
```

Optional page field `notes` holds the slide's speaker notes as a string.

`title`, `type` and `layout` echo the page's outline entry; the checks compare them. The text element that says `title` becomes the slide's title placeholder, which screen readers, the outline view and slide links use. `gladoffice slides check deck/pages/01.json --fail-on error` builds and audits one file, then checks it against `outline.json` and `style.md` (looked up beside the file and one folder up, or `--outline <file>`): file `NN.json` is outline entry `pages[N-1]`; an echoed field that disagrees or placeholder copy makes the command exit 5, a missing title or a planned photo without an image is a warning, and colors the style sheet does not name are listed in `detail.style.offPalette`. `gladoffice create --type pptx --spec deck/pages [--outline deck/outline.json] --out deck.pptx` takes every `*.json` in the folder in name order (`01`, `02`, … `10`), one slide each, runs the same checks on every file and refuses to build when the page count differs from the outline or a page disagrees with its entry. `gladoffice slides replace deck.pptx --slide n --spec deck/pages/NN.json` rebuilds slide n from its file after checking it against entry n.

<!-- cli -->`--spec` also accepts one file holding the whole deck, `{ "pages": [ {...}, {...} ] }`, a bare array of pages, or a single page object.<!-- /cli --><!-- mcp -->MCP `spec` is an object containing `pages`. To read ordered page files from a directory, use `spec_dir`. Examples: `create_pptx {"spec":{"pages":[…]},"out":"deck.pptx"}` and `create_pptx {"spec_dir":"deck/pages","out":"deck.pptx"}`.<!-- /mcp -->

Up to 60 pages. Every page becomes one 16:9 slide; the canvas is **1280 × 720 px**, origin top-left, all `x` `y` `w` `h` integers in px (1 px = 9525 EMU in the built deck, the unit `slides read` and `slides apply` use; `"80px"` strings work there too). Elements paint in array order (first = bottom). Colors are `#RRGGBB` or `#RRGGBBAA` (`AA` alpha, `00` transparent).

## Outline

`deck/outline.json` is the plan the pages are written from; `gladoffice slides check` validates it:

```json
{
  "topic": "Regional logistics review 2024",
  "core_hook": "Margins fell 40% while volume grew",
  "pages": [
    {
      "title": "The 40% squeeze",
      "type": "cover",
      "layout": "cover_typography_hero",
      "brief": "Main title, subtitle with the period, presenter line; dark background from the style sheet.",
      "image_queries": []
    },
    {
      "title": "Where the margin went",
      "type": "content",
      "layout": "three_column_cards",
      "brief": "Three cards: fuel +31%, wages +18%, spot rates -22% (2024 vs 2022), one source line each.",
      "image_queries": ["container port cranes at dawn"]
    }
  ]
}
```

`type` is `cover`, `content`, `data` or `closing`; `layout` is one of that type's variants from the design guide's layout library. `image_queries` holds an English scene query per photo slot or a ready `http(s)` URL; `[]` for a page without photos. Errors from the check: unknown type or layout, missing title, brief, core hook or image_queries entries, placeholder copy (`XX%`, `lorem`, `TBD`), a content or data layout repeated on consecutive pages. Warnings: a thin brief, a non-English query, fewer than three layout variants across the body pages, a first page that is not a cover, a last page that is not a closing page.

## Element types

Every element also takes `name`, its name in PowerPoint's Selection Pane, which `slides read` lists: with one, an op after the build is easy to aim.

**Shape**

```json
{
  "type": "shape",
  "shape": "roundRect",
  "x": 80,
  "y": 120,
  "w": 360,
  "h": 200,
  "fill": "#1F3A5F",
  "stroke": { "color": "#FFFFFF", "widthPt": 1 },
  "valign": "middle",
  "paragraphs": [
    { "align": "center", "runs": [{ "text": "Label", "sizePt": 14, "color": "#FFFFFF" }] }
  ]
}
```

`shape` is one of `rect`, `roundRect`, `ellipse`, `triangle`, `rightArrow`, `leftArrow`, `upArrow`, `downArrow`, `chevron`, `diamond`, `parallelogram`, `trapezoid`, `hexagon`, `pentagon`, `pie`, `donut`, `star5`, `heart`, `cloud`, `line`, `lineArrow`. `line` and `lineArrow` draw the diagonal of their box from top-left to bottom-right and need a `stroke`; add `"flipV": true` to draw it from bottom-left to top-right instead, or `"flipH": true` to mirror it horizontally; a horizontal rule is a box with `h: 1`. The two flags mirror any shape — a `rightArrow` with `"flipH": true` points left. A shape needs a `fill` or a `stroke` (or both). `paragraphs` is optional label text, vertically centered unless `valign` says otherwise.

**Text**

```json
{
  "type": "text",
  "x": 80,
  "y": 60,
  "w": 800,
  "h": 90,
  "valign": "top",
  "paragraphs": [
    {
      "align": "left",
      "lineSpacingPct": 110,
      "spaceAfterPt": 6,
      "bullet": false,
      "runs": [
        {
          "text": "Headline",
          "sizePt": 36,
          "bold": true,
          "color": "#0E1A2B",
          "font": "Helvetica Neue"
        }
      ]
    }
  ]
}
```

Run fields: `text` (required), `sizePt` (6 to 160), `bold`, `italic`, `color`, `font`. Paragraph fields: `runs` (required), `align` (`left` `center` `right` `justify`), `lineSpacingPct` (60 to 300), `spaceBeforePt` and `spaceAfterPt` (0 to 96), `bullet` (true = a • bullet with a hanging indent). A paragraph may mix runs of different size, weight and color (a big number run beside a small unit run). Text boxes have zero inner padding and wrap at their width; the builder measures every plain text box and grows it downwards when the content is taller (it never shrinks a box).

**Image**

```json
{ "type": "image", "url": "./assets/hero.jpg", "x": 660, "y": 80, "w": 540, "h": 560 }
```

`url` is a local file path (absolute, or relative to the current directory and then to the spec file's folder), a `data:` URL, or an `http(s)` URL that gladoffice downloads. The image is center-cropped to fill its box (object-fit: cover), so give the box roughly the picture's aspect ratio: a box that keeps less than half of the picture (a portrait product shot in a flat strip) lands but is reported as a warning. Up to 8 images per page. An image that cannot be read is dropped and listed in `detail.imageFailures`.

**Chart**

```json
{
  "type": "chart",
  "kind": "bar",
  "x": 80,
  "y": 160,
  "w": 720,
  "h": 460,
  "title": "Installs per quarter",
  "categories": ["Q1", "Q2", "Q3", "Q4"],
  "series": [{ "name": "Installs", "values": [40, 85, 150, 260] }],
  "dataLabels": true,
  "sizePt": 16,
  "color": "#16302B",
  "colors": ["#E07A3F"]
}
```

A native PowerPoint chart (the one the slides op `addChart` makes; `setChart` edits it after the build). `kind` is `bar` (columns), `barStacked`, `line`, `area`, `pie`, `doughnut`, `scatter`, `radar` or `comboBarLine` (the last series as a line); `"barDir": "bar"` turns columns into horizontal bars. For scatter, use numeric x coordinates (decimal point, comma for thousands, `5%` means `0.05`). `categories` holds 1 to 200 labels and `series` 1 to 24 `{name, values}` with exactly one number per category: the real figures, never rounded into a story. Optional: `title`; `legend` (`none`, `bottom`, `top`, `right`, `left`; default `none` for a single series of a non-pie chart, else `bottom`); `dataLabels` (default false); `sizePt` (the chart's text in pt, 6 to 72, default 14); `color` (the chart's text color, default the theme's; set a light one on a dark page); `font`; `colors` (series colors, cycled, or slices for a pie or doughnut; single ones by index: `{"1":"#E07A3F"}`); `dataLabelFmt` and `valAxisFmt` (number formats such as `0%`, `#,##0`, `$0.0`); `gapWidthPct` (the gap between bars in % of a bar, 0 to 500, default 150; 50 draws thick bars); `catAxisTitle`, `valAxisTitle`; `catAxisHidden`, `valAxisHidden` (true hides the axis and its labels: with `dataLabels` the value axis says nothing new); `holeSizePct` (doughnut, 10 to 90, default 50).

**Table**

```json
{
  "type": "table",
  "x": 80,
  "y": 160,
  "w": 800,
  "h": 200,
  "rows": [
    ["Plan", "Price", "Seats"],
    ["Basic", "$10", 1],
    ["Team", "$40", 10]
  ],
  "colWidths": [400, 200, 200],
  "headerFill": "#16302B",
  "headerColor": "#FFFFFF",
  "borderColor": "#D0D7DE",
  "sizePt": 16
}
```

A native PowerPoint table (the slides ops `addTable`, `setTableStyle` and `setTableCell`). `rows` is 1 to 50 rows of 1 to 20 cells (strings or numbers), every row the same length. Optional: `header` (default true: the first row is bold, in `headerColor` on `headerFill`); `colWidths` (px, one per column, scaled to fill `w`; default equal); `style` (a preset: `none`, `lightGrid` (default, grey lines), `zebraBlue`, `zebraGray`, `headerDarkBlue`, `headerOrange`, `noBorder`, `fullBorder`); `fill` (body cells); `borderColor` (1 pt lines on every cell); `color`, `font` and `sizePt` (pt, 6 to 72, default 14) for the cell text; `padding` (px between a cell's edges and its text, default PowerPoint's 10 at the sides and 5 above and below); `valign` (`top` (default), `middle`, `bottom`). Rows share `h` evenly; a row whose text needs more room grows, so leave space below a table.

## Validation

Elements missing numeric geometry or lying fully outside the canvas are dropped with a warning; boxes that stick out are clamped to the canvas, except a shape without text, which may bleed off the page. An element of an unknown `type` (there is no `connector` or `diagram` element: add those after the build with the slides ops `addConnector` and `addSmartArt`), or a chart or table that cannot be built as written (a series whose length differs from `categories`, rows of different lengths, an unknown `style`), refuses the page with the element's number and the reason, and a deck build is refused whole rather than built without the page. A field a page or element does not take is reported as a warning. Text elements without any text and shapes without fill or stroke are dropped. Two text boxes on one page with identical or near-identical text (a subtitle restating the chart caption) are kept but warned about, as is an image box that crops away more than half of its picture. A page with no surviving element fails; the deck fails only when no page survives. Everything dropped or warned about is reported in `detail.issues` per page. Up to 48 elements per page.

## After building

Elements get durable ids (`e_*`) and slides `s_<n>`; `gladoffice slides read deck.pptx --json` lists them for follow-up `gladoffice slides apply` ops. `gladoffice slides audit` reports out-of-bounds, text overflow and overlap per slide with the same ids; `gladoffice render deck.pptx --out shots` writes one PNG per slide for visual review; `gladoffice slides replace --slide n --spec <page.json>` swaps one slide for a rebuilt page (its element ids are new).
