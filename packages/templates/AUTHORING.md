# Template Authoring Guide

Authoritative reference for writing design templates. Every rule here is enforced by
`scripts/validate.mjs` (run `node scripts/validate.mjs <slug> [<slug>…]` from `packages/templates/`
to validate just your files) or by the design-quality bar. A template ships only when the
validator prints `✓ … templates valid` for it.

A website or mobile-app template also stores both colour schemes (`colorScheme`, the last
key; ../../docs/spec/template-semantics.md, Light and dark): once its colours, roles and
decoration are final, run `bun tools/store-schemes.ts <slug> [<slug>…]` (and again after any
later change to them). Never write or edit `colorScheme.map` by hand.

## File & identity

- One JSON file per template: `templates/<slug>.json`. `"id"` MUST equal the filename slug.
- Slug: lowercase `a-z0-9-`, starts with its category prefix (`poster-`, `flyer-`, `calendar-`,
  `story-` for social-story, `youtube-` for youtube-thumbnail, otherwise the category id).
- The size is one the category allows: Presentation is 1920×1080, 1600×900 or 1280×720, or
  1080×1920 for a deck read on a phone; Video 1920×1080; Mobile Video, Story and Vertical Post
  1080×1920; YouTube Thumbnail 1280×720; Mobile App 390×844; Website 1440×900. A 1:1 or 4:5 design is never a Presentation
  (the validator refuses it; docs/spec/template-semantics.md, Sizes by category). Other
  categories come in many sizes and have none checked.
- Never run `scripts/build-index.mjs` and never edit `src/index.json` — the orchestrator does that once at the end.
- Set `"created"` right after `"id"`: the moment the file was first written, ISO 8601 UTC to the
  second (`"2026-10-29T14:03:22Z"`; template-semantics.md, Creation time). It never changes
  afterwards: a rewrite, a fix, a relayout or a rebuild keeps it. The Template library lists
  templates by importance and coming occasions, newest first between equals; it is never
  shown to anyone. A file written without it gets one from
  `bun run --filter @gladoffice/templates created` (the first commit that added the file, or
  the current time if it is not committed yet).
- Set `"author"` to the model authoring the file and its reasoning effort, placed right after
  `"category"`. Every template ships with an author string; the validator and catalog tests
  require it, and the gallery's model filter groups the strings by model (docs/spec/author-names.md), so keep one format:
  - `<model> <effort>`, single spaces, no commas, semicolons, brackets or hyphens:
    `GPT 6 Astra xhigh`, `GPT 6.1 Sol max`, `Claude Opus 5.5 xhigh`, `Claude Fable 5.2 medium`,
    `Kimi K3 max`.
  - A Claude model is named in full: `Claude <Family> <version> <effort>`, the effort it
    actually ran at (docs/spec/author-names.md). `Opus 5.5 xhigh` or `Claude Fable 5.2` alone
    is refused.
  - GPT models are `GPT <version> <Name>` (not `gpt-6-astra` or `GPT-6 Astra`).
  - The effort is required: `minimal`, `low`, `medium`, `high`, `xhigh` or `max`. If it cannot be
    found while authoring, write `unknown` (the validator warns) and fill it in later; a Claude
    model takes no `unknown`, its effort is always known from the session.
  - Only the authoring model: no notes such as "copy reviewed by …" or "(configured)".
  - Templates from the video production line name their authoring model like any other
    template (owner decision, 2026-11-18).
  - The video templates of the owner-approved Fable video run (2026-11-19) carry the author
    `Claude Fable 5.2 medium` (owner decision, 2026-11-30: the session records show medium).
  - No author carries the old mark ` O` (once: templates made before 2026-10-08, without the
    design rules of TASTE.md). The old templates were polished or kept and lost the mark
    (owner decision, 2026-11-25: `Opus 4.8 max O` became `Opus 4.8 max`); the validator
    rejects it like any other word after the effort. Acceptance (`src/author-format.test.ts`):
    `rejects the old mark " O"`, `names a Claude model in full, with its effort`.

## Top-level schema

```jsonc
{
  "id": "poster-example-slug",          // = filename
  "created": "2026-10-29T14:03:22Z",     // first written, UTC to the second; never changed
  "importance": 50,                      // optional, 0-100, evergreen; set by the scoring import, never by hand
  "name": "Premium English Name",        // >= 3 chars, distinctive, title-case
  "category": "poster",                  // one of the canonical ids in src/categories.ts
  "tags": ["poster", "…7-10 english tags…"],   // >= 3 required; include style, colors, mood, use
  "width": 1296, "height": 1728,         // page px, >= 50
  "palette": ["#0f172a", "#f43f5e", "#fff7ed"],  // hex only: the colours of every fill, stroke and text (Restylable templates)
  "description": "One vivid sentence selling the design.",
  "styles": ["naive-doodle"],            // 1-3 picker styles from styles/styles.json (see Styles and looks)
  "looks": ["shaped-pictures"],          // 0-2 looks from looks/looks.json (see Styles and looks)
  "motions": ["line-draw"],              // video categories only: 0-2 kinds from motions/motions.json (see Motions)
  "occasions": ["christmas"],            // 0-5 days from occasions/occasions.json (see Occasions)
  "uses": ["holiday-party"],             // REQUIRED: 0-3 use cases from uses/uses.json, [] if none (see Uses)
  "i18n": {
    "zh": { "name": "<Chinese name>", "tags": ["<≥3 Chinese tags>"], "description": "<one Chinese sentence>" },
    "fr": { "name": "Nom français", "tags": ["≥3 tags français"], "description": "Une phrase française." }
  },
  "pages": [ { "id": "p1", "background": <Fill>, "elements": [ …>=2 elements… ] } ]
}
```

`i18n.zh` and `i18n.fr` are REQUIRED (name ≥2 chars, tags ≥3). Write natural, idiomatic
translations — not transliterations. Descriptions in all three languages should read like a
premium gallery caption.
A template committed before its translation carries the English strings prefixed `EN: ` and
is listed with `node scripts/pending-meta.mjs add <id>`; the validator rejects an unlisted
placeholder (template-semantics.md, Translations, Pending catalogue metadata).

Every template is shown translated, so tags and descriptions never say which language the
copy is written in: no "French" tag (in any language), no "French-language", "in Japanese" or
"Traditional Chinese" (template-semantics.md, Metadata languages). A template about a
language (a lesson, a calligraphy class) may say so. `node tools/lang-mentions.mjs` reports
what is left. Chinese copy and `i18n.zh` are always Simplified Chinese, in families with
Simplified glyphs; Traditional Chinese is generated (`node tools/zh-simplify.mjs <slug>`
converts a template written in Traditional Chinese). A Chinese name uses Chinese for a
Chinese brand, never its pinyin (the barber card is named with the Chinese characters on its canvas, not "Jingdian").

### Styles and looks

Two lists say what the final pixels look like (decided 2026-10-20; template-semantics.md,
Styles and looks):

- `styles`: 1-3 ids of the **style picker's** styles, [`styles/styles.json`](styles/styles.json)
  (stylepick's catalogue): the medium, technique, genre or movement of the artwork
  (`naive-doodle`, `crayon-book`, `marker-sketch`, `woodcut`, `ink-wash`, `photo-editorial`,
  `kawaii`, `memphis`, `swiss`, `folk-art`, `hand-lettering`…). Name the style you actually
  drew: if an image was generated from a style's prompt, that style's id goes in `styles`.
- `looks`: 0-2 ids of GladOffice's own **looks**, [`looks/looks.json`](looks/looks.json): the
  layout, composition and visual traits, at most one of group `layout` (`full-bleed`,
  `editorial-layout`, `shaped-pictures`, `split-layout`, `oversized-type`, `typographic`,
  `dark-ground`…) and one of group `visual` (`still-life`, `geometric`, `abstract`,
  `illustration`…). A look is not a style: the picker never offers it.

Put `looks` right after `styles`. The validator rejects other words, names the right id for
an old spelling (`styles/aliases.json`, and stylepick's map: `linocut` and `relief-print` are
`woodcut`, `screen-print` is `risograph`, `torn-paper` is `collage`, `sticker-collage` is
`sticker-bomb`, `storybook` is `storybook-classic`…) and says when an id is in the wrong list.
`gig-poster` may be used in any category where its screen-printed gig-poster look fits (owner
decision, 2026-10-28; it was for posters only before); other screen-printed designs take
`risograph`.
Colours, subjects and document types are tags, not styles or looks.

### Motions

`motions` (after `looks`) is for the categories `video`, `mobile-video` and `social-story` only:
0-2 ids of [`motions/motions.json`](motions/motions.json), how the film moves, where `styles` and
`looks` say how a still of it looks (docs/spec/template-semantics.md, Motions). Each line there has
an id, an English and a Chinese name and a definition that tells the kind from its neighbours. Name
what carries the film, the strongest first, not what one scene does; a film that fits none has no
`motions`. The gallery's Motion filter and search find the template by these ids.

### Occasions

`occasions` (after `motions`, else after `looks`) lists 0-5 ids of [`occasions/occasions.json`](occasions/occasions.json):
the days of the year a template is made for (Christmas, World Book and Copyright Day, Diwali…;
docs/spec/template-semantics.md, Occasions). Search finds the template by the occasion's name
in every language and by its date (`12-25`, `Dec 25`, and the local forms of each language). Only for a template made for
that day: a winter design is not a Christmas template.

### Uses

`uses` (after `occasions`, else after `looks`) is **required**: 1-3 ids of
[`uses/uses.json`](uses/uses.json), the use cases the template is made for, the most fitting
first (docs/spec/template-semantics.md, Uses). Each line there has an id, its group, an English
name and a one-sentence definition. Label the purpose, not the subject or the look: a café
website is `cafe`, a chef's résumé is `resume` (not `restaurant`), a jazz-night poster is
`concert-gig`, a small shop's logo is that kind of shop (else `small-business-generic`).
Holidays stay in `occasions`; a card or post that greets someone for one is `holiday-greetings`,
a joke or meme is `fun-and-memes`. Every template has at least one use: the validator warns
(`no-uses`) about `[]`. A template for a sports purpose (a club, a match, a race, a gym…) takes the
`sports` use cases; the sport itself (football, chess, esports…) is a tag. The gallery's Use filter and search in every
language find the template by these ids; the validator rejects a missing `uses` and unknown ids.

## Fill / colors

- Color strings: `#rgb`/`#rrggbb`/`#rrggbbaa`, `rgb(…)`, `rgba(…)`, or `transparent`. **No hsl(), no named colors.**
- Gradient fill (page background or shape fill):
  `{ "type": "linear"|"radial", "angle": 135, "stops": [{"color":"#…","offset":0},{"color":"#…","offset":1}] }`
  — angle in degrees (CSS convention), ≥2 stops, offsets in [0,1]. **`angle` is a REQUIRED number even
  for `radial` (where it's ignored) — set `"angle": 0` or the validator hard-fails.**
- Gradient stops may use `rgba()` for fade-to-transparent — the key to glow/aurora effects. A blob that
  fades out: `{"type":"radial","angle":0,"stops":[{"color":"rgba(124,92,255,0.7)","offset":0},{"color":"rgba(124,92,255,0)","offset":1}]}`.

## Elements (common fields, ALL required)

Every element: `id` (unique in page), `x`, `y`, `width`(>0), `height`(>0), `rotation` (deg cw),
`opacity` (0–1). Coordinates are page-space px from top-left. **Array order = z-order: later
elements render ON TOP.** Backgrounds/decor first, text last. Elements may bleed off-page up to
60% of the page size for decorative effect, never more.

### text

```jsonc
{
  "id": "t1",
  "type": "text",
  "x": 80,
  "y": 120,
  "width": 640,
  "height": 60,
  "rotation": 0,
  "opacity": 1,
  "text": "Line one\nLine two", // non-empty; \n for breaks
  "fontFamily": "Montserrat", // EXACT name from the font list below
  "fontSize": 48, // 6–600
  "fontWeight": 700, // numeric; a weight the font ships (see list), or any weight its variable faces cover
  "italic": false,
  "underline": false,
  "strike": false, // all three REQUIRED booleans
  "align": "left", // left|center|right|justify
  "lineHeight": 1.2, // 0.5–4
  "letterSpacing": 0.02, // em units, REQUIRED number (0 is fine)
  "color": "#111827",
  "autoHeight": true,
} // recommended for all text
```

Optional text extras: `textTransform` ("uppercase"…), `listStyle` ("bullet"|"number"),
`shadow` `{x,y,blur,color}`, `backgroundColor` (highlight), `strokeColor`+`strokeWidth` (outline text).

Template runs may override only `fontFamily`, `fontWeight` and `fontStretch`;
paragraphs may set only `align` and `rtl` besides `runs`. Put other formatting on
the text element, or use separate text elements when parts need different styles.
Translations replace the whole text and discard its paragraphs, so keep each
translation key attached to the complete phrase. Acceptance:
`template runs set only fonts, weights and widths, paragraphs only alignment and direction`
(`src/runs-validate.test.ts`).

**TEXT OVERFLOW — the #1 validator failure.** Text wraps inside its box (paragraphs
should: a translation changes where lines break, so a `\n` per line would not survive it).
The validator estimates widths as
`Σ(per-char: CJK=1.0, Arabic=0.5, other=0.62) × fontSize × (1+letterSpacing)` and FAILS when

- one word (CJK breaks between any two characters; Thai, Lao, Khmer and Burmese between
  dictionary words) is wider than `width × 1.45`, or
- a fixed-height box (`autoHeight: false`) needs more than `height × 1.45` for its wrapped
  lines (`lines × fontSize × lineHeight`). An auto-height box grows; `tools/render.mjs`
  measures whether it clears what is below.

Use `\n` where the design wants a break (a title's two lines), not to wrap a paragraph.
Big display type needs a WIDE box; high letterSpacing multiplies the estimate (a 0.45
tracking costs +45% width).

### shape

```jsonc
{
  "id": "s1",
  "type": "shape",
  "shapeId": "blob-2",
  "x": 0,
  "y": 0,
  "width": 300,
  "height": 300,
  "rotation": 0,
  "opacity": 1,
  "fill": "#fde68a",
  "strokeWidth": 0,
}
```

`fill` may be a gradient object. Optional: `stroke` (color, required if strokeWidth>0),
`strokeStyle` ("solid"|"dashed"|"dotted"|"dash-dot"), `strokeCap` ("flat"|"round"|"square"),
`strokeJoin` ("round"|"bevel"|"miter"), `strokeCompound` ("dbl"|"thickThin"|"thinThick"|"tri",
a double or triple rule), `strokeGradient` (a gradient outline, e.g. gold; `stroke` keeps a
solid fallback), `path` (an SVG path in a 0 0 100 100 box that replaces the outline and
stretches with the box; it may be open, for curves: give it `"fill":"transparent"`),
`shadow`, `flipH`, `flipV`. Recipes: Lines, edges and depth below.
Shapes stretch to their box (non-uniform OK — wide pills, tall ovals).

**Rounded corners come from the outline, never from `radius`.** `radius` is a picture's
field; the validator rejects it on a shape (or any element but a picture or a form
control). For a rounded rectangle use `"shapeId": "rounded-rect"`: its corners are circular,
12 % of the shorter side. For another size add
`"adjust": { "adj": <radius ÷ min(width, height) × 100000> }` (a 400×200 card with 24 px
corners: `"adj": 12000`; at most 50000, a pill).

**Valid shapeId values (ONLY these):**
rect, rounded-rect, pill, circle, triangle, right-triangle, diamond, pentagon, hexagon, octagon,
parallelogram, trapezoid, semicircle, quarter-circle, ring, squircle, cross, pie, crescent,
frame-border, arrow-right, arrow-left, arrow-up, arrow-down, arrow-double, chevron-right,
arrow-banner, arrow-curved, star-4, star-5, star-6, star-8, burst-12, burst-16, seal, seal-fine,
shield, sparkle, speech-bubble, speech-round, thought-bubble, ribbon, banner-fold, ticket, tag,
bookmark, heart, cloud, droplet, lightning, flower-5, flower-8, blob-1, blob-2, blob-3, wave,
scalloped-edge, leaf, sun, check, x-mark, quote-mark, gear, puzzle, house, crown, infinity

### line

```jsonc
{
  "id": "l1",
  "type": "line",
  "x": 100,
  "y": 400,
  "width": 300,
  "height": 20,
  "rotation": 0,
  "opacity": 1,
  "stroke": "#0ea5e9",
  "strokeWidth": 3,
  "strokeStyle": "solid",
  "startCap": "none",
  "endCap": "arrow",
}
```

Caps: none|arrow|triangle|circle|square|bar. strokeWidth ≥ 1. The segment runs horizontally
through the box center; use `rotation` to angle it. Optional: `strokeCompound`
("dbl"|"thickThin"|"thinThick"|"tri", a double or triple rule, as on shapes), and a drawn
line kind, `strokeKind` with `strokeParams` (Lines, edges and depth › Drawn lines). A dash is
`strokeStyle` `dashed`, `dotted` or `dash-dot`; `strokeDash` is the exact pattern and always
an object, `{ "preset": "dash", "values": [4, 3] }` (lengths in stroke widths), never a bare word
(`"strokeDash": "dash"` crashed the canvas; the validator now rejects it).

### image (pictures — users replace them with their own)

```jsonc
{
  "id": "img1",
  "type": "image",
  "x": 340,
  "y": 286,
  "width": 400,
  "height": 400,
  "rotation": 0,
  "opacity": 1,
  "src": "asset:<file>", // shipped artwork (see IMAGES.md) or a data URL · never "" · never http
  "cropX": 0.5,
  "cropY": 0.5,
  "cropScale": 1, // all three REQUIRED numbers
  "radius": 24, // px or "circle"
  "flipH": false,
  "flipV": false,
  "filters": {
    "brightness": 100,
    "contrast": 100,
    "saturate": 100,
    "blur": 0,
    "grayscale": 0,
    "sepia": 0,
    "hueRotate": 0,
  },
}
```

`filters` object is REQUIRED (those neutral values unless you want a duotone/mood effect).
Optional: `shadow`, `borderColor`+`borderWidth`. Use image frames generously — photo-led layouts
(collages, social, brochures, websites) feel premium. Every frame carries a picture: an empty
`src` renders as a checkerboard and fails validation (IMAGES.md, No empty frames); the user
replaces the picture with their own.

### image with artwork

Templates can ship their own images. The file lives once in `assets/img/` (registered in
`assets/manifest.json` by the tools in `tools/images/`), and the element points at it:

```jsonc
{
  "id": "hero",
  "type": "image",
  "x": 0,
  "y": 0,
  "width": 1920,
  "height": 1080,
  "rotation": 0,
  "opacity": 1,
  "src": "asset:tidal-marsh-dawn.webp",
  "naturalAspect": 1.7778, // = asset width / height (manifest)
  "cropX": 0.5,
  "cropY": 0.62,
  "cropScale": 1.08,
  "radius": 0,
  "flipH": false,
  "flipV": false,
  "filters": {
    "brightness": 100,
    "contrast": 104,
    "saturate": 88,
    "blur": 0,
    "grayscale": 0,
    "sepia": 0,
    "hueRotate": 0,
  },
}
```

**Always set `naturalAspect`** (the asset's `width / height` from `assets/manifest.json`) — without
it the renderer assumes the frame's own aspect and stretches the image. The image then covers the
frame: `cropX`/`cropY` (0 = left/top edge, 1 = right/bottom edge) pick which part shows.
`""` = a photo frame the user fills; `asset:<file>` = artwork the template ships. Both can appear in
one template. How to make the artwork (and the size limits) is in **[IMAGES.md](IMAGES.md)**. The
gallery shows assets by URL; creating a design inlines them as data URLs so documents stay
self-contained. A page's `backgroundImage.src` and a shape's `fillImage.src` (picture and texture
fills) take `asset:<file>` too, and must: a data URL of 8 192 characters or more in any picture
source is rejected (IMAGES.md, Embedded pictures).

### shaped pictures

A picture does not have to be a rectangle. Cut it to a shape whenever the picture stands
on its own (a portrait, a scene inside a poster, a pair of photos). An object with its own
outline (a frame, a tray, a bowl, a box, a tile, a product) is not masked: it is a cut-out, a
transparent picture placed directly on the page (TASTE.md §14; IMAGES.md, Cut-outs), with
`naturalAspect` its own aspect, crop `0.5 / 0.5 / 1`, `radius: 0` and no `mask`, and no circle
or ellipse shape behind it. Shapes:

- a circle or an ellipse: `"radius": "circle"` (a non-square box gives an ellipse);
- soft corners: `"radius": <px>` (pictures only: a shape is rounded with `rounded-rect`);
- any other outline: `"mask": "<shape id>"`, a shape id from the shape library
  (`packages/artboard/src/data/shapes.ts`, the ids `shapeId` takes). The validator rejects
  `mask` on anything but a picture, and ids it does not know.

A `mask` wins over `radius` (leave `radius` at `0`). The shape covers the picture's box,
stretched to it; `cropX`/`cropY`/`cropScale` and the flips move the photo inside the shape,
never the shape. The border and the shadow follow the shape.

Recommended masks (the editor's Crop to shape menu offers the same):

| Look              | `mask`                                             |
| ----------------- | -------------------------------------------------- |
| organic, friendly | `blob-1`, `blob-2`, `blob-3`, `cloud`, `droplet`   |
| nature            | `leaf`, `flower-5`, `flower-8`                     |
| soft geometric    | `squircle`, `pill`, `arch` (a round-topped window) |
| playful           | `heart`, `star-5`, `seal`, `speech-bubble`         |
| graphic           | `hexagon`, `diamond`                               |

`pill` and `arch` keep their round ends and top round at any box size; the others stretch
with the box, so give a blob, a heart or a flower a box close to square. Skip shapes with
holes (`ring`, `frame-border`) and thin ones (arrows, lines): a photo needs area.

Make it look intended:

- give the shape a ring or a white border (`borderColor` + `borderWidth`, drawn along the
  shape, inside it) for a cut-out or sticker look, with a soft `shadow` for a sticker
  lifted off the page;
- echo it with an offset outline: a `shape` element with the same `shapeId`, no fill and a
  thin stroke, the same size, moved 12–24 px down and right, behind the picture (a
  coloured `shape` of the same id offset the same way gives a flat "shadow block");
- let two shaped photos interlock or overlap (two blobs, a circle over an arch), or let an
  illustration (a leaf, a star, a doodle) cross the edge of the shape;
- keep rectangles for full-bleed backgrounds, website heroes, product grids and pictures
  under text.

### group

`{ "id":"g1","type":"group","x":…,"y":…,"width":…,"height":…,"rotation":0,"opacity":1,"children":[…] }`
Children use coordinates RELATIVE to the group's top-left, validated against the group's box.
Use sparingly (repeating units like calendar cells, pricing rows).

### 3D models (model3d elements, model and space fly-throughs)

A template never embeds a GLB: it names a model of the 3D model library
(`packages/model-library/catalogue.json`) as `"src": "model:<library id>"`, with the model's
`bounds` as the library reads them. The editor fetches the model from our own origin and
embeds it when the template opens (docs/spec/fly-through.md, 4.1, Library models in
templates). `scripts/validate.mjs` refuses a `data:model/…` source and a reference to an id
the library does not have.

## Roles

Every element that is content says what it is with `"role"`, and every deck, site and app
page says what it is with a page `"role"` (docs/spec/template-semantics.md, Roles). Roles let
a template be applied to existing content and its text be translated. Elements without a
role are decoration.

- Text: `title`, `subtitle`, `eyebrow`, `heading`, `body`, `list`, `quote`, `attribution`,
  `stat`, `stat-label`, `date`, `time`, `location`, `cta`, `caption`, `label`, `nav`, `brand`,
  `contact`, `footer`, `price`, `name`, `role-title`, `page-number`, `blank` (a write-in line
  of underscores), `tag` (a tag or category chip), `author` (an article's byline name),
  `lead` (a paragraph introducing a section or an article, larger than body) and `legal`
  (copyright and small print). A calendar's day numbers are `date`, its weekday letters
  `label`; a phone status bar's clock is `time`.
- Media: `picture` (photos and empty photo frames), `logo`, `icon`, `chart`, `table`, `video`,
  `qr`. Every `picture` of a website has `"alt"`, its text alternative (below).
- Structure: a group of repeated cards is `collection`, each card `item`; a website band
  group is `"role": "section"` with `"section"`: `nav`, `hero`, `features`, `gallery`,
  `testimonial`, `pricing`, `team`, `faq`, `cta`, `contact`, `footer`, `intro` (a story,
  about or mission band: a heading and running text), `posts` (a list of posts), `article`
  (the body of an article or text page) or `newsletter` (an email sign-up). A band that is a
  steps, stats, schedule or logos row is `features`.
- Page roles: decks `title`, `section`, `content`, `two-content`, `comparison`, `picture`,
  `quote`, `stats`, `agenda`, `team`, `timeline`, `closing`; websites `home`, `about`,
  `services` (also prices and plans), `work`, `contact` (also visit, join, book), `events`
  (a programme, sessions, fixtures, a calendar), `article`, `archive`, `other` (`pricing` and
  `blog` are retired); apps `onboarding`, `home`, `list`, `detail`, `form`, `profile`,
  `settings`, `other`.

Put `role` right after `id`. One `title` per page (other big lines are `heading`); one box of
bullets is a `list`. `node tools/infer-roles.mjs <slug> --write` proposes roles for a new
template (roles already set are kept); check them with `node tools/render.mjs <slug> --roles`
and correct what it got wrong. The validator requires an element with a text or media role on
every page. A website's bands carry their `section` kinds, its pages their page roles and its
pictures their `alt`, set by the author; the validator checks them (docs/spec/template-semantics.md,
Semantic websites, Checks).

**Several layouts for one role** (presentations): a deck's cards suit one number of entries. Give
the role that lists things (`content` as a rule) a page for three, one for four and one for five
entries, so that written content and a user's own slides find a page of their size. Each is an
ordinary page with the same page `role` and a sample text of its own that belongs to the deck's
story, never the same words again; each entry is an `item` group with one `heading` and one
`body` (a number or an icon beside them). The number is counted from these, nothing names it
(docs/spec/ai.md, Several layouts for one page role). They stand together, before the closing page.
A deck with them may have up to 11 pages.

**Alt text** (websites): `alt` is a field of an `image`, at most 250 characters, in the
template's language (it is translated with the template's text). Every `picture` has a
non-empty `alt` that says what the picture shows or means in its place, in a plain phrase of
125 characters or fewer, without "image of". A decorative picture (no `role`, or a `deco`)
has no `alt`.

**Decoration kinds** (optional for now; will become required for decoration): an element
without a role may say what decoration it is with `"deco"`: `ground` (a page-filling
background shape), `accent`, `card` (a panel behind content), `divider`, `border`,
`ornament-line`, `connector`, `ornament`, `texture` (a full-bleed texture at the bottom
of the page) or `drawing` (part of an illustration, never restyled: the strokes of a chart,
an icon or a diagram drawn from lines and shapes; tag every part of it, axes and dots
included, so a style never restyles half a drawing). An ornament says its kind with `"ornamentKind"`: `corner`, `divider`,
`sticker`, `edge` or `frame`, only with `"deco": "ornament"`. Never put `deco` on an element
with a role. Visual styles restyle elements by these kinds
(docs/spec/template-semantics.md, Visual styles). `node tools/infer-deco.mjs <slug> --write`
proposes kinds (kinds already set are kept); check them with
`node tools/render.mjs <slug> --deco`.

**`custom` never appears in a template**: it lists the properties a user set by hand, so
only their edits write it, and the validator rejects it.

## Restylable templates

Users change a document's look one design item at a time (colour, fonts, lines, shapes,
icons, charts, photos, motion; docs/spec/editors.md, Changing design items). The look you
draw does not change; how it is built does:

1. Every content element has its correct `role`. A styled element without a role is pure
   decoration.
2. Decoration is made of separate, simple elements with one job each: a divider or border
   is one line or shape; each ornament (corner piece, sticker, edge strip, badge, frame
   piece) is its own element. Never bake text, ornaments, dividers, frames or texture into a
   background picture.
3. Page texture (paper, grain, cloth) is the page `background` or one full-bleed element at
   the very bottom of the page. Artwork pictures never contain the texture.
4. Fills, strokes and text use the `palette` colours (or a palette colour with `opacity`);
   photos and artwork are exempt. List every such colour in `palette`, however many (a
   palette has no upper limit), so a palette swap maps every colour. The validator reports
   a hex colour of a fill, gradient stop, stroke or text that the palette does not list
   (alpha ignored); `node tools/complete-palettes.mjs [template.json…]` appends the missing
   ones, in order of first use, and changes nothing else.
5. At most three font families with fixed jobs: one for the title and heading roles, one for
   body text, and an optional accent font on one role only. Don't switch families inside a
   text run.
6. Every generated picture's prompt names its subject in plain words in a `Subject:`
   sentence (for example "Subject: night city street, wet road, neon signs."), so pictures
   can be grouped by subject. The manifest keeps the exact prompt; never rewrite a prompt
   after generation.
7. Hand-drawn and textured lines are native: `strokeKind` on a line, or on a shape for its
   outline (Lines, edges and depth › Drawn lines). Never draw them as paths or pictures.

A template that cannot keep rules 2 and 3 (its texture or decoration is painted into a
picture and cannot come out without redrawing it) is **partly restylable**: list it in
`partly-restylable.json` with the reason (`"<id>": "<what is in which picture>"`, in id
order). Changing design items then leaves what is in the picture as it is; that is all the
mark means. A template that uses a picture the library leaves out as a frame, texture or
ornament (`assets/library-exclude.json`) must be listed; the validator checks it
(docs/spec/template-semantics.md, Visual styles).

## Websites (multi-page, scrolling)

A website template is a small site: **3–4 pages that scroll** and link to each other.

- Template `width` 1440, `height` 900 — the _first screen_. The gallery card shows only that first
  900 px, so the hero must stand on its own (headline, nav, art, call to action).
- Every page sets its own `height` (2400–4500, a multiple of ~100) and a short `name`
  ("Home", "Menu", "Visit", "Journal"). The first page is the home page.
- Build each page as stacked full-width **sections** (hero → features → story → testimonial → CTA
  → footer). Sections alternate background bands (full-width rects) so the scroll has rhythm.
- **The same nav bar and footer on every page**: same ids with a page suffix (`nav-bg`, `nav-logo`,
  `nav-link-about` …), identical geometry, fonts and colors. Only the active link changes, and
  only through its nav state (below).
- Every nav link carries a `link` to its page; the logo links home. Footer may repeat the links.
- **The footer ends with the credit** "Made with GladOffice", linking to `https://gladoffice.com/`
  (owner decision, 2026-12-08; template-semantics.md, Footer credit): add it with
  `node tools/footer-credit.mjs insert <id> --write`, then `node tools/settle-geometry.mjs <id> --write`.
  Never translate it in a job; the phrase is translated once for all templates.
- **First-view entrances end within 1.5 s; each entrance lasts at least 300 ms** (owner,
  2026-11-27; docs/spec/motion/camera-and-web.md, 6.1). The elements that start in the first
  1440 × 900 view play their entrances with the page: the last one must end within 1500 ms
  of the page being shown (its section's start plus its delay plus its duration; a section's
  stagger is capped at 1.2 s), and none lasts under 300 ms. In practice: no entrance in the
  first view longer than 1.5 s (a slow reveal belongs below the first view or in a loop),
  few long staggers. Loops, hovers and emphasis do not count. The validator fails a website
  template that breaks it (`scripts/first-view-gate.mjs`; `node scripts/first-view-gate.mjs
<id>` checks one); `node tools/first-view-fit.mjs <id>` shortens an existing one.
- **Semantic structure** (owner decision, 2026-11-27; docs/spec/template-semantics.md,
  Semantic websites, Checks). The export turns roles into HTML tags, so a website template is
  authored to the same rules the validator checks (notes while the existing templates are
  relabelled, errors after):
  - the **first band** of every page is `nav` and the **last band** is `footer`;
  - **every top-level band** is a `section` group with a kind (or pure decoration with a
    `deco` kind); never leave a band as a bare frame;
  - **one `title` per page**, in its first band after the nav (usually the `hero`), the largest
    heading of the page; every other heading is a `heading`, and a smaller line under the title
    is a `subtitle` (read as a lead);
  - **every `picture` has `alt`** in the template's language; decorative pictures have none;
  - a `collection` holds at least two `item`s; a post card in a `posts` band has a `heading`
    and a `date`;
  - the copyright line in the footer is `legal`; a tag chip is `tag`; an author's byline is
    `author`.
- **Optional standard pages.** A website may add an `article` page (one `article` band holding
  a `title` and a `body`) and an `archive` page (one `posts` band holding a `collection` of
  post cards). At most one of each. A template without them still gets generated ones when the
  user turns Article & text pages or List pages on; one with them uses its own design
  (docs/spec/editors/website-app.md, Standard pages). Both are optional and add to the 3–4
  pages above.

### Nav states

**One device for hover and the active page, centred on the word, never two lines.** Every topbar
link (`role: nav` text linking to a page or a section of one, in the top 220 px) carries a
`navState`; the first link to the page it is on (not to its footer) has `"active": true`, the
others none. Draw no marker of your own (no line or box
under or behind the active link), give no link `underline` or `hover-underline`, and keep the
active link's weight and colour the same as the others': the state draws the difference, on the
word's own runs, so it stays centred in every language (`docs/spec/motion/build-policy-and-hovers.md`, 9.30;
`validate` checks all of this).

```jsonc
{ "id": "nav-menu", "type": "text", "role": "nav", "text": "Menu", "link": { "page": "menu" },
  "navState": { "style": "pill", "active": true, "color": "#c0392b" }, … }
```

| `style`   | Device (hover lighter, active full)      | Suits                                            |
| --------- | ---------------------------------------- | ------------------------------------------------ |
| `pill`    | soft rounded chip; active filled         | friendly, crafted, flat and 3D vector, toy-clay  |
| `invert`  | hard square block; hover a 2 px frame    | brutalist, relief and newsprint, comics, signage |
| `capsule` | outlined capsule                         | minimal, paper and fold, studio photography      |
| `dot`     | short centred dot under the word         | gouache, maps, aerial, stitch, tiles             |
| `bar`     | short centred bar under the word         | Swiss, architecture, technical, screen print     |
| `bracket` | brackets either side; active text accent | technical, pen line, ephemera, ornament          |
| `slash`   | a slash before the word; active accent   | film, newsprint, constructivist, maps            |
| `swash`   | hand-drawn marker swash behind the word  | doodle, chalk, pastel, collage, folk painting    |
| `weight`  | accent colour; active also bolder        | editorial, classical, art nouveau, professional  |
| `color`   | accent colour alone                      | quiet: minimal, atmosphere, watercolour, ink     |

- `color` is the accent: a palette colour that reads on the bar (3:1 for `weight`, `color`,
  `bracket` and `slash`, which colour the word itself). Absent, the device takes the text colour.
- Vary it: each family has two styles (`FAMILY_STYLES` in `tools/nav-states.mjs`, picked by the
  template id) and neighbouring families differ. `node tools/nav-states.mjs <slug> --write`
  moves an imported website's topbar to nav states (it removes the old marker).

### Topbar layouts

Vary the bar itself too; new websites should not all be a left logo with right links:

- left logo, links on the right (the common one; use it less);
- centred logo with the links split either side of it;
- a stacked editorial masthead: a large centred name, a rule, a row of links below;
- a side vertical nav: the links stacked down a left column beside the content;
- a floating pill bar: the links in a rounded bar floating over the hero;
- a minimal hamburger icon plus one call to action.

Whatever the layout, the links take a nav state; a call to action in the bar is a `cta`, not
a nav link.

### Hovers never move links

A hover that moves its element (a lift, a tilt, a scale) jitters: the element leaves the
pointer, drops back, meets it again and lifts again (`docs/spec/motion/build-policy-and-hovers.md`, 9.31). So:

- **Links, nav items and buttons never move on hover.** Nav takes its nav state (above);
  buttons (`cta`) `hover-fill` or a colour change; other links `hover-underline`.
- **Default to states that do not move:** colour, fill (`hover-fill`), shadow (`hover-lift`
  with `"params": { "distance": 0 }`), underline drawing in, opacity, a picture zooming
  inside its frame (`hover-zoom`).
- **Only a large card may lift or tilt:** a group with both sides at least 200 px, `hover-lift`
  at most 6 px (`distance` 0–6, default 6) or `hover-tilt` at most 4°. The engine keeps its
  hit area still (the box at rest), so it does not jitter.

`validate` rejects any other moving hover. `node tools/hover-policy.mjs [<slug>…] [--write]`
moves a template over (it is safe to run again).

- At least 2 `asset:` images per site (hero + one more); inner pages reuse the art direction.
- Size text from the web type scale below, not like a poster.

```jsonc
{ "category": "website", "width": 1440, "height": 900,
  "pages": [
    { "id": "home", "name": "Home", "height": 3600, "background": "#f7f3ec", "elements": [
      { "id": "nav-link-menu", "type": "text", "text": "Menu", "link": { "page": "menu" }, … },
      …
    ] },
    { "id": "menu", "name": "Menu", "height": 3000, "background": "#f7f3ec", "elements": [ … ] }
  ] }
```

### Web type scale

The page is a real 1440-wide site seen at 100 %, so its text has the sizes a real site
uses. Display type is free; everything people read or click is not:

| Text                    | Roles                                                               | Size                                         |
| ----------------------- | ------------------------------------------------------------------- | -------------------------------------------- |
| Body                    | `body`, `list`                                                      | 16–20 px (18 typical); a lead paragraph ≤ 22 |
| UI                      | `nav`, `cta`, `label`, `caption`, `eyebrow`, `stat-label`, `footer` | 13–16 px; a button or key label ≤ 18         |
| Details in running text | `contact`, `date`, `time`, `location`                               | as body or UI text                           |
| Section headings        | `heading`, `subtitle`                                               | 28–48 px                                     |
| Hero display            | `title`                                                             | 56–120 px, or more for poster-like pages     |

- Display type is free: hero titles, an editorial or poster-like statement, a big numeral.
  A short line (30 characters or fewer) at 28 px or more and at least 1.25× its role's
  usual size on the site is display type, not body or UI text; give it a `heading`,
  `title` or `stat` role.
- `tools/audit.mjs` warns (`web-type`) when a website has body text over 22 px or UI text
  over 18 px, display type excepted. Acceptance (`src/audit.test.ts`):
  `web-type: flags website body over 22 px and UI over 18 px, not display type`.
- A button is about 2.6–3.2× its label size tall (44–56 px for a 16–18 px label), not
  much wider than its longest translated label plus padding.

## Mobile apps (multi-screen)

- 390 × 844 per screen, **4–5 screens**, each with a `name` ("Home", "Search", "Detail",
  "Profile"). A screen may be taller (`height` up to ~1700) when it is a scrolling list.
- Mobile type scale (390 wide): body 15–17 px, UI text (tabs, labels, captions) 11–15,
  buttons 15–17, headings 20–28, screen titles 28–36; display type is free.
- The same status bar, header and **tab bar** on every screen (same ids, same geometry). Tab bar
  items link to their screens (`link.page`); the active tab is highlighted. A primary button on a
  list or card may link to a detail screen; a back chevron links back.
- When adding screens to an existing app, keep the first screen exactly as it is and extend its
  visual system (type scale, radii, spacing, palette).

## Links

Any element may carry `"link"`:

- `{ "page": "<page id>" }` — another page of the same template (the validator checks the id).
- `{ "url": "https://…" }` — `https://`, `mailto:` or `tel:` only.
- `{ "show": "next" }` — presentation templates only. Use `first`, `last`, `next` or `previous` as the value, with `show` as the only key.

Links work when presenting, in the HTML export (real `<a>` tags) and in the app prototype.

In an app, a page link may carry the transition the screen arrives with when reached through
it, so a screen that is both a tab and a button's target arrives differently from each:
`{ "page": "cart", "transition": { "effect": "fade-through" } }` on the tab,
`{ "page": "cart", "transition": { "effect": "shared-axis", "params": { "axis": "z" } } }` on
the button (`duration` in ms is optional). Going back through such a link plays the
transition's back form. Without one, the screen's own `transition` plays
(`docs/spec/motion/build-flagships.md`, 9.18).

A button drawn as a shape with a label (and an icon) on it presses as one: `tap-press` on the
label, or on the shape, presses the whole button about its centre (9.18), so there is no need
to group them.

## Animations

Optional animations (played in present mode, in the HTML export and in video export):

```jsonc
"animation": { "effect": "rise", "duration": 600, "delay": 0, "trigger": "auto", "order": 0 }
```

A second effect on the same element (an emphasis, a loop, a hover) goes in `"animations": [ … ]`
beside `animation`. Don't list effect ids from memory; the sources are:

- **What exists:** the Animate panel's catalogue, `packages/artboard/src/animation/catalogue.ts`
  (each effect's label, kind, parameters and the element kinds it is allowed on), and
  `packages/artboard/src/animation/data/motion-effects.json` (kind, default time, PowerPoint
  fallback).
- **What each effect does and when to use it:** `docs/spec/motion.md` (section 2 the
  catalogue, 4 the choreographies per page kind, 6 websites and apps, 9 as built), and
  `docs/spec/pptx-mapping.md` for what PowerPoint keeps.
- **What a template may write:** the validator, `scripts/validate-rules.mjs` (the effect,
  transition and camera ids it accepts, which effects need which `trigger`, and the
  ranges). Today: `duration` 0–20000 ms, `delay` 0–10000 ms (after the previous step of the
  same group starts), a transition's `duration` 100–3000 ms.

Fields:

- `trigger`: `auto` (when the page appears; on websites, when scrolled into view), `click`
  (each click / → key reveals the next one; presentations only), `loop` (after the page's
  automatic sequence, until the page leaves or the effect's `stop`), `hover` (websites and
  apps) or `scroll` (scrubbed by the scroll position, websites). Loop, hover and scroll
  effects take only their own trigger (the validator says which).
- `order`: play order on the page (ascending). Animate a group to move it as one. Click
  elements that share an `order` are revealed by the same click (a number and its label).
- Optional: `params` (the effect's parameters where they differ from its defaults),
  `easing`, `split` (`line`, `word`, `grapheme` for text effects), `sync` (the id of
  the element whose step this one starts with; a route's nodes start when the line's head
  reaches them) and `at` (ms on the page's clock at which an automatic step starts, instead
  of the chain of delays; how videos are timed, Motion recipes for video below). Pages may also set `camera` and elements `depth` (motion/camera-and-web.md 5).
- Pages may set `"transition": { "effect": "fade", "duration": 600 }` (ids in the
  validator's list). Use one family per deck.
- `morph` (PowerPoint's Morph) goes on the slide it moves to: elements of the previous
  slide and this one with the same `name` (else the same content) move, resize, turn and
  recolour between their two states; the rest fades. Give the shared elements the same
  `name` on both slides. Use it where one object really travels (a cover mark that becomes
  the section anchor, a chart bar that grows into the next slide's subject), not as a
  default.
- Pages may set `"advanceAfter": 5200` (ms): the page moves on by itself that long after it
  appears, once its animations have played (PowerPoint's Advance Slide › After).
- Taste: `docs/spec/motion/principles.md` 1 (what motion is for, restraint, the timing scale and
  easings) and 4 (the choreography of each page kind). Large pictures first, then the
  title, then what supports it, in reading order; a number with its label; never animate
  backgrounds, textures, footers or tiny ornaments; at most three clicks and about 3 s of
  automatic sequence a presentation page. Outside video, prefer running auto-animate
  (below) to writing effects by hand. Video templates (`video`, `mobile-video`,
  `social-story`) are choreographed by hand: TASTE.md 15 and Motion recipes for video
  (below). Auto-animate's video mode plays everything with the page and gives the slideshow
  look.

### Auto-animate (`tools/auto-animate.mjs`)

The choreographer (docs/spec/editors.md, Auto-animate) writes these for you:

```bash
node tools/auto-animate.mjs <id…> [--all-video] [--presentations] [--category <a,b>] \
  [--share <0–1>] [--exclude <list.json>] [--dry-run]
```

- It adds `animation` to elements and `transition` / `advanceAfter` to pages as text, in the
  file's own formatting, and validates each template it changed. `--dry-run` reports what it
  would do. `--exclude` takes a JSON list of ids (or of objects with `template` or `id`).
- A template that already has an element animation is skipped whole: its animations are
  hand-made. A page's own transition and time stay.
- `--share` animates that share of the templates asked for, the same ones every run: a
  draw weighted towards templates with pictures (cut-outs included) and several sections
  or pages, made before `--exclude` and the skips, so a later run picks the same set.
- By category (owner decisions, 2026-10-21):

  | Categories                                                    | Mode                                                                                                                                                                   | Share |
  | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
  | `presentation`                                                | presentation: title and structure with the slide; data groups (cards, items, figures: a comparison's two cards) and short lists on clicks; a transition on every slide | all   |
  | `video`, `mobile-video`, `social-story`                       | video: everything with the page, page transitions, each page's time                                                                                                    | all   |
  | `website`                                                     | web: scroll-reveal, showier motion (cards and headings rise, side pictures fly in)                                                                                     | 60 %  |
  | `mobile-app`                                                  | app: quiet fades, screens fade into each other                                                                                                                         | 30 %  |
  | `social-post`, `banner`, `invitation`, `card`, `announcement` | intro: a short sequence                                                                                                                                                | 80 %  |
  | `logo`                                                        | logo: the mark, then the words, within 1.5 s                                                                                                                           | 80 %  |

  `--all-video` takes every video, mobile-video and social-story template;
  `--presentations` every presentation. For video its result is a slideshow: a new video
  template gets its motion from Motion recipes for video (below), not from this tool.

- Print-first categories (poster, flyer, business card, résumé, letterhead, certificate,
  document, worksheet, calendar, planner, menu, newsletter, brochure, infographic, photo
  collage, quote, YouTube thumbnail, email, whiteboard) get no animations: the tool takes
  away a page transition or time such a template has and leaves its element animations
  alone. Static exports (PNG, PDF, print) always show the final state.
- Video timing: a video page shows for its `advanceAfter`, counted from when it appears;
  give a page more words and it stays longer. Re-run the tool on a template only after
  removing its animations.
- Frames at a moment: `node tools/render.mjs <slug…> --time <ms[,ms…]> [--pages n]` draws
  the template at each moment as the video export does (element times, motion with text
  segments, count ups and strokes mid-way, and the burned-in captions), through the CLI's own path: `gladoffice design create --template`
  makes the document, `gladoffice render --time` draws each frame
  (`tools/lib/render-at-time.mjs`). `ms` is on the video's clock (the whole video), or on
  scene `n`'s with `--pages n` (1-based, as everywhere in this tool); one file a moment, `.render/<slug>/t<ms>.png` (with
  `--pages n`, `p<n>-t<ms>.png`). Look at a frame where a timed element should not be
  there yet, while it moves, and at the end of each scene. It needs Chrome, Chromium or
  Edge, as `gladoffice render` does; the first run builds the CLI. Without `--time` the
  tool draws each page at rest, as before.

**v3, the family choreographer** (docs/spec/motion/auto-animate.md, 7.10 and 7.11; the flag is still
`--v2`): picks each template's effects from its motion family's voice (pools of effects
per element class in `packages/artboard/src/animation/data/families.json`), a
choreography per page kind, and variety rules (neighbouring pages differ, at most 35 % of a
page's entrances plain `rise` or `fade`, the family's signature on several elements); it
records `motion` (`family`, `palette`, `version: 3`) at the top of the file:

```bash
node tools/auto-animate.mjs --v2 <id…>                      # these templates
node tools/auto-animate.mjs --v2 --all                      # every template; the gates decide
node tools/auto-animate.mjs --v2 --family relief-print      # one family, again as its effects land
node tools/auto-animate.mjs --v2 --category website,banner  # categories
node tools/auto-animate.mjs --v2 --all --dry-run --report ../tmp/auto-animate/auto-animate-v2.md
```

- It replans what v1 or an earlier v2 or v3 run wrote (v1's work is recognised by planning v1
  again), skips hand-made motion, replaces uniform placeholder transitions and keeps
  varied hand-set ones and a page's own time.
- The gates decide by the template's id (all presentations, videos and stories; 60 % of
  websites, the others hover only; 30 % of apps; 80 % of posts, banners, invitations,
  cards, announcements and logos); a template outside them loses what auto-animate gave
  it before. A third of the picture templates of each category get parallax.
- Effects not built yet are written as their PowerPoint fallback; run the family again
  when its effects land (`--family`). Don't hand-edit v2's effects: the next run replaces
  them (a template whose animations are not auto-animate's is left alone).
- A new effect joins a family by adding its id to the family's voice (and a row to
  `data/motion-effects.json`): pools pick only effects the registry has, so the next run
  uses it.
- Look at the result: `node tools/motion-frames.mjs <id…> --out <dir> --html` renders six
  moments of each page with the show's own player, and the HTML export to play.

## Motion recipes for video

How to build the motion that TASTE.md 15 asks for in `video`, `mobile-video` and
`social-story` templates. Auto-animate's video mode plays everything with the page, then holds:
the slideshow look. Video templates are choreographed by hand, scene by scene, from these
recipes. The worked examples are the three proof reels of the professional-motion audit
(2026-11-14): a kinetic brand intro, a product reveal and a data explainer, and the two trial
films of the motion craft study (2026-11-15): a product launch carried by one object and a
photo travel promo carried by a sail (recipes 11-20). Every snippet below comes from a test
template that passes the validator and was checked frame by frame with `render --time` or in
the MP4. The sizes are for a 1920 × 1080 video at 122 bpm (a beat is 492 ms).

The recipes are a vocabulary to mix, not a formula: each film picks its own subject, camera
language, transition kinds, palette and pacing from its style and brief. No two templates in a
batch share a shot sequence or a signature move; the software demo of recipe 21 (owner-approved
reference, 2026-11-15) is one example among several, not a template to copy.

Plan before any JSON (TASTE.md 15, Plan): the treatment, the shot table with its lint and the
beat map. The recipes serve the plan; a film made of recipes without one is a slideshow with
better animation. Five rules from the Remotion study (TASTE.md 15, rules 10-14) decide most of
it: film a subject, not a page (every shot names its subject and verb); no slide stacks (one
phrase of 1-5 words at a time, a headline with a subline only on a living end card); something
turns in at least half the shots; cross, then land; never freeze the end. Recipes 23-27 build
them.

### Sound: library pieces and synthesized effects

- **Music is a library piece, effects are clips** (owner decision, 2026-11-25;
  docs/spec/template-semantics.md, Sound and captions). A template's music is one or more
  `music` clips naming a music-library piece (`piece`, `src` `""`, with `offset`,
  `duration`, `volume` and fades); a score written for this film joins the library first as
  a video score. Each sound effect is its own `sfx` clip: a synthesized recipe (`synth`)
  or a built-in sound id. Never an MP3, WAV or any other recorded audio file, and never one
  pre-mixed track of music and effects: the validator refuses it.

### Timing: absolute starts on the beat

- **`at` on every automatic step.** `at` is ms on the scene's clock at which the step starts
  (docs/spec/video.md, 1, Absolute starts). It wins over `order`, `delay`, `sync` and the
  element's `time.start`. Keep `delay` at 0 and number `order` in start order, so the
  Animations list reads in play order. A step without `at` that follows one with it counts
  its `delay` from that step's start.
- **`time` is when an element is drawn, `at` is when its steps start.** An element with
  `time: { "start": … }` is not drawn before its start, whatever its steps do.
- **Times come from the music.** Every library piece has its `bpm` in the music library's
  catalogue. Scene lengths (`advanceAfter`) are whole bars (8 or 16 beats; 4 for a quick
  shot); cuts fall on a bar and the moments things land on a beat. Write the template from a
  small script, not by hand, and take the times from the beat grid (video.md, 3, Beat grid).
  Run the script with `bun`, which loads the engine's TypeScript:

  ```js
  import { beatsToMs, templateBeatGrid } from './tools/lib/beats.mjs'
  const grid = templateBeatGrid({ audio }) // the template's own `audio` list
  const b = (n) => Math.round(beatsToMs(grid, n)) // beat n in ms: b(8) is 3934 at 122 bpm
  ```

  With the music starting at 0 and every scene a whole number of beats, `b(n)` is also beat
  `n` on each scene's own clock.

### Custom motion (`keyframes`)

The `keyframes` effect ("Custom motion", docs/spec/video.md, 5) is the tool for cameras, wipes,
drifts and parallax. `params.kf` is JSON text of a list of 1-64 keyframes:

- `offset` 0-1 of the step's run; `x`, `y` (a move in page px), `scale`, `rotate` (degrees),
  `opacity` (0-1), `blur` (px), `skewX`, `skewY` (degrees), `inset` (a clip,
  `[top, right, bottom, left]` in % of the box), and `brightness` and `saturate` (0-4, rest 1:
  a dip to dark, a golden flood, colour draining out; motion/film-post.md 11.4).
- `ease` eases the segment that starts at that keyframe. Use the named easings (`reveal`,
  `settle`, `glide`, `leave`, `overshoot`, the springs, `linear`); no ease means linear.
- A property a keyframe leaves out is interpolated between the keyframes that name it, and
  is at rest at the ends where none names it.
- The first keyframe holds before the step starts, the last one after it ends. A keyframes
  step is an emphasis, so the element is drawn from the scene's start in the first
  keyframe's state: start at `opacity` 0 or `scale` 0, or give the element a `time.start`.
- Scale and turn are around the element's centre; a group with keyframes moves its children
  as one (a camera).
- **Extras** (docs/spec/motion/custom-motion-extras.md): `params.origin` (`"x y"` in % of the
  box) is the pivot (`"0 100"` a lid's hinge, `"50 -40"` a swing's hook); `rx`, `ry`, `sx`,
  `sy` keyframes flip and squash, and `perspective` (px 200-20000, rest 1600) is the depth a
  turn is drawn in (600-900 for a card flip or a tilted entrance close to the eye); `params.add: true` with `noise` (px), `noiseTurn` (degrees),
  `noiseHz` adds a seeded handheld drift on top of the other steps (an end card that stays
  alive); a `path` with `params.orient: true` (and `facing`) faces its flight; eases
  `spring(ζ,ω)`, `back(s)`, `elastic(n)` for the few landings that bounce.
- **Masks and blends** (docs/spec/motion/masks-blend.md): a keyframes list may animate one clip
  shape, `circle` `[r, cx, cy]`, `ellipse` `[rx, ry, cx, cy]`, `polygon` `[x, y, …]` (3-16
  points, the same count in every keyframe) or `inset` with `round` (corner px), all in % of
  the box. On a full-frame group holding the next scene, a `circle` growing from `r` 0 to 142
  is an iris from any point; moving `cx`, `cy` slides a window over a still scene; a
  `polygon` with a slanted edge is a split screen. A still mask is the element's
  `clipShape` (the same shapes). `blend` (`screen` for light leaks and glows, `multiply` for
  duotones, `overlay`, `soft-light` …) goes on an element, not a group, and never inside a
  clipped or animated group (the validator warns).
- **3D moments in decks** (custom-motion-extras.md 12.5): a card flip, a tilted entrance or a
  title turning in is a Custom motion step on the ordinary text, picture or shape, e.g.
  `{"effect":"keyframes","duration":900,"trigger":"auto","order":2,"params":{"kf":"[{\"offset\":0,\"ry\":-75,\"perspective\":800,\"opacity\":0,\"ease\":\"settle\"},{\"offset\":0.35,\"opacity\":1},{\"offset\":1,\"ry\":0,\"perspective\":800}]","origin":"0 50"}}`;
  depth parallax is the page camera's `depth-parallax` on the elements' `depth`. PowerPoint
  plays them flat. A few strong moments a deck, never on every element.
- **Light fields in decks, designs and websites** (docs/spec/editors/design-objects.md, Light
  fields): a `lightfield` element (its `field` as in docs/spec/video.md 14) is a glowing
  hero or cover ground that plays live in Present and the exported HTML from when the page
  shows, and is its `still` moment in PowerPoint, PDF and thumbnails. Give it the whole page
  (its box clips the light with a hard edge), put it above the grounds and below the text,
  set `still` to the settled moment, keep strands `count × points` at most about 9 000 and
  dust at most about 3 000 (it draws live, full screen), one a page on two or three pages.
  No `poster`: the editor draws it.
- **One entrance per element.** A second entrance waits at its first frame, which is usually
  invisible: the element disappears until that entrance starts. (A `light-sweep` after a
  `blur-in` hid a product for a second.) Do the extra motion with keyframes, or put the second
  effect on another element.

### Recipes

<!-- prettier-ignore-start -->

**1. Camera.** A full-frame group holds the shot's content, and its keyframes are the camera.
A camera move has a reason (the detail the words name, the next object, a reveal, the cut
ahead) and changes speed: hold, `glide` to the next framing, hold, or `leave` into the next
shot. The whole-scene slow push (`scale` 1 to 1.04-1.08 over the whole scene) is no longer
the default: a uniform creep is Ken Burns, texture under another move at most, never a shot's
idea (TASTE.md 15). Use at least three kinds of camera move in a film (push, pull, lateral
glide, dive, whip, hold) and never the same one on three shots in a row. Over a photo keep the
total scale under about 1.15 (recipe 11). The type inside lands and holds; the snippet holds
while the rule draws, pushes in on it with `glide`, and holds.

```json
{
  "id": "cam1", "type": "group", "x": 0, "y": 0, "width": 1920, "height": 1080, "rotation": 0,
  "opacity": 1,
  "animation": {"effect": "keyframes", "duration": 3934, "delay": 0, "trigger": "auto", "order": 0, "at": 0, "params": {"kf": "[{\"offset\":0,\"scale\":1,\"x\":0},{\"offset\":0.25,\"scale\":1,\"x\":0,\"ease\":\"glide\"},{\"offset\":0.6,\"scale\":1.12,\"x\":-60,\"y\":-40},{\"offset\":1,\"scale\":1.13,\"x\":-64,\"y\":-42}]"}},
  "children": [
    {
      "id": "rule", "type": "shape", "x": 160, "y": 590, "width": 1600, "height": 8,
      "rotation": 0, "opacity": 1, "shapeId": "rect", "path": "M0 50 L100 50",
      "fill": "transparent", "stroke": "#FF5B1F", "strokeWidth": 6, "strokeCap": "round",
      "animation": {"effect": "draw-on", "duration": 738, "delay": 0, "trigger": "auto", "order": 1, "at": 0, "easing": "reveal"}
    }
  ]
}
```

A **dive** pushes through an object into the next scene: in the last 20-30 % of the scene,
the camera scales to `Z` with `leave` while the target moves to the centre of the frame. For a
camera group centred at (`gcx`, `gcy`) (960, 540 for a full-frame group) and a target centred
at (`cx`, `cy`), the last keyframe is `x = (gcx − cx) × Z`, `y = (gcy − cy) × Z`. Pick `Z` so the
target covers the frame: `Z × its radius ≥ 1102` (half the frame's diagonal). If the target
is the next scene's ground colour, the dive is also a match cut. Recipe 7 dives into the last
point of a chart.

**2. Wide canvas and parallax.** The camera travels sideways over
a group three frames wide: hold, `glide` one frame width, hold. Each panel's builds start
halfway through the glide that brings it in, so the panel arrives building. A far layer moves
by the same keyframes times 0.1-0.4, a near layer times 1.2 or turns a little at each stop.
Panels 2 and 3 sit at `x` 1920 and 3840 inside the group, like panel 1:

```json
{
  "id": "canvas", "type": "group", "x": 0, "y": 0, "width": 5760, "height": 1080,
  "rotation": 0, "opacity": 1,
  "animation": {"effect": "keyframes", "duration": 5902, "delay": 0, "trigger": "auto", "order": 1, "at": 0, "params": {"kf": "[{\"offset\":0,\"x\":0},{\"offset\":0.25,\"x\":0,\"ease\":\"glide\"},{\"offset\":0.333,\"x\":-1920},{\"offset\":0.583,\"x\":-1920,\"ease\":\"glide\"},{\"offset\":0.667,\"x\":-3840},{\"offset\":1,\"x\":-3900}]"}},
  "children": [
    {
      "id": "n0", "type": "text", "x": 160, "y": 250, "width": 1100, "height": 300,
      "rotation": 0, "opacity": 1, "text": "40 h", "fontFamily": "Anybody", "fontSize": 280,
      "fontWeight": 800, "italic": false, "underline": false, "strike": false, "align": "left",
      "lineHeight": 1, "letterSpacing": 0, "color": "#F4EDE3", "autoHeight": true,
      "role": "title",
      "animation": {"effect": "count-up", "duration": 1300, "delay": 0, "trigger": "auto", "order": 3, "at": 246, "easing": "settle"}
    },
    {
      "id": "lab0", "type": "text", "x": 170, "y": 570, "width": 1000, "height": 80,
      "rotation": 0, "opacity": 1, "text": "on one charge", "fontFamily": "Instrument Sans",
      "fontSize": 60, "fontWeight": 400, "italic": false, "underline": false, "strike": false,
      "align": "left", "lineHeight": 1, "letterSpacing": 0, "color": "#9FB0C8",
      "autoHeight": true,
      "animation": {"effect": "text-rise", "duration": 700, "delay": 0, "trigger": "auto", "order": 5, "at": 496, "split": "word", "easing": "reveal"}
    },
    {
      "id": "bar0", "type": "shape", "x": 170, "y": 700, "width": 760, "height": 44,
      "rotation": 0, "opacity": 1, "shapeId": "rounded-rect", "fill": "#FF5B1F",
      "strokeWidth": 0,
      "animation": {"effect": "progress-fill", "duration": 1300, "delay": 0, "trigger": "auto", "order": 4, "at": 246, "easing": "settle"}
    }
  ]
}
```

```json
{
  "id": "far", "type": "text", "x": 0, "y": 220, "width": 1920, "height": 560, "rotation": 0,
  "opacity": 1, "text": "LISTEN", "fontFamily": "Anybody", "fontSize": 520, "fontWeight": 800,
  "italic": false, "underline": false, "strike": false, "align": "center", "lineHeight": 1,
  "letterSpacing": 0, "color": "#18294A", "autoHeight": true,
  "animation": {"effect": "keyframes", "duration": 5902, "delay": 0, "trigger": "auto", "order": 0, "at": 0, "params": {"kf": "[{\"offset\":0,\"x\":150},{\"offset\":0.25,\"x\":150,\"ease\":\"glide\"},{\"offset\":0.333,\"x\":-42},{\"offset\":0.583,\"x\":-42,\"ease\":\"glide\"},{\"offset\":0.667,\"x\":-234},{\"offset\":1,\"x\":-240}]"}}
}
```

**3. Kinetic type and the word slot.** Names by letter (`split: "grapheme"`), lines by word,
statements by line, with `text-rise`, `text-blur` or `text-pop`. Their `stagger` (ms between
segments), `distance` (% of a segment's height) and `blur` (px) parameters set the rhythm
(motion/build-policy-and-hovers.md 9.35): about 24 ms a letter, 60-80 ms a word, 90 ms a line. A rotating slot is
one text with `word-swap`: its `words` are shown first, separated by `|`, and it ends on the
element's own text, which every still shows. Each change takes `swap` ms.

```json
{
  "id": "slot", "type": "text", "x": 150, "y": 300, "width": 1650, "height": 260,
  "rotation": 0, "opacity": 1, "text": "Stories", "fontFamily": "Anybody", "fontSize": 250,
  "fontWeight": 800, "italic": false, "underline": false, "strike": false, "align": "left",
  "lineHeight": 1, "letterSpacing": -0.03, "color": "#F3EEE4", "autoHeight": true,
  "role": "title",
  "animation": {"effect": "word-swap", "duration": 2705, "delay": 0, "trigger": "auto", "order": 2, "at": 246, "split": "grapheme", "easing": "reveal", "params": {"words": "Ideas|Brands", "swap": 320, "stagger": 24}}
}
```

```json
{
  "id": "kicker", "type": "text", "x": 160, "y": 620, "width": 1400, "height": 80,
  "rotation": 0, "opacity": 1, "text": "Northlight is a studio for",
  "fontFamily": "Instrument Sans", "fontSize": 56, "fontWeight": 400, "italic": false,
  "underline": false, "strike": false, "align": "left", "lineHeight": 1, "letterSpacing": 0,
  "color": "#8A8578", "autoHeight": true, "role": "body",
  "animation": {"effect": "text-blur", "duration": 900, "delay": 0, "trigger": "auto", "order": 3, "at": 492, "split": "word", "params": {"stagger": 80, "blur": 12}}
}
```

**4. Match cut and wipes.** A disc of the next scene's ground
colour rests as a small dot (the still shows it there), pops in with `overshoot`, then grows
past the frame's corners with `leave` while it moves to the centre, on the scene's last beat:
the next scene starts on that colour. A bar wipe rests just off the frame and crosses it with
`reveal`.

```json
{
  "id": "disc", "type": "shape", "x": 1738.5, "y": 572.5, "width": 43, "height": 43,
  "rotation": 0, "opacity": 1, "shapeId": "circle", "fill": "#FF5B1F", "strokeWidth": 0,
  "time": {"start": 2951},
  "animation": {"effect": "keyframes", "duration": 380, "delay": 0, "trigger": "auto", "order": 4, "at": 2951, "params": {"kf": "[{\"offset\":0,\"scale\":0,\"ease\":\"overshoot\"},{\"offset\":1,\"scale\":1}]"}},
  "animations": [
    {"effect": "keyframes", "duration": 393, "delay": 0, "trigger": "auto", "order": 5, "at": 3541, "params": {"kf": "[{\"offset\":0,\"scale\":1,\"x\":0,\"y\":0,\"ease\":\"leave\"},{\"offset\":1,\"scale\":56,\"x\":-800,\"y\":-54}]"}}
  ]
}
```

```json
{
  "id": "inkbar", "type": "shape", "x": 1920, "y": 0, "width": 1920, "height": 1080,
  "rotation": 0, "opacity": 1, "shapeId": "rect", "fill": "#101114", "strokeWidth": 0,
  "animation": {"effect": "keyframes", "duration": 689, "delay": 0, "trigger": "auto", "order": 4, "at": 3246, "params": {"kf": "[{\"offset\":0,\"x\":0,\"ease\":\"reveal\"},{\"offset\":1,\"x\":-1920}]"}}
}
```

Built-in alternatives: the page transitions `circle`, `whip-pan`, `zoom-through` and
`ink-wipe`, and the entrances `iris`, `diagonal-wipe` and `blinds`. Use three to five kinds of
cut in a film.

**5. Ticker.** One text holding its phrase twice, moved linearly
by less than one phrase's width over the scene, so its end never shows:

```json
{
  "id": "ticker", "type": "text", "x": 0, "y": 930, "width": 3840, "height": 70, "rotation": 0,
  "opacity": 1,
  "text": "Identity      Motion      Type      Film      Sound      Identity      Motion      Type      Film      Sound      ",
  "fontFamily": "Instrument Sans", "fontSize": 52, "fontWeight": 600, "italic": false,
  "underline": false, "strike": false, "align": "left", "lineHeight": 1, "letterSpacing": 0,
  "color": "#101114", "autoHeight": true,
  "animation": {"effect": "keyframes", "duration": 3934, "delay": 0, "trigger": "auto", "order": 2, "at": 0, "params": {"kf": "[{\"offset\":0,\"x\":0},{\"offset\":1,\"x\":-1500}]"}}
}
```

**6. Counter with a bar.** `count-up` (`settle`, 1.2-1.6 s) and `progress-fill` with the same
`at`; the number lands on a beat. `count-up` keeps prefixes, suffixes, separators and
decimals. See panel 1 in recipe 2 (`n0`, `bar0`).

**7. Line chart.** Gridlines `draw-on` 60 ms apart, then the line `route-draw` at constant
speed (`linear`, 2-3 s, `follower: "none"`). Each point pops (`scale-in`, `spring-bouncy`)
when the line's head reaches it: its `at` is the line's `at` plus the line's duration times
the share of the line's length before the point. One annotation after the line, never one
per point. The snippet shows the line and two of its points. Here the camera then dives
into the last point (recipe 1): `cx`, `cy` is that point (1700, 283), its radius 30, so `Z`
is 40.

```json
{
  "id": "chart", "type": "group", "x": 0, "y": 0, "width": 1920, "height": 1080, "rotation": 0,
  "opacity": 1,
  "animation": {"effect": "keyframes", "duration": 5902, "delay": 0, "trigger": "auto", "order": 0, "at": 0, "params": {"kf": "[{\"offset\":0,\"scale\":1,\"ease\":\"glide\"},{\"offset\":0.8,\"scale\":1.05,\"x\":-40,\"y\":20,\"ease\":\"leave\"},{\"offset\":1,\"scale\":40,\"x\":-29600,\"y\":10278}]"}},
  "children": [
    {
      "id": "line", "type": "shape", "x": 300, "y": 260, "width": 1400, "height": 640,
      "rotation": 0, "opacity": 1, "shapeId": "rect",
      "path": "M0.00 68.40 L14.29 75.80 L28.57 61.20 L42.86 48.00 L57.14 36.60 L71.43 22.20 L85.71 12.00 L100.00 3.60",
      "fill": "transparent", "stroke": "#2F8F5B", "strokeWidth": 10, "strokeCap": "round",
      "animation": {"effect": "route-draw", "duration": 2213, "delay": 0, "trigger": "auto", "order": 7, "at": 984, "easing": "linear", "params": {"follower": "none"}}
    },
    {
      "id": "pt0", "type": "shape", "x": 280, "y": 677.76, "width": 40, "height": 40,
      "rotation": 0, "opacity": 1, "shapeId": "circle", "fill": "#2F8F5B", "strokeWidth": 0,
      "animation": {"effect": "scale-in", "duration": 450, "delay": 0, "trigger": "auto", "order": 8, "at": 984, "easing": "spring-bouncy"}
    },
    {
      "id": "pt7", "type": "shape", "x": 1670, "y": 253.03999999999996, "width": 60,
      "height": 60, "rotation": 0, "opacity": 1, "shapeId": "circle", "fill": "#F2C14E",
      "strokeWidth": 0,
      "animation": {"effect": "scale-in", "duration": 450, "delay": 0, "trigger": "auto", "order": 15, "at": 3197, "easing": "spring-bouncy"}
    }
  ]
}
```

**8. Product reveal.** One entrance (`light-sweep`), and keyframes that land the product from
a 24 px blur, 130 % scale and a −12° turn with `reveal` over the first 30 %, then turn and
rise a few degrees and px with `glide` to the scene's end. The title follows on the next beat.

```json
{
  "id": "product", "type": "shape", "x": 1060, "y": 160, "width": 720, "height": 760,
  "rotation": 0, "opacity": 1, "shapeId": "squircle", "fill": "#F4EDE3", "strokeWidth": 0,
  "animation": {"effect": "light-sweep", "duration": 1400, "delay": 0, "trigger": "auto", "order": 0, "at": 150},
  "animations": [
    {"effect": "keyframes", "duration": 3784, "delay": 0, "trigger": "auto", "order": 1, "at": 150, "params": {"kf": "[{\"offset\":0,\"scale\":1.3,\"y\":90,\"rotate\":-12,\"blur\":24,\"ease\":\"reveal\"},{\"offset\":0.3,\"scale\":1,\"y\":0,\"rotate\":0,\"blur\":0,\"ease\":\"glide\"},{\"offset\":1,\"y\":-24,\"rotate\":3}]"}}
  ]
}
```

**9. End card.** The mark draws on and settles from a turn, the wordmark `track-in` (or
`axis-morph` on a variable font), the address `text-rise` by word, one `sheen`. Hold at least
2 s after the last arrival. Enter it through a page transition with a cause, here an iris:
`"transition": { "effect": "circle", "duration": 600 }`.

```json
{
  "id": "star", "type": "shape", "x": 330, "y": 345, "width": 220, "height": 220,
  "rotation": 0, "opacity": 1, "shapeId": "rect",
  "path": "M50 0 L58 42 L100 50 L58 58 L50 100 L42 58 L0 50 L42 42 Z", "fill": "transparent",
  "stroke": "#101114", "strokeWidth": 7, "strokeCap": "round",
  "animation": {"effect": "draw-on", "duration": 900, "delay": 0, "trigger": "auto", "order": 0, "at": 0, "easing": "reveal"},
  "animations": [
    {"effect": "keyframes", "duration": 4918, "delay": 0, "trigger": "auto", "order": 1, "at": 0, "params": {"kf": "[{\"offset\":0,\"rotate\":-45,\"scale\":0.6,\"ease\":\"reveal\"},{\"offset\":0.3,\"rotate\":0,\"scale\":1},{\"offset\":1,\"rotate\":12}]"}}
  ]
}
```

```json
{
  "id": "word", "type": "text", "x": 600, "y": 330, "width": 1300, "height": 230,
  "rotation": 0, "opacity": 1, "text": "Northlight", "fontFamily": "Anybody", "fontSize": 200,
  "fontWeight": 800, "italic": false, "underline": false, "strike": false, "align": "left",
  "lineHeight": 1, "letterSpacing": 0, "color": "#101114", "autoHeight": true, "role": "title",
  "animation": {"effect": "track-in", "duration": 1100, "delay": 0, "trigger": "auto", "order": 2, "at": 246, "easing": "reveal"},
  "animations": [
    {"effect": "sheen", "duration": 900, "delay": 0, "trigger": "auto", "order": 4, "at": 1475}
  ]
}
```

```json
{
  "id": "url", "type": "text", "x": 610, "y": 590, "width": 900, "height": 80, "rotation": 0,
  "opacity": 1, "text": "northlight.studio", "fontFamily": "Instrument Sans", "fontSize": 56,
  "fontWeight": 500, "italic": false, "underline": false, "strike": false, "align": "left",
  "lineHeight": 1, "letterSpacing": 0, "color": "#101114", "autoHeight": true,
  "animation": {"effect": "text-rise", "duration": 700, "delay": 0, "trigger": "auto", "order": 3, "at": 738, "split": "word", "easing": "reveal", "params": {"stagger": 60}}
}
```

**10. Grain and living grounds.** A `shader-bg` ground: `film-grain` at 0.3-0.4 on a dark
film, a slow `mesh-gradient` at about 0.4 on a light end card. Never at full strength behind
body text.

```json
{
  "id": "bg6", "type": "shape", "x": 0, "y": 0, "width": 1920, "height": 1080, "rotation": 0,
  "opacity": 1, "shapeId": "rect", "fill": "#F4EDE3", "strokeWidth": 0, "deco": "ground",
  "animation": {"effect": "shader-bg", "duration": 12000, "delay": 0, "trigger": "loop", "order": 5, "params": {"preset": "mesh-gradient", "colors": "#F4EDE3,#F9D9C7,#F4EDE3,#E9E2F2", "intensity": 0.4, "speed": 0.6}}
}
```

**11. Text behind the subject.** Three layers in one camera group, in paint order: the photo
(the plate), the title, and a cut-out of the subject aligned pixel for pixel with the plate
(IMAGES.md, Cut-outs; `tools/images/cutout.py` does thin parts such as rigging and sails far
better than the in-app model). The title sits behind the sail or the rigging and in front of
the sky. Parallax by layer: plate 1.0, title 0.85, cut-out 1.15-1.3 of the camera's move, but
**the cut-out never moves more than 3-4 px against its own plate**: the subject is still in the
plate, and 9 px already shows a doubled edge. Prefer scale-only parallax centred on the
subject. Over the photo, the camera's total scale stays under about 1.15: library photos are 1536 px wide (already 1.25 at
1080p) and go soft past about 1.2.

**12. Cut-out: design gesture, not fake physics.** Photo cut-outs: a design gesture works, a fake physical event does not (owner, 2026-11-15,
after the Golden Coast v2 boat). The test: does the move read as a design gesture or as a fake
physical event? Good: depth layers whose parallax moves with the camera; text behind the
subject; the subject as a wipe or mask; a gentle scale breathe or pop; the subject breaking
out of its frame or photo border; a cut-out on a flat colour, graphic or illustrated ground
(collage, sticker or magazine style, chosen on purpose); a cut-out product on a clean ground.
Bad: a cut-out pretending to move physically in its own photo world (a boat sailing, a car
driving, a person walking) with no wake, bob, shadow or motion blur; a cut-out moved off its
plate so that the original subject or a duplicate shows; a cut-out transplanted onto a photo
whose light, perspective or grain does not match; halo or jagged edges. Fake physics needs
footage or a drawn subject. `design check` warns `cutout-travel` (a warning, never an error)
when a cut-out travels more than about 3 % of the frame diagonal against its plate: look at it
with this test.

**13. Matte window and the dive through it.** Cut a foreground photo's openings transparent (an
arcade, a doorway, a window: a matte cut-out) and lay it over the next place's photo. Push the
matte with `glide` (1 to 1.08), then dive through one opening with `leave` (to 5-7 times; the
formula of recipe 1) while the place behind counter-pulls from
1.25 to 1.0 with `reveal`. A title may sit between the place and the matte. The export captures
the matte at its largest scale, so the dive stays sharp.

**14. Cut-out wipe.** The foreground cut-out of the shot (a sail, a boat, a hand) grows past the
frame (scale 1 to 3 or more, 500-700 ms, `leave`) and crosses it, and the cut lands under it on
the beat: the object itself is the wipe, and the next shot starts moving in the same direction
(its first keyframe offset the way the object went, `reveal`).

**15. Carrier and colour flood.** One object or shape carries the film: a sun disc, a pan, a full
stop. It reappears in every shot (the same colour, the same size class), and at the act change
it grows past the frame's corners (recipe 4's disc) so its colour floods the frame and the next
shot starts on that colour. In the travel trial a gold sun disc grew out of the Positano sky
and set on the quay of the last shot.

**16. Montage burst and the breath.** Before the payoff, cut faster: shots of 4, 2, 1 and 1
beats (or 6, 4, 3, 2 eighths), each a different picture conflicting with the last in direction
or light, each cut on its beat. Then hold 0.3-0.75 s (the breath: nothing new, the camera
nearly still) and play the payoff at full speed on the next strong beat.

**17. Balance and fling.** Weight shown by motion: a heavy object drops onto a balance or a
surface (`leave` down, a 2-4 px settle with `reveal`), the light one is flung up (`reveal`, a
long tail), hangs for one beat (the hang time: a 0.3-0.4 s hold at the top, a few px of drift),
then the camera dives into it. Heavy things move slowly and land hard; light things rise and
hang.

**18. Object hop per beat.** The carrier hops from place to place, one place per beat (four hobs,
four cities, four features): an arc made of two nested groups (outer `x` with `glide`, inner
`y` up with `reveal` and down with `leave`), a 30-40 ms settle squash faked with a 2 % scale dip,
the place changing under it on the beat.

**19. Whip.** 130-300 ms: the camera group moves a frame width with `leave` and its middle
keyframe carries `blur` 12-24 px (keyframe blur is the stand-in for motion blur; it is uniform,
not directional), the cut sits at the fastest frame, and the next shot lands moving the same way
with `blur` going to 0 in about 130 ms (`reveal`). The page transition `whip-pan` does the same
in one step. A fast move anywhere else also takes a blur peak in its middle keyframe.

**20. Weight change.** On a variable font (Archivo: `wght` 100-900, `wdth` 62-125) `axis-morph`
changes the weight as the word arrives ("Light" thinning from 900 to 200 while the pan floats
up). It is an entrance only (it fades in over its first 35 %): a word already on screen cannot
change weight later except by a cross-fade between two copies.

**21. Software demo: screenshot, camera and pointer.** The screenshot (an `asset:` picture, or
a picture slot the user fills, recipe 22) fills most of the frame inside a camera group, with
an optional device frame (a dark rounded rectangle a little larger than the screen, the
screenshot inside with the same corner radius, both in the group). Each shot explains one area:
the camera pushes to it (`glide`, up to 1.5 screen px per screenshot px), then holds while the
pointer works. The pointer is a picture inside the same group (so it stays on the screen while
the camera moves) whose `src` is `ARROW_POINTER_SRC` or `HAND_POINTER_SRC` from
`@gladoffice/artboard/agent/video-motion-guide` (the SVG assets `svg-cursor-arrow` and
`svg-cursor-hand`, 96 × 128, as data URLs under the 8,192-character limit; import them in the
template's script). Its tip is at 15 % across and 8 % down (the hand's at 44 % and 7 %). One
keyframes step moves it along its path: `glide` between stops, `reveal` into each target, a
200-400 ms hold before each click, and a dip to scale 0.85 and back in 150 ms at the click. Each
click gets a ripple: a circle with an outline and no fill, centred on the tip, its keyframes
starting at `opacity` 0 (so it is invisible before its step), `opacity` 1 at 0.05 and `scale`
2.4 with `opacity` 0 at the end (`reveal`, 500-600 ms), its `at` the click's. The interface
answers on the next frame (the next screenshot or a menu shown with `time.start`), and a label
of a few words names what happened.

```json
{
  "id": "cursor", "type": "image", "x": 980, "y": 610, "width": 32, "height": 43,
  "rotation": 0, "opacity": 1, "src": "<ARROW_POINTER_SRC>", "naturalAspect": 0.75,
  "cropX": 0.5, "cropY": 0.5, "cropScale": 1, "radius": 0, "flipH": false, "flipV": false,
  "filters": {"brightness": 100, "contrast": 100, "saturate": 100, "blur": 0, "grayscale": 0, "sepia": 0, "hueRotate": 0},
  "animation": {"effect": "keyframes", "duration": 2952, "delay": 0, "trigger": "auto", "order": 3, "at": 492, "params": {"kf": "[{\"offset\":0,\"x\":0,\"y\":0,\"scale\":1,\"ease\":\"glide\"},{\"offset\":0.3,\"x\":-420,\"y\":-260,\"ease\":\"reveal\"},{\"offset\":0.42,\"x\":-440,\"y\":-270},{\"offset\":0.5,\"x\":-440,\"y\":-270,\"scale\":1},{\"offset\":0.53,\"scale\":0.85},{\"offset\":0.56,\"scale\":1,\"ease\":\"glide\"},{\"offset\":0.85,\"x\":-120,\"y\":-300,\"ease\":\"reveal\"},{\"offset\":1,\"x\":-110,\"y\":-306}]"}}
}
```

```json
{
  "id": "ripple1", "type": "shape", "x": 517, "y": 315, "width": 56, "height": 56,
  "rotation": 0, "opacity": 1, "shapeId": "circle", "fill": "transparent",
  "stroke": "#2F6BFF", "strokeWidth": 4,
  "animation": {"effect": "keyframes", "duration": 560, "delay": 0, "trigger": "auto", "order": 4, "at": 1968, "params": {"kf": "[{\"offset\":0,\"scale\":0.2,\"opacity\":0},{\"offset\":0.05,\"opacity\":1,\"ease\":\"reveal\"},{\"offset\":1,\"scale\":2.4,\"opacity\":0}]"}}
}
```

**22. The user's material.** Video templates leave room for the user's own footage,
screenshots and words. Footage is the hero: give it the frame and keep type and shapes off its
subject. Leave the clip's place as a slot: an image with `"slot": "video"` (or `"picture"`,
`"screenshot"`), a `name` for what goes in it ("Product clip") and, preferably, a sample: a
library picture of the right subject as its `src` (an empty slot, `"src": ""`, exports as a
blank panel); the editor badges it "Drop your video here" and the user's file replaces the
sample in place as a clip, keeping its effects and time (docs/spec/video.md 11, Slots;
video templates only). Make the shot work with
any clip: the motion lives around it. Around it:
- **Lower third**: a bar and a name with a role in the bottom third, inside the safe area; the
  bar wipes in from the left (keyframes `inset` from `[0, 100, 0, 0]` to `[0, 0, 0, 0]`,
  `reveal`, 400-500 ms), the words follow 120 ms later, everything leaves together in 250 ms;
  on screen 3-5 s.
- **Callout**: a ring or a short line to one part of the picture, with a label of a few words;
  one at a time.
- **Captions**: the document's caption track (video.md 10), never text boxes.
- **Picture in picture**: the second picture or clip at a quarter of the frame's width in a
  corner inside the safe area, with a corner radius and a thin border, entering in the camera's
  direction.
- **Device frame**: recipe 21.

**23. A subject that acts.** One drawn subject per film (a library icon or illustration, a
product cut-out, a group of shapes drawn as an object) with a verb in every shot: it flies,
tips, fills, pours, stacks or spins, and it carries the cuts (the same position across a cut,
or a dive into it). Travel: `x`/`y` keys across 40-70 % of the frame with `glide`, so it crosses
instead of landing, turning 8-20° on the way; a follower (a tag, its shadow, a second part)
takes the same keys 80-120 ms later and ends on an `overshoot` key.

```json
{
  "id": "rocket", "type": "group", "x": 160, "y": 640, "width": 240, "height": 240,
  "rotation": 0, "opacity": 1,
  "animation": {"effect": "keyframes", "duration": 1476, "delay": 0, "trigger": "auto", "order": 2, "at": 492, "params": {"kf": "[{\"offset\":0,\"x\":0,\"y\":0,\"rotate\":-14,\"ease\":\"glide\"},{\"offset\":0.75,\"x\":1050,\"y\":-300,\"rotate\":6,\"ease\":\"settle\"},{\"offset\":1,\"x\":1080,\"y\":-310,\"rotate\":0}]"}},
  "children": [
    {
      "id": "rocket-body", "type": "shape", "x": 60, "y": 0, "width": 120, "height": 240,
      "rotation": 0, "opacity": 1, "shapeId": "rect",
      "path": "M50 0 C80 20 90 60 85 100 L15 100 C10 60 20 20 50 0 Z", "fill": "#E1372B",
      "strokeWidth": 0
    }
  ]
}
```

**24. Text as an object.** One phrase of 1-5 words at one size until the end card; supporting
facts go into the picture as a small tag (a pill) attached to the subject and moving with it.
Vary only that phrase: `word-swap`, `text-rise`, `text-pop`, `letters-converge`. A camera rush
over one giant word (1.3-2 s) is a keyframed full-frame group.

**25. Something turns.** In at least half the shots: a tilted arrival (`rotate` −8° to 0° with
`settle`), a spinning prop (`rotate-loop`, or keyframes 0 to 360 with `linear`), a tip (a
seesaw, a lid, a tilted pan), or a 2-4° roll of the camera group. A turn is about the element's
centre; to turn about a hinge at (`px`, `py`) from the centre, add `x = px − (px cos a − py sin
a)` and `y = py − (px sin a + py cos a)` to each key, one key per 10-15° of turn, or put the
element in a group centred on the hinge and turn the group.

**26. Cross, then land.** `glide` or `linear` for streams, conveyors and flights that cross the
frame at an even speed; `settle` and `reveal` for arrivals; overshoot only where an object
lands, with `overshoot`, `spring-bouncy` or explicit keys (`scale` 0, 1.12 at 0.55, 0.97 at
0.75, 1).

**27. A living end card.** The end card may carry a headline and a subline, held at least 2 s,
but it never freezes: the subject drifts 1-2 % (`scale` 1 to 1.015 with `glide` over the hold)
or turns 1-3°, or the ground shifts, so nothing is still for more than about 1.2 s.

**28. Drawing craft for a drawn subject.** A subject drawn as SVG lines must read as a drawn
object, not a child's sketch (owner verdict on the water-cycle trial, 2026-11-15), unless a
naive or children's style is the deliberate choice. Name the illustration style first
(editorial line art, technical or isometric, naive children's, the style's own medium) and
hold it for the whole film.
- **Stroke weights:** one hierarchy, at most three weights: the silhouette heaviest, inner
  edges lighter, details and hatching lightest; the same weight for the same role everywhere.
- **Proportion and view:** draw from real proportions; one view for the film (front, side,
  or isometric at azimuth 45° and elevation 30°, a 2:1 projection); verticals stay vertical;
  every line lands on another line or ends on a real edge, none stops in mid-air.
- **Enough detail to read:** name the two or three features that make each part recognisable
  (a cloud's lobes and flat base, a mountain's ridge line and one shadow crease) and draw
  those; leave out the rest. It must still read at 240 px wide.
- **No wobbly primitives** (lumpy circles, uneven freehand curves) unless the style asks for
  them; build curves from clean arcs and smooth Béziers, round the corners deliberately.
- **One highlight:** the stroke itself carries the drawing; at most one accent colour on the
  part that acts; no fills, glows or text inside the figure unless the style has them.
- **Draw-on order:** silhouette first, then inner edges, then details; the most important
  stroke is the slowest; lines draw at an even speed (`linear`), everything else on one ease.

<!-- prettier-ignore-end -->

### Export rules

- **The page at rest is the still.** The template gallery, the editor's canvas and every
  static export (PNG, PDF, print) show each page at rest: every element where its own fields
  put it, entrances finished, no keyframe applied (motion/principles.md 1.6). Make the rest state the
  scene's key frame: an element that comes late and covers the frame (a wipe, a growing
  disc) rests small or off the frame, never over the scene.
- **`render --time` draws what the export draws:** text segments mid-rise, a count-up's
  number, strokes drawn so far, nothing before an entrance starts (motion/build-policy-and-hovers.md 9.36, video.md
  6). Use it for every motion check, and an MP4 export for the final one.
- **The MP4 export captures each layer in full and at the largest scale it reaches**
  (editors.md, Video and animated GIF export, Capture extent and scale, 2026-11-14): content
  resting off the frame comes in when a camera or its own keyframes bring it in, and zooms
  and dives stay sharp. The old rule that everything rests inside the frame is gone. A
  layer's picture is capped at 16.8 million px (4096 × 4096, at most 16,384 px a side) and a
  page's pictures at 256 MB; past the caps the largest zooms are captured softer first. A
  zoom past 1.15 times the captured scale (a deep dive) is drawn frame by frame from the
  player, which makes the export slower.
- **Off-frame content belongs to a group.** The validator warns about an element whose box
  lies wholly off the page; put wide content in a group whose box starts on the page (the
  canvas of recipe 2).
- **One grade and grain for the whole film; fast moves blur** (motion/film-post.md 11). A
  template's top-level `film` sets the look over every frame so photos and drawn shapes sit in
  one world: a light grade (`contrast` 1.05-1.15, `saturation` 0.85-1.1, `temperature`
  ±0.1-0.3), `vignette` 0.2-0.4, `grain` 0.04-0.1 (more on photo films, less on clean
  vector explainers). Motion blur is on by default in the MP4 and WebM export (shutter 180°,
  8 samples): a whip or a fast slide smears, slow moves stay crisp; give an element
  `"motionBlur": false` to keep it sharp (a ticker, UI text). `render --time` and the preview
  show the look but not the blur.
- **Exports that keep less.** HyperFrames writes text segments, count-ups and strokes drawn
  along their length at their end state; Remotion keeps opacity, position, scale and turn only
  (video.md 5 and 13). Their export notices list what is lost.

### Traps (2026-11-15)

Found by the motion craft trials. Fixed on `next` the same day (motion/bugs; docs/spec/video.md,
editors/design-animation.md): an element is hidden until its first entrance even with a
keyframes step before it; a letter-by-letter entrance on text resting off the page keeps its
off-page letters in the MP4; the last frame before a cut shows the scene at its end;
`cubic-bezier(…)` is a valid step `easing`; `render --time` draws the GladOffice fonts; the
validator reports keyframes out of offset order. What still needs care:

- **Group children are placed relative to their group.** A child at the group's own page
  position is drawn twice as far out (the "doubled sail" was this).
- **A property a keyframe list names only after its first keyframe slides from rest from
  offset 0** (CSS's rule): it does not hold. Name every animated property in the first
  keyframe; the validator warns otherwise. (The "vanishing" title and the `steps(1)` that did
  not jump were this.)
- **`design create` refuses to overwrite** without `--force` (exit 2, `output_exists`): check
  the exit code in scripts, or a re-export is the old file.

### Review: frame by frame

1. **Strips, not rest frames.** Draw each scene every 300-500 ms, plus a frame just before and
   just after every cut: `node tools/render.mjs <slug> --time 0,400,800,… --pages n` (ms on
   scene `n`'s clock; `.render/<slug>/p<n>-t<ms>.png`). Each moment takes several seconds,
   so draw one scene at a time; `gladoffice render <file.glad> --time <ms> --scale 0.25` makes
   lighter frames for a contact strip.
2. **Check against TASTE.md 15:** the shot table's lint; nothing frozen for more than 1.5 s
   outside the breath and the end hold; every cut has a cause; no two shots enter the same
   way; the type lands, then holds; exits are shorter than entrances; landings on beats; a
   strip from 0.2 s before to 0.2 s after every cut. `design check` reports motion problems
   for videos; read its findings too.
3. **Check the still:** `node tools/render.mjs <slug>` draws each page at rest, as the gallery
   shows it.
4. **Final check in the MP4.** Make the document, which renders the library music into it:
   `gladoffice design create --template <slug> --out <file.glad>`. Open it in the app, export
   it with Export › Video (MP4, 1080p, 30 fps), and look at frames of the file at the same
   moments (`ffmpeg -ss <s> -i <file.mp4> -frames:v 1 <frame.png>`). Play it once with the
   sound on.

## Fonts

Use EXACT `fontFamily` strings below (weights in parentheses). A weight between the listed
ones is fine when the family is hosted as a variable font whose weight axis covers it (its
`faces.json` gives each face's weight range: Archivo's faces cover 100–900, so 180 or 850
draw as designed); `node tools/audit.mjs` warns about any other weight (decided
2026-10-22; the earlier "editor loads 300–800" rule was older than the variable faces). Only these families are
self-hosted (`packages/fonts/hosted/manifest.json`); the validator rejects any other.
To use a new Google Fonts family, write the template, then run
`bun run --filter @gladoffice/templates fonts:fetch` and commit the new files under
`packages/fonts/hosted/`. Italics are hosted for the families whose template text is
italic (run `fonts:fetch --family <name>` after a template sets a new family in italic);
other families draw italic text as the slanted upright face. Width and other variable
axes (docs/spec/editors.md, Font width and variable axes):

- `"fontStretch": 125` (percent, 50–200; a run may set it too) widens or narrows text in
  a family hosted with a width axis, inside its range: Anek Devanagari, Anybody (50–150),
  Archivo (62–125), Bricolage Grotesque, Cabin, Fredoka, IBM Plex Sans, Instrument Sans,
  League Gothic (75–100), Martian Mono, Nunito Sans, Open Sans, Playfair, Roboto, Saira,
  Tektur. `manifest.json` lists each family's `axes`; the validator rejects a width or
  axis the family does not host.
- `"fontVariation": { "opsz": 72, "SOFT": 50 }` sets other axes: Fraunces (`opsz`, `SOFT`,
  `WONK`), Bodoni Moda, Newsreader, Playfair and Big Shoulders (`opsz`; Big Shoulders
  Display is `opsz` 72).
  Optical size is never automatic: set `opsz` to the font size in px for the display cut.
- PowerPoint keeps neither; a narrow Archivo, Barlow, PT Sans, Roboto or Saira becomes
  its hosted narrow sibling there.

Static CJK families host one regular and one bold weight; other weights render with the
nearest one. **Text in Chinese/Japanese/Korean/Arabic/Hebrew/Thai/Devanagari etc. MUST use
a font from the matching script section** — a Latin font will not render CJK. Pair fonts
deliberately: one display/serif voice + one workhorse sans per design, plus an optional
script accent. Don't use more than 3 families per template.

### Website families (2026-10-22)

Alegreya SC (400,500,700) | Alegreya Sans (400,500,700) | Anybody (100–900, width 50–150) | Archivo Narrow (400–700) | B612 (400,700) | B612 Mono (400,700) | Besley (400–900) | Bevan (400) | Cardo (400,700) | Chivo Mono (100–900) | Cormorant SC (400,500,600,700) | Cormorant Unicase (400,500,600,700) | Cutive Mono (400) | Fragment Mono (400) | League Gothic (400, width 75–100) | Michroma (400) | Sorts Mill Goudy (400) | Spline Sans (300–700) | Spline Sans Mono (300–700) | Syncopate (400,700)

### Sans-serif

Roboto (100,200,300,400,500,600,700,800,900) | Open Sans (300,400,500,600,700,800) | Inter (100,200,300,400,500,600,700,800,900) | Montserrat (100,200,300,400,500,600,700,800,900) | Poppins (300,400,500,600,700,800,900) | Lato (300,400,700,900) | Arimo (400,500,600,700) | Roboto Condensed (100,200,300,400,500,600,700,800,900) | Noto Sans (100,200,300,400,500,600,700,800,900) | Oswald (200,300,400,500,600,700) | Raleway (100,200,300,400,500,600,700,800,900) | Nunito Sans (200,300,400,500,600,700,800,900,1000) | Nunito (200,300,400,500,600,700,800,900,1000) | DM Sans (100,200,300,400,500,600,700,800,900,1000) | Rubik (300,400,500,600,700,800,900) | Archivo Black (400) | Kanit (300,400,500,600,700,800,900) | Work Sans (100,200,300,400,500,600,700,800,900) | Outfit (100,200,300,400,500,600,700,800,900) | Manrope (200,300,400,500,600,700,800) | PT Sans (400,700) | Bebas Neue (400) | Mulish (200,300,400,500,600,700,800,900,1000) | Quicksand (300,400,500,600,700) | Prompt (300,400,500,600,700,800) | Figtree (300,400,500,600,700,800,900) | Source Sans 3 (200,300,400,500,600,700,800,900) | IBM Plex Sans (100,200,300,400,500,600,700) | Barlow (400,500,600,700,800) | Bricolage Grotesque (200,300,400,500,600,700,800) | Saira (100,200,300,400,500,600,700,800,900) | Plus Jakarta Sans (200,300,400,500,600,700,800) | Karla (200,300,400,500,600,700,800) | Fira Sans (400,500,600,700) | Jost (100,200,300,400,500,600,700,800,900) | Share Tech (400) | Smooch Sans (100,200,300,400,500,600,700,800,900) | Archivo (100,200,300,400,500,600,700,800,900) | Heebo (100,200,300,400,500,600,700,800,900) | Fjalla One (400) | Libre Franklin (100,200,300,400,500,600,700,800,900) | Anton (400) | Josefin Sans (100,200,300,400,500,600,700) | Space Grotesk (300,400,500,600,700) | Barlow Condensed (300,400,500,600,700,800,900) | Public Sans (100,200,300,400,500,600,700,800,900) | Inter Tight (100,200,300,400,500,600,700,800,900) | Cairo (200,300,400,500,600,700,800,900,1000) | Assistant (200,300,400,500,600,700,800) | Schibsted Grotesk (400,500,600,700,800,900) | Cabin (400,500,600,700) | Sora (100,200,300,400,500,600,700,800) | Lexend (100,200,300,400,500,600,700,800,900) | Exo 2 (100,200,300,400,500,600,700,800,900) | Fredoka (300,400,500,600,700) | Rajdhani (400,500,600,700) | Hind Siliguri (400,500,600,700) | Hind (400,500,600,700) | Mukta (400,500,600,700,800) | Orbitron (400,500,600,700,800,900) | Geist (100,200,300,400,500,600,700,800,900) | PT Sans Narrow (400,700) | Tajawal (300,400,500,700,800,900) | Noto Sans Arabic (100,200,300,400,500,600,700,800,900) | Barlow Semi Condensed (400,500,600,700,800) | Noto Sans Thai (100,200,300,400,500,600,700,800,900) | Instrument Sans (400,500,600,700) | Chakra Petch (400,500,600,700) | Teko (300,400,500,600,700) | Almarai (300,400,700,800) | Play (400,700) | Varela Round (400) | Questrial (400) | Alumni Sans (100,200,300,400,500,600,700,800,900) | Be Vietnam Pro (300,400,500,600,700,800) | Hanken Grotesk (100,200,300,400,500,600,700,800,900) | IBM Plex Sans Arabic (400,500,600,700) | Sarabun (300,400,500,600,700) | Syne (400,500,600,700,800) | Saira Condensed (400,500,600,700,800,900) | Epilogue (100,200,300,400,500,600,700,800,900) | Noto Kufi Arabic (100,200,300,400,500,600,700,800,900) | Readex Pro (200,300,400,500,600,700) | Russo One (400) | Chivo (100,200,300,400,500,600,700,800,900) | Noto Sans Tamil (100,200,300,400,500,600,700,800,900) | Noto Sans Devanagari (100,200,300,400,500,600,700,800,900) | Tenor Sans (400) | Hind Madurai (400,500,600,700) | Commissioner (100,200,300,400,500,600,700,800,900) | Bai Jamjuree (400,500,600,700) | Alexandria (100,200,300,400,500,600,700,800,900) | Krub (400,500,600,700) | Noto Sans Bengali (100,200,300,400,500,600,700,800,900) | Mitr (400,500,600,700) | Khand (400,600,700) | El Messiri (400,500,600,700) | Sofia Sans Extra Condensed (1,100,200,300,400,500,600,700,800,900,1000) | Mada (200,300,400,500,600,700,800,900) | Hind Vadodara (400,700) | Vazirmatn (100,200,300,400,500,600,700,800,900) | Lalezar (400) | Cuprum (400,500,600,700) | Saira Semi Condensed (400,500,600,700,800) | IBM Plex Sans Thai (400,500,600,700) | Italiana (400) | Atkinson Hyperlegible Next (200,300,400,500,600,700,800) | Darker Grotesque (300,400,500,600,700,800,900) | Reem Kufi (400,500,600,700) | Pattaya (400) | Noto Sans Georgian (100,200,300,400,500,600,700,800,900) | Anek Devanagari (100,200,300,400,500,600,700,800) | Noto Sans Armenian (100,200,300,400,500,600,700,800,900) | GFS Neohellenic (400,700) | Allo (100,200,300,400,500,600,700,800,900) | Google Sans (400,500,600,700) | Google Sans Flex (1,100,200,300,400,500,600,700,800,900,1000) | TikTok Sans (300,400,500,600,700,800,900) | Firjar (100,200,300,400,500,600,700,800)

### Serif

Playfair Display (400,500,600,700,800,900) | Roboto Slab (100,200,300,400,500,600,700,800,900) | Lora (400,500,600,700) | Noto Serif (100,200,300,400,500,600,700,800,900) | PT Serif (400,700) | Libre Baskerville (400,500,600,700) | Instrument Serif (400) | Cormorant Garamond (300,400,500,600,700) | EB Garamond (400,500,600,700,800) | Bitter (100,200,300,400,500,600,700,800,900) | DM Serif Display (400) | Source Serif 4 (200,300,400,500,600,700,800,900) | Arvo (400,700) | Fraunces (100,200,300,400,500,600,700,800,900) | Cinzel (400,500,600,700,800,900) | Bodoni Moda (400,500,600,700,800,900) | Newsreader (200,300,400,500,600,700,800) | Marcellus (400) | Zilla Slab (300,400,500,600,700) | Cormorant (300,400,500,600,700) | Spectral (300,400,500,600,700) | Frank Ruhl Libre (300,400,500,600,700,800,900) | Vollkorn (400,500,600,700,800,900) | Amiri (400,700) | Literata (200,300,400,500,600,700,800,900) | Noto Nastaliq Urdu (400,500,600,700) | Bree Serif (400) | Baskervville (400,500,600,700) | DM Serif Text (400) | Prata (400) | Aleo (100,200,300,400,500,600,700,800,900) | Noto Naskh Arabic (400,500,600,700) | Crimson Pro (200,300,400,500,600,700,800,900) | Alegreya (400,500,600,700,800,900) | Rokkitt (100,200,300,400,500,600,700,800,900) | Crete Round (400) | Noticia Text (400,700) | Playfair (300,400,500,600,700,800,900) | Old Standard TT (400,700) | Martel (400,600,700,800) | Quattrocento (400,700) | Libre Bodoni (400,500,600,700) | Playfair Display SC (400,700) | Gilda Display (400) | Gelasio (400,500,600,700) | Eczar (400,500,600,700,800) | Noto Serif Bengali (100,200,300,400,500,600,700,800,900) | GFS Didot (400) | Taviraj (400,500,600,700,800) | Pridi (400,500,700) | Lateef (400,600,700) | Rozha One (400) | Trirong (400,500,600,700) | Libre Caslon Display (400) | Maitree (400,500,600,700) | Markazi Text (400,500,600,700) | Tiro Devanagari Hindi (400) | Aref Ruqaa (400,700) | Noto Serif Devanagari (100,200,300,400,500,600,700,800,900) | Noto Serif Thai (100,200,300,400,500,600,700,800,900) | Rasa (300,400,500,600,700) | Vesper Libre (400,700) | Scheherazade New (400,700) | Noto Serif Georgian (100,200,300,400,500,600,700,800,900) | Noto Serif Malayalam (100,200,300,400,500,600,700,800,900) | Noto Serif Tamil (100,200,300,400,500,600,700,800,900) | Noto Serif Armenian (100,200,300,400,500,600,700,800,900) | Noto Serif Ethiopic (100,200,300,400,500,600,700,800,900) | Geist Serif (400) | Redaction (400,700)

### Display

Black Ops One (400) | Lobster Two (400,700) | Changa One (400) | Alfa Slab One (400) | Lilita One (400) | Bungee (400) | Lobster (400) | Comfortaa (300,400,500,600,700) | Abril Fatface (400) | Luckiest Guy (400) | Press Start 2P (400) | Titan One (400) | Rowdies (300,400,700) | Righteous (400) | Libre Barcode 39 (400) | Fugaz One (400) | Creepster (400) | Special Elite (400) | Bangers (400) | Patua One (400) | Monoton (400) | Gabarito (400,500,600,700,800,900) | Oleo Script (400,700) | Baloo 2 (400,500,600,700,800) | Rammetto One (400) | Forum (400) | Oxanium (200,300,400,500,600,700,800) | Staatliches (400) | Poiret One (400) | Chango (400) | Eater (400) | Audiowide (400) | Cinzel Decorative (400,700,900) | Yeseva One (400) | Bowlby One SC (400) | Calistoga (400) | Limelight (400) | Carter One (400) | Shrikhand (400) | Squada One (400) | Caprasimo (400) | Pirata One (400) | Chewy (400) | Jersey 25 (400) | MuseoModerno (100,200,300,400,500,600,700,800,900) | UnifrakturMaguntia (400) | Tilt Warp (400) | Funnel Display (300,400,500,600,700,800) | Grandstander (100,200,300,400,500,600,700,800,900) | Yatra One (400) | Nixie One (400) | Cabin Sketch (400,700) | Coda (400,800) | Stardos Stencil (400,700) | Tektur (400,500,600,700,800,900) | Rye (400) | Big Shoulders (100,200,300,400,500,600,700,800,900) | Pixelify Sans (400,500,600,700) | Vina Sans (400) | Chonburi (400) | Baloo Thambi 2 (400,500,600,700,800) | Mountains of Christmas (400,700) | Arima (100,200,300,400,500,600,700) | MedievalSharp (400) | Geist Pixel (400)

### Handwriting / Script

Dancing Script (400,500,600,700) | Caveat (400,500,600,700) | Pacifico (400) | Shadows Into Light (400) | Kalam (400,700) | Satisfy (400) | Great Vibes (400) | Permanent Marker (400) | Yellowtail (400) | Allura (400) | Courgette (400) | Kaushan Script (400) | Berkshire Swash (400) | Patrick Hand (400) | Sacramento (400) | Tangerine (400,700) | Architects Daughter (400) | Parisienne (400) | Homemade Apple (400) | Cookie (400) | Pinyon Script (400) | Merienda (300,400,500,600,700,800,900) | Italianno (400) | Mr Dafoe (400) | Caveat Brush (400) | Bad Script (400) | Marck Script (400) | Gochi Hand (400) | Ms Madi (400) | Sofia (400) | Herr Von Muellerhoff (400) | Neucha (400) | Playpen Sans (100,200,300,400,500,600,700,800)

### Hand-drawn and playful (by script)

Use these for casual, cute, childlike and doodled designs (TASTE.md, Hand-drawn and
playful), not only for formal ones. Each script has its own choices:

- Latin: Virgil (400; Excalidraw's hand), Indie Flower, Gloria Hallelujah, Schoolbell,
  Short Stack, Coming Soon, Comic Neue (400,700), Shantell Sans (400,700), Delicious
  Handrawn, Fuzzy Bubbles (400,700), Rock Salt, Reenie Beanie, Sniglet (400,800), Chewy,
  Caveat, Kalam, Patrick Hand, Gochi Hand, Architects Daughter, Playpen Sans, Grandstander
- Cyrillic: Virgil, Pangolin, Amatic SC (400,700), Neucha, Caveat, Shantell Sans
- Greek: Virgil, Mansalva
- Hebrew: Amatic SC
- Thai: Itim, Mali (400,700), Sriracha
- Simplified Chinese: Xiaolai SC (Kose), ZCOOL KuaiLe, Zhi Mang Xing, Long Cang, Ma Shan Zheng
- Japanese: Yomogi, Zen Kurenaido, Cherry Bomb One, Hachi Maru Pop, Klee One, Xiaolai SC
- Korean: Gamja Flower, Hi Melody, Poor Story, Dongle (400,700), Gaegu, Nanum Pen Script, Jua

### Mono

Roboto Mono (100,200,300,400,500,600,700) | JetBrains Mono (100,200,300,400,500,600,700,800) | DM Mono (400,500) | IBM Plex Mono (300,400,500,600,700) | Geist Mono (100,200,300,400,500,600,700,800,900) | Space Mono (400,700) | Courier Prime (400,700) | Fira Code (300,400,500,600,700) | VT323 (400) | Share Tech Mono (400) | PT Mono (400) | Martian Mono (100,200,300,400,500,600,700,800) | Google Sans Code (300,400,500,600,700,800) | Maple Mono (100,200,300,400,500,600,700,800)

### Chinese Simplified

Noto Sans SC (100,200,300,400,500,600,700,800,900) | Noto Serif SC (200,300,400,500,600,700,800,900) | Ma Shan Zheng (400) | ZCOOL XiaoWei (400) | ZCOOL KuaiLe (400) | ZCOOL QingKe HuangYou (400) | Zhi Mang Xing (400) | Long Cang (400) | Liu Jian Mao Cao (400) | WDXL Lubrifont SC (400) | GladOffice WenKai GB (400,500) | GladOffice Joy Sans (400) | Zhuque Fangsong (400) | Resource Han Rounded CN (400,700) | Fusion Pixel 12px (400)

GladOffice WenKai GB is a kaishu hand, GladOffice Joy Sans a slanted display sans (one
oblique face), Zhuque Fangsong a fangsong serif and Resource Han Rounded CN a rounded sans.
All four draw mainland glyph forms: set Traditional Chinese in a family from the next list.
Fusion Pixel 12px is the pixel face (12 px grid) for pixel-style Chinese text; it also draws
Traditional characters, kana and Hangul.

### Chinese Traditional

Noto Sans TC (100,200,300,400,500,600,700,800,900) | Noto Serif TC (200,300,400,500,600,700,800,900) | Chiron GoRound TC (200,300,400,500,600,700,800,900) | LXGW WenKai TC (400,700) | Cactus Classical Serif (400) | Chocolate Classical Sans (400) | Huninn (400) | Iansui (400) | Chiron Hei HK (200,300,400,500,600,700,800,900) | WDXL Lubrifont TC (400) | LXGW Marker Gothic (400)

### Japanese

Noto Sans JP (100,200,300,400,500,600,700,800,900) | Noto Serif JP (200,300,400,500,600,700,800,900) | M PLUS Rounded 1c (500,700) | M PLUS 1p (400,700) | Zen Kaku Gothic New (400,700) | Zen Maru Gothic (500,700) | IBM Plex Sans JP (400,600) | Shippori Mincho (500,600) | Sawarabi Mincho (400) | Sawarabi Gothic (400) | BIZ UDPGothic (400,700) | Kosugi Maru (400) | Zen Old Mincho (500,700) | M PLUS 1 (100,200,300,400,500,600,700,800,900) | Dela Gothic One (400) | Kaisei Decol (400) | Zen Kaku Gothic Antique (400,700) | Hachi Maru Pop (400) | Shippori Mincho B1 (500,600) | Yuji Mai (400) | Murecho (100,200,300,400,500,600,700,800,900) | DotGothic16 (400) | Rampart One (400) | Klee One (400,600) | Yuji Syuku (400) | Mochiy Pop One (400)

### Korean

Noto Sans KR (100,200,300,400,500,600,700,800,900) | Nanum Gothic (400,700) | Nanum Myeongjo (400,800) | Noto Serif KR (200,300,400,500,600,700,800,900) | Gothic A1 (400,700) | Nanum Gothic Coding (400,700) | Nanum Pen Script (400) | Black Han Sans (400) | Do Hyeon (400) | Jua (400) | Nanum Brush Script (400) | Gowun Dodum (400) | Gowun Batang (400,700) | IBM Plex Sans KR (400,600) | Hahmlet (100,200,300,400,500,600,700,800,900) | Gaegu (400,700) | Bagel Fat One (400) | Song Myung (400)

### Arabic

Rubik (300,400,500,600,700,800,900) | Cairo (200,300,400,500,600,700,800,900,1000) | Tajawal (300,400,500,700,800,900) | Noto Sans Arabic (100,200,300,400,500,600,700,800,900) | Almarai (300,400,700,800) | IBM Plex Sans Arabic (400,500,600,700) | Noto Kufi Arabic (100,200,300,400,500,600,700,800,900) | Amiri (400,700) | Noto Nastaliq Urdu (400,500,600,700) | Readex Pro (200,300,400,500,600,700) | Noto Naskh Arabic (400,500,600,700) | Alexandria (100,200,300,400,500,600,700,800,900) | El Messiri (400,500,600,700) | Vazirmatn (100,200,300,400,500,600,700,800,900) | Lalezar (400) | Lateef (400,600,700) | Reem Kufi (400,500,600,700) | Markazi Text (400,500,600,700) | Aref Ruqaa (400,700) | Scheherazade New (400,700)

### Hebrew

Rubik (300,400,500,600,700,800,900) | Heebo (100,200,300,400,500,600,700,800,900) | Assistant (200,300,400,500,600,700,800) | M PLUS Rounded 1c (500,700) | Fredoka (300,400,500,600,700) | M PLUS 1p (400,700) | Varela Round (400) | Frank Ruhl Libre (300,400,500,600,700,800,900)

### Devanagari (Hindi/Marathi)

Poppins (300,400,500,600,700,800,900) | Rajdhani (400,500,600,700) | Hind (400,500,600,700) | Mukta (400,500,600,700,800) | Teko (300,400,500,600,700) | Kalam (400,700) | Noto Sans Devanagari (100,200,300,400,500,600,700,800,900) | Martel (400,600,700,800) | Baloo 2 (400,500,600,700,800) | Khand (400,600,700) | Eczar (400,500,600,700,800) | Rozha One (400) | Yatra One (400) | Tiro Devanagari Hindi (400) | Noto Serif Devanagari (100,200,300,400,500,600,700,800,900) | Anek Devanagari (100,200,300,400,500,600,700,800) | Vesper Libre (400,700)

### Thai

Kanit (300,400,500,600,700,800,900) | Prompt (300,400,500,600,700,800) | Noto Sans Thai (100,200,300,400,500,600,700,800,900) | Chakra Petch (400,500,600,700) | Sarabun (300,400,500,600,700) | Bai Jamjuree (400,500,600,700) | Krub (400,500,600,700) | Mitr (400,500,600,700) | Taviraj (400,500,600,700,800) | IBM Plex Sans Thai (400,500,600,700) | Pridi (400,500,700) | Pattaya (400) | Trirong (400,500,600,700) | Chonburi (400) | Maitree (400,500,600,700) | Noto Serif Thai (100,200,300,400,500,600,700,800,900)

### Bengali

Hind Siliguri (400,500,600,700) | Noto Sans Bengali (100,200,300,400,500,600,700,800,900) | Noto Serif Bengali (100,200,300,400,500,600,700,800,900)

### Tamil

Noto Sans Tamil (100,200,300,400,500,600,700,800,900) | Hind Madurai (400,500,600,700) | Baloo Thambi 2 (400,500,600,700,800) | Arima (100,200,300,400,500,600,700) | Noto Serif Tamil (100,200,300,400,500,600,700,800,900)

## Lines, edges and depth

TASTE.md §12 and §13 say when to use these; this is how. All were checked in the renderer
(2026-10-19).

**Curves.** A `shape` with an open `path` and a stroke draws any curve; the path's 0-100
box stretches to the element's box:

```jsonc
{
  "id": "trail",
  "type": "shape",
  "shapeId": "rect",
  "path": "M0 50 C12 0 25 0 37 50 S62 100 75 50 S95 0 100 30",
  "x": 120,
  "y": 300,
  "width": 1680,
  "height": 360,
  "rotation": 0,
  "opacity": 1,
  "fill": "transparent",
  "stroke": "#2e86ab",
  "strokeWidth": 5,
  "strokeStyle": "dashed",
  "strokeCap": "round",
}
```

- S-curve: `M0 50 C25 0 25 100 50 50 S75 0 100 50`. For a hand-drawn wobble give the curve
  (or a straight `line`) `"strokeKind": "hand-drawn"` instead of drawing the wobble into the
  path (Drawn lines below). Put the stops (circles, badges) on the curve: compute each point from the
  path and the box, don't guess.
- `dashed` with round caps reads well on curves. `dotted` on a path gives fine ticks (a
  stitch look), and `dotted` or `dash-dot` with round caps closes up into a solid line, so
  don't combine them. For a trail of big round dots, place small `circle` shapes along the
  curve (6-14 px, even spacing).

**Straight lines.** A `line` with `strokeStyle` `dotted` or `dashed` and caps `circle`,
`arrow` or `bar` makes a timeline rail or a path with a start dot and an arrowhead.

**Drawn lines.** A `line`, a connector or any shape's outline (a `rect`, `rounded-rect`,
`circle`, an open curve `path`…) takes `strokeKind`, so a sketchy, stitched, chalky or
inked line is one native element that a visual style can restyle: `hand-drawn`, `yarn`,
`stitch`, `chalk`, `woodcut`, `brush`, `crayon`. `strokeParams` tunes it, each 0-1 (all
five or none; without it the kind's defaults): `wobble` how far it wanders, `pressure`
how much the width swells, `grain` texture (rough edges, specks, yarn's twist), `taper`
narrowing at the ends (brush, woodcut, crayon), `segment` the stitch length (stitch; 0 =
one continuous thread). `strokeStyle` dashes still apply (each dash drawn in the kind);
`strokeCompound` draws each band in the kind. Drawn kinds are made for 1-12 px. The
renderer, every export and PowerPoint (as a freeform) draw them; see docs/spec/editors.md,
Drawn and compound lines.

**Realistic lines.** Sixteen more kinds look like real thread, cord and hardware lying on
the page, shaded from the one stroke colour (a darker shade, a lighter tint, a small
shadow to the bottom right, highlights): stitches `machine-stitch`, `sashiko` (hand
running stitch), `back-stitch`, `topstitch` (denim, two rows), `saddle-stitch`
(leather), `stem-stitch` (embroidery floss), `cross-stitch`, `blanket-stitch` (legs
point inside a closed outline), `darning` (a woven band); cords `jute`, `cotton-cord`,
`braid`; and `wire`, `beads`, `chain`, `zipper`. Here `strokeWidth` is the thread's or
cord's thickness (a bead's diameter, a chain link's wire): use 2-4 px for stitches,
3-6 px for ropes and beads, 2-3 px for chain, darning and zipper, which draw 5-7 times
as wide as the width. They are their own pattern: leave `strokeStyle` `solid` and give
no `strokeCompound` (the validator warns). Omit `strokeParams` unless you need to:
`segment` is the stitch, ply, bead gap, link or tooth repeat, `wobble` the hand's
irregularity, `grain` the fuzz and twist, `pressure` how far the shadow falls, `taper`
how a stitch narrows into the cloth. Pick by subject: stitches for textiles, crafts,
kids, quilting and sewing; saddle stitch for leather goods; cross stitch for folk and
samplers; jute and cotton cord for rustic, nautical, eco and bakery; beads for jewellery
and kids; chain and zipper for fashion, streetwear and industrial; wire for minimal
and craft.

```jsonc
// a wobbly pen underline
{ "id": "underline", "type": "line", "x": 140, "y": 410, "width": 520, "height": 20,
  "rotation": -1, "opacity": 1, "stroke": "#1f2a44", "strokeWidth": 4, "strokeStyle": "solid",
  "startCap": "none", "endCap": "none", "strokeKind": "hand-drawn",
  "strokeParams": { "wobble": 0.6, "pressure": 0.3, "grain": 0, "taper": 0, "segment": 0 } }
// a twisted yarn or rope border round a card
{ "id": "rope", "type": "shape", "shapeId": "rounded-rect", "x": 80, "y": 80, "width": 760,
  "height": 520, "rotation": 0, "opacity": 1, "fill": "transparent", "stroke": "#b5523b",
  "strokeWidth": 6, "strokeKind": "yarn",
  "strokeParams": { "wobble": 0.2, "pressure": 0.2, "grain": 0.5, "taper": 0, "segment": 0 } }
// a machine-stitched seam inside a label, and a jute rope round a photo
{ "id": "label-seam", "type": "shape", "shapeId": "rounded-rect", "x": 96, "y": 96, "width": 728,
  "height": 488, "rotation": 0, "opacity": 1, "fill": "transparent", "stroke": "#8c2f39",
  "strokeWidth": 3, "strokeStyle": "solid", "strokeKind": "machine-stitch" }
{ "id": "jute-frame", "type": "shape", "shapeId": "rect", "x": 60, "y": 60, "width": 800,
  "height": 560, "rotation": 0, "opacity": 1, "fill": "transparent", "stroke": "#b08a55",
  "strokeWidth": 5, "strokeStyle": "solid", "strokeKind": "jute" }
// a running-stitch seam 16-24 px inside a patch
{ "id": "seam", "type": "shape", "shapeId": "rounded-rect", "x": 116, "y": 116, "width": 688,
  "height": 448, "rotation": 0, "opacity": 1, "fill": "transparent", "stroke": "#2f6f5e",
  "strokeWidth": 4, "strokeKind": "stitch",
  "strokeParams": { "wobble": 0.2, "pressure": 0, "grain": 0, "taper": 0, "segment": 0.3 } }
// a chalk rule on a blackboard
{ "id": "chalk-rule", "type": "line", "x": 120, "y": 300, "width": 900, "height": 20,
  "rotation": 0, "opacity": 0.9, "stroke": "#f4f1e8", "strokeWidth": 6, "strokeStyle": "solid",
  "startCap": "none", "endCap": "none", "strokeKind": "chalk",
  "strokeParams": { "wobble": 0.2, "pressure": 0.3, "grain": 0.6, "taper": 0, "segment": 0 } }
// a carved woodcut frame
{ "id": "carved", "type": "shape", "shapeId": "rect", "x": 60, "y": 60, "width": 1800,
  "height": 960, "rotation": 0, "opacity": 1, "fill": "transparent", "stroke": "#14213d",
  "strokeWidth": 10, "strokeKind": "woodcut",
  "strokeParams": { "wobble": 0.3, "pressure": 0.6, "grain": 0.4, "taper": 0.6, "segment": 0 } }
// an ink brush stroke along a curve
{ "id": "ink", "type": "shape", "shapeId": "rect", "path": "M0 70 C30 10 60 100 100 30",
  "x": 200, "y": 640, "width": 900, "height": 160, "rotation": 0, "opacity": 1,
  "fill": "transparent", "stroke": "#111111", "strokeWidth": 12, "strokeKind": "brush",
  "strokeParams": { "wobble": 0.2, "pressure": 0.7, "grain": 0.2, "taper": 0.7, "segment": 0 } }
// a crayon circle round a word
{ "id": "circled", "type": "shape", "shapeId": "circle", "x": 600, "y": 180, "width": 260,
  "height": 110, "rotation": -4, "opacity": 1, "fill": "transparent", "stroke": "#c2410c",
  "strokeWidth": 5, "strokeKind": "crayon",
  "strokeParams": { "wobble": 0.3, "pressure": 0.3, "grain": 0.6, "taper": 0.3, "segment": 0 } }
```

Pick by subject: `stitch` and `yarn` for crafts, kids and textiles; `hand-drawn` and
`crayon` for casual, notes and kids; `chalk` for blackboards and menus; `brush` for
calligraphy and Asian styles; `woodcut` for prints, rustic and folk. Cross-stitch,
embroidery motifs and textured yarn pictures are still artwork (a generated or code-drawn
PNG or SVG).

**Edges and borders.** `scalloped-edge` and `wave` as a strip along an edge; a double
rule: `frame-border`/`rect` with `"strokeCompound":"dbl"`; lace, doilies, torn paper and
ornamental corners as transparent artwork.

**Gold.** No text gradient exists: set gold display text in a solid warm gold (`#c9a227`,
`#d4a017`) on a dark or deep ground, or in ink on a light ground with gold ornament. Gold
for shapes and frames is a linear gradient with a light streak:

```jsonc
"strokeGradient": { "type": "linear", "angle": 135, "stops": [
  {"color":"#ffe27a","offset":0}, {"color":"#d4a017","offset":0.5},
  {"color":"#fff4c2","offset":0.7}, {"color":"#b8860b","offset":1} ] }
```

Use it as a `fill` (a gilded `frame-border` or band) or a `strokeGradient` with
`strokeCompound` `dbl` (an engraved double frame). Rich gilded flourishes, filigree and
foil florals are artwork: a transparent PNG prompted as bright polished gold leaf.

**Light depth.**

- Lifted card or note: `shadow {x:4-8, y:8-12, blur:16-24, color:"rgba(60,40,20,0.25)"}`,
  overlapping another element by 10-30 % of its width, rotated 1-4°.
- Curling corner: a small triangle `path` `M0 0 L100 0 L0 100 Z` (or the mirror for another
  corner) in the paper colour with a light-to-shade gradient, placed over the card's corner,
  with a short shadow toward the curl (`x:-3, y:-3, blur:8`).
- Tape: a `rect` 70-120 × 22-30 px in a pale colour at 60-80 % opacity, rotated -8° to 8°,
  across a picture's corner.
- Paper-cut layers: flowers, leaves and shapes as transparent artwork with their own soft
  shadows, or two or three stacked shapes in tints of one colour, each offset 4-8 px with a
  soft shadow.
- Keep one light direction for every shadow on a page.

**Timelines.** Build each pattern of TASTE.md §13 from these parts: a rail (`line` or a
curved `path`), nodes (`circle`, `pill`, `seal` or a shaped picture) holding a number,
year or icon, labels and short notes, and arrows (`arrow-curved`, line caps) between cards.
Chevron bands are `chevron-right` (or `arrow-right`) shapes 6-12 px apart; a gradient year
band is one `pill` with a gradient fill and dividers, or adjacent `rect`s stepping through
a ramp. Mark the timeline page `"role": "timeline"` (decks).

## Fly-through (decks, videos and websites)

A fly-through puts one scene behind every slide, video scene or website section and moves
the camera from stop to stop (docs/spec/fly-through.md). Set `flyThrough` at the top level of
a deck or video template, or on a website page. Key `flyThrough.stops` by slide or video scene
id, or by the website page's section ids (`role: "section"` groups).
Check with `bun tools/fly-through-check.ts <slug>` (the reader must keep the fly-through unchanged).

- **Kinds:** `strip` (platformer: `theme`, `hero`, `items`, `assets`), `model` (a 3D model posed
  per stop: `src` a library model as `model:<id>`, `bounds`, each stop's `pose` and `motion`), `road` (billboards
  on a light-field road or a landscape: `theme`, `foreground`, each stop's `bend`, `rise`
  and `gap`), `space` (boards and objects in a 3D world with an `environment` and a camera
  `view` per stop, spec section 9), `canvas` (Prezi-like: every
  slide or section a board placed on one plane by `boards[stopId] = { x, y, rotation, scale }`
  in plane units, one unit a pixel of a 1080 px high frame; `decorations` are ordinary elements
  on the plane between the boards, each with an optional `lift`; `plane`, `card`, `depth`;
  spec section 10), `fixed` (Fixed camera: one scene in a locked frame; `objects` are ordinary
  elements in units of a 1080 px high frame, each with `states[stopId] = { x?, y?, width?,
height?, rotation?, opacity?, fill?, color? }`; the objects tween between stops as Morph
  tweens, the slides cross-fade; spec section 13). Spec section 1 has every field.
- **Fixed camera.** Key every stop where an object must stand still (a stop without a key lies
  between the keys around it). A gradient fill does not change per stop: tween opacity (a
  night sky over a day sky) and change plain `fill` colours. Text goes on the slides, not in
  the scene.
- **Canvas.** Place the boards so each move tells something (a tilted board, a smaller board
  zoomed into, a turn); keep at least half a board's height of plane between boards so the
  zoom-out shows the path. A detail board lying on a larger board must sit on an empty part
  of that slide: the larger slide's text is drawn over every card while it is in view.
  Decorations belong between the boards, rarely over them. The card
  is the slide's background (white unless `card.fill` or a board's `fill` says otherwise), so
  the slide's own text needs contrast against the card, not the plane.
- **Let the fly-through show.** A deck page with a fly-through has `"background": "transparent"` (a website
  page may keep a calm page colour: it is painted under the fly-through); section groups have no
  `background` field at all, and no full-bleed picture or band covers the fly-through. Text sits where the fly-through is calm
  (a road's dark centre band, a strip's sky above the ground line, the side of the frame the 3D
  object leaves free), with the contrast the text rules ask for; a card behind text is fine.
- **Styles.** `styles` names the artwork you drew, as everywhere; to choose one, start from the
  list for the fly-through's kind (docs/spec/fly-through.md, 6.1).
- **The move is the transition.** Pages of a deck with a fly-through have no `transition`.
- **Road landscapes (outdoor scenes, sport decks).** A road's `theme` may be a landscape
  (docs/spec/fly-through.md, 3.3, Landscapes) instead of a light field: `snow` (a ski course
  between snowy pines, blue sky, white mountains, falling snow) or `circuit` (an asphalt race
  track with kerbs, tyre walls, armco and grandstands on grass; every slide on a gantry board
  over or beside the track; start lights on the first slide that turn from red to green as the
  move to the second starts; a chequered finish at the last slide). Shape the course with each
  stop's `bend` (−1 … 1, sideways; alternate signs for left and right curves, about 0.2–0.5 for
  a clear curve) and `rise` (units, −3000 … 3000; small steps of 100–400 read as gentle
  hills; ski runs go down: negative rises from stop to stop), and `gap` (units between boards,
  2400–4500; longer gaps show more of the course in flight). `foreground: "skis"` or `"car"`
  adds a first-person view in the bottom 14 % of the frame: then keep every slide's content
  above that margin (the fly-through is always behind the slide's elements, so content there would
  hide the skis or the car, not the other way round). With `circuit`, keep the top 20 % of the
  first slide free (the start lights sit there) and the top 10 % of the last (the chequered
  banner). The landscapes are bright: put text on a
  card or panel (a rounded rectangle at 85–95 % opacity) rather than straight on the scene, and
  keep one generic racing look: never a real series', circuit's or team's name, logo or livery.
  Review the stops and the flight (`--fly-through-t 0.02,0.3,0.5,1.5`): the lights must be red at
  0.02 and green from 0.05, the props must stand on the ground and pass the camera, the course
  must run under the boards.
- **Review the moves too:** `node tools/render.mjs <slug>` shows each page at its stop;
  `node tools/render.mjs <slug> --fly-through-t 0.5,1.5,2.5` draws frames between stops (a website:
  add `--pages n`). Look at both.

## Recipes & common gotchas (learned from real authoring)

- **Overflow — the hard limit vs the comfort margin.** The validator only fails when
  `estWidth > width × 1.45`, i.e. the true minimum box width is `≈ 0.43 × fontSize × charCount` (latin)
  or `≈ 0.69 × fontSize × charCount` (CJK). The `0.65×`/`1.05×` figures in the text section are a
  _comfort margin_ that also leaves room for the font's real metrics — prefer them, but if you're tight,
  the 1.45 slack is your real ceiling. Always size against the LONGEST line (count spaces).
- **Labels beside a value.** A label next to the figure it names (a `stat-label` or `label` beside or under a
  `stat`) is at least 28 px scaled to the page (28 × min(width, height) / 1080), and the value is at least
  1.4× the label. Labels of one style on a page (font, size, weight, colour) are one set and share one size:
  never grow one card's label and leave its neighbours. Websites and mobile apps use the Web type scale:
  a label beside a value is at least 14 px on a website and 13 px in an app (CSS px, never scaled to
  the page), the value 1.4× it; `node tools/label-sizes.mjs scan --category website,mobile-app` counts
  the sets, and `apply --web` (then `tools/settle-geometry.mjs --write` for a website) writes them once the
  owner approves; the validator does not warn about them yet. Acceptance (`scripts/label-sizes-core.test.mjs`):
  `websites and mobile apps use the web scale: 14 and 13 px, whatever the page size`.
  A text with the role `label` or `stat-label` pairs with any larger short number beside it; any other
  small text only with one 1.8× its size. `node tools/label-sizes.mjs floor --out DIR [--ids <id>]` raises
  each set to the floor and its values (with every value of their style on the page) to 1.4× it, draws the
  page before and after, and puts back every set whose page then shows a new overlap, overflow, wrap or
  break inside a number or word, or comes closer than half its font size to a neighbour; boxes are never
  moved or resized beyond the grown text. A set whose translation then no longer fits
  (`tools/translations.mjs check`) is put back too (`floor --put-back FILE`, run on the templates as they
  were). The validator prints `label-size` as a warning for every set under the floor
  (`scripts/label-sizes-core.mjs`, `labelSizeNotes`) unless `tools/accepted-label-sizes.json` lists it
  (template, page, label size and style, reason); `floor` keeps that list, adds the sets it puts back and
  drops the ones it raises, so it only shrinks. Acceptance (`scripts/label-sizes-core.test.mjs`): `the
validator warns about a small label beside its value unless the accepted list names it`, `the floor pass:
labels at the floor, values at 1.4 times it, one cluster per shared value style`, `a set that fits only
under the floor is B: apply never leaves a label under 28 px`.
- **Negative letterSpacing is valid and helps.** Big display lines look better at `-0.02`, and because
  the estimate scales by `(1 + letterSpacing)`, negative tracking also _relaxes_ the overflow check.
  Never give script/handwriting fonts positive tracking.
- **Hairline frame:** `frame-border` (or `rect`) with `"fill":"transparent"`, `"stroke":"#…"`,
  `"strokeWidth":2`. `transparent` is a legal color; `stroke` is required only when `strokeWidth > 0`.
- **Vertical divider line:** a `line` segment always runs horizontally through its box center, length =
  box `width`. To make it vertical, keep it wide and short, then `"rotation":90`. E.g. a 600px-tall rule:
  `{"type":"line","x":...,"y":...,"width":600,"height":2,"rotation":90,...}` — the box is 600 wide / 2 tall,
  rotated 90° renders as a 600px-tall vertical line centered on (x+300, y+1).
- **Calendar / date grid recipe.** Pick a left margin `L`, top `T`, column pitch `cw` (= usable width / 7)
  and row pitch `ch`. Day-of-week column index `col = (weekday)` where Sun=0…Sat=6; row increments each
  Sunday. Cell for day `d` whose weekday is `wd`, in week `row`: `x = L + col*cw`, `y = T + row*ch`.
  The first row's `col` = weekday of the 1st. Build 7 weekday headers, then one small text per day number
  (top-left of each cell), optional thin `line` rules between rows. A `group` of identical cells works but
  flat text+lines is simpler and validates the same. Compute weekday offsets correctly for the real month.
- **Long single-column formats (email, infographic, story, mobile-app, mobile-video):** stack everything
  in one centered column with generous vertical rhythm; 8–20 elements is typical. Keep content within ~6%
  side margins.

## Design quality bar (what "beautiful" means here)

1. **Composition**: clear visual hierarchy — one dominant focal element, supporting tier,
   fine print. Use a consistent margin system (e.g. 6–8% of page width) and align to it.
   Whitespace is a feature; don't fill every corner.
2. **Color**: commit to a palette (the `palette` field = the truth). 60/30/10 split beats
   rainbow soup. Check text contrast against its actual backdrop (light text needs dark ground).
3. **Type**: scale jumps of ≥1.5× between hierarchy levels. Tracking: wide (+0.2 to +0.45em)
   for small caps kickers/labels, tight (−0.02) for huge display lines. Never letterspace script fonts.
4. **Effects toolkit** (build them from primitives):
   - _Neon glow_: bright text + `shadow {x:0,y:0,blur:18-40,color:same hue rgba}` on dark bg
   - _Glassmorphism_: rounded-rect filled `rgba(255,255,255,0.12)`, 1px `rgba(255,255,255,0.35)` stroke, over a vivid gradient
   - _Long shadow / 3D_: duplicate shape/text offset by 6–14px in a darker tone, layered beneath
   - _Duotone photo_: image frame + a semi-transparent colored shape overlaid (opacity .35–.6)
   - _Halftone/retro burst_: burst-12/burst-16/rings at low opacity
   - _Sticker text_: text with `strokeColor` white + `strokeWidth` 8–14 + soft shadow
   - _Pattern fields_: 6–14 repeated small shapes (dots, stars, waves) at low opacity — vary size/rotation
   - _Paper/print feel_: cream bg (#faf6ee-ish), thin rules, generous serif type, hairline frame-border
5. **Authenticity for regional styles**: real motifs, palettes and (where the brief says so)
   native-language copy — e.g. guochao red-gold-cyan with kaishu-feel fonts, Japanese yohaku (empty space) restraint,
   Mexican papel-picado palette, Swiss grid with Helvetica-like neogrotesque, Memphis confetti
   geometry. Use the script-matched fonts. Avoid cliché mashups.
6. **Content**: realistic fictional copy — invented brands, venues, names, dates in 2026,
   plausible addresses/URLs/handles. NEVER lorem ipsum, NEVER real brands/celebrities.
7. **Density**: a page needs ≥2 elements to validate, but a premium template typically has
   8–25 (decor + structure + type). Multi-page: presentations 4–8 pages (up to 11 with several layouts for one role), brochures exactly 2
   (outside/inside of one sheet), each with its `fold` (../../docs/spec/leaflets.md, Templates), so
   the editor shows the panels and prints the fold marks; docs/menus may use 1–2.

## Translating

Template text is translated into English, French, Simplified Chinese, Spanish, Japanese
and Korean (Traditional Chinese is generated from Simplified Chinese); docs/spec/template-semantics.md, Translations. Translations
live in `translations/<lang>/<id>.json`, never in the template. Only delegated models
translate (AGENTS.md). The flow, from `packages/templates/`:

```bash
node tools/translations.mjs extract --batch 3/40 --lang fr --out /tmp/tr/fr-3   # job files
# a translator adds "translation" to every item of every job file
node tools/translations.mjs apply /tmp/tr/fr-3                                  # writes translations/fr/
node tools/translations.mjs check --batch 3/40 --lang fr --fix-sizes            # render, shrink, report
node scripts/build-index.mjs                                                    # once, at the end
```

A job file (`<id>.<lang>.json`) has the template's `name`, `category`, `sourceLang`,
`targetLang` and `items`: `{ key, text, role?, boxWidth, boxHeight, fontSize, lines,
maxChars }`; where the template has no name in the target language (Spanish, Japanese,
Korean), a last item with key `name` holds the template's name. The translator adds
`"translation": "…"` to each item and changes nothing else. Rules for translators:

- Translate the meaning for a reader of a printed or on-screen design: natural,
  idiomatic, short. This is design copy (headlines, labels, buttons), not prose to
  render word for word. French uses French typography (« », a non-breaking space before
  `: ; ! ?`); Chinese uses full-width punctuation (，。：！？“”) and Simplified characters;
  Spanish opens questions and exclamations with ¿ ¡ and quotes with « », titles in
  sentence case; Japanese uses full-width punctuation (、。！？：) and 「」; Korean puts
  spaces between words, with half-width punctuation and “”. Chinese and Japanese put no
  space between their characters and Latin letters or digits.
- Fit the box: `maxChars` is a rough capacity of the box in the target language;
  `lines` is how many lines it holds. Stay within it. Chinese and Japanese are usually
  about half as many characters as English, Korean about 0.6; French and Spanish about
  15–30% longer, so choose shorter words.
- Keep `\n` line breaks where the design breaks a title into lines (same number of
  lines, or fewer); a paragraph may wrap freely, so drop breaks that only wrapped it.
- Keep as they are: names of people, brands, venues and products, e-mail and web
  addresses, phone numbers, `{{placeholders}}`, prices, numbers and symbols. A name in a
  script the target's readers do not read is written the way they write it: romanized
  for English, French and Spanish (a Japanese or Korean name becomes Naoki Kobayashi, Kim
  Do-hyun); for Chinese, a Japanese name keeps its kanji and a Korean or other name takes
  its usual Chinese form, or is romanized when it has none. Japanese keeps a Chinese
  name's kanji (in Japanese forms) and writes a Korean one in katakana; Korean writes
  Chinese and Japanese names in hangul by their own reading. Japanese and Korean keep
  names in Latin letters as they are; other scripts are romanized. `apply` rejects kana
  or hangul in a Chinese translation, hangul in a Japanese one, kana or Chinese
  characters in a Korean one, and CJK characters in an English, French or Spanish one.
  Adapt dates
  and times to the target language's usual form only when it fits.
- Capitals: if the source is in capitals, write the translation in capitals (Latin
  targets); Chinese, Japanese and Korean have none.
- A text that should not change (a brand name) gets its source text as translation.
- A template written in Arabic, Hebrew, Japanese or Korean is translated from its own
  language; the original layout stays (right-aligned text stays right-aligned).

`apply` checks every item (translated, placeholders kept, the target script present),
keeps earlier `sizes` for texts that did not change and adds `fonts` where the family
cannot draw the translation. `check` compares absolute-layout pages with their original
text boxes in the editor's renderer. Auto-layout website and app pages are checked in
their actual HTML export at 1280, 768 and 390 px: no horizontal overflow, clipped text
or text outside the viewport. Their text may grow taller than the source.
Shorten or reflow failing copy first, preserving meaning, names and placeholders
(edit the job, `apply`, `check` again). Only then use `--fix-sizes` to reduce overflowing
text down to 70%; height growth alone never shrinks auto-layout text. Remaining export
problems are reported for repair.
Traditional Chinese is generated, so `check --lang zh-TW --fix-sizes` stores only its own
sizes, in `translations/zh-TW/<id>.json`. Run at most two `check` processes at once.

**Stale translations.** `apply` records in each file the hash of the source of every
item (`source`), so fixing a template's text later marks exactly the translations it
outdates. `node scripts/validate.mjs` warns with a count per language; then:

```bash
node tools/translations.mjs stale [ids…] [--lang fr] [--json]                     # list them
node tools/translations.mjs extract --stale --lang fr --out /tmp/tr/fr-stale      # jobs of the stale items
# or, for Codex shards: node tools/delivery/jobs.mjs prepare tr --stale --tag s001 [--ids <file>]
node tools/translations.mjs apply /tmp/tr/fr-stale                                # merged into the files
```

A stale job has `"mode": "stale"`; each item says why (`stale`: `changed` or `new`) and,
for a changed text, holds the stored translation as `previous` (context only: translate
`text`). A `tags` item has one tag per line: translate each line and keep one tag per line.

The name, description and tags in a template's own `i18n` (French and Chinese in every
template, other languages in some) record their source too, in the entry
(`"source": {"name":"…","description":"…","tags":"…"}`, last, one line). Their stale items
are `i18n.name`, `i18n.description` and `i18n.tags`; `apply` writes them into the
template's `i18n` and changes nothing else in the file. A tool or a person that changes an
`i18n` value sets its hash in `source` (or leaves it stale); the builds leave the hashes
out of the template files they serve.

## Derived fields

`src/catalog/<category>.json` and `src/search/<category>.json` are generated by
`scripts/build-index.mjs`; `src/index.json` is only the global id/category summary.
These fields are **derived** from the
template content — never write them in a template file:

| field       | meaning                                                         |
| ----------- | --------------------------------------------------------------- |
| `lang`      | language the on-canvas copy is written in (detected)            |
| `pageCount` | number of pages                                                 |
| `photos`    | empty photo frames (`"src": ""`) the user is expected to fill   |
| `images`    | image elements that already carry artwork (`asset:` or `data:`) |
| `scroll`    | some pages are taller than the first screen (long web pages)    |

Search data is derived too: `build-index.mjs` writes `src/search/<category>.json`
(descriptions, i18n tags, on-canvas text excerpts, facet keywords and relevant lexicon
concepts). Commit that JSON. The template-site build reads it and the category catalogue,
then writes `search/<category>.idx` and `.cjk` into its output directory. A checkout
searches the text directly (docs/spec/editors/design.md, Templates › search index › Prebuilt).
The multilingual concept lexicon
lives in `lexicon/<lang>.json` (concepts from `scripts/lexicon-concepts.mjs`; English
synonyms of a concept in `lexicon/en.json`, which needs no coverage); after editing
it run `node scripts/build-lexicon.mjs` to regenerate the category search files. A concept is an
English tag that templates share: one already in `lexicon/concepts.json` stays while at least two
templates carry it, a new one needs at least three, which avoids growing the lexicon with
one-off tag pairs. A search tag of a typical picture (IMAGES.md §11a) is a concept too, once every
language of the lexicon has terms for it; so is every tag listed in `lexicon/sources/library-concepts.json`
(the tags of the SVG, sound, model and music libraries, written by the import of a library lexicon
job; docs/spec/libraries.md, 9). The generated files keep a concept whose English words
occur in the catalogue or in the image library's keywords (the picture search shares them), and every library tag
of `lexicon/sources/library-concepts.json`. Generation hashes folded terms into numbered files
(`search/lexicon.<lang>.<n>.json`) and doubles each language's bucket count until every
file is below 128 KiB Brotli. `src/lexicon-shards.json` records the counts; queries load
only the buckets their terms need. Never raise the ceiling to fit more concepts.

## Pre-flight checklist (run mentally before validating)

- [ ] id = filename, category valid and its size allowed, ≥3 tags, palette ≥2 hex colors listing every colour used, i18n.zh + i18n.fr complete
- [ ] every text box passes the overflow rules above (the longest word; fixed boxes' height)
- [ ] every fontFamily is in the list, weight shipped, script matches the text language
- [ ] every shapeId is in the list; gradients have type+angle+≥2 stops; colors hex/rgba only
- [ ] image elements: src "", cropX/cropY/cropScale, radius, flipH/flipV, full filters object
- [ ] z-order sane (decor below, text on top), nothing important within 4% of page edge
- [ ] roles: content elements and deck/site/app pages have their role (§Roles), checked with
      `node tools/render.mjs <slug> --roles`
- [ ] `node scripts/validate.mjs <your-slugs>` → `✓ … valid`
- [ ] videos: `node tools/render.mjs <slug> --time …` at a few moments of each scene; open every frame
- [ ] `node tools/render.mjs <slug>` and **open every PNG** in `.render/<slug>/`; `measure.json` is empty
      or every entry is confirmed harmless (where Chromium cannot start, set
      `GLADOFFICE_RENDER_BROWSER=firefox` or `webkit`)
- [ ] `styles` holds 1-3 picker styles from `styles/styles.json` and `looks` 0-2 looks from
      `looks/looks.json`; shaped pictures, hand-drawn type and doodles as TASTE.md §11 asks
- [ ] videos: `motions` holds 0-2 kinds from `motions/motions.json` that carry the film
- [ ] `uses` holds 0-3 use cases from `uses/uses.json` (what the template is for; `[]` if none)
- [ ] `node tools/audit.mjs <slug>` → every warning fixed
- [ ] new templates use at least 1 `asset:` image; presentation, website and mobile-app templates at least 2
- [ ] websites: 1440 wide, every page named and 2400–4500 tall, the same nav/footer on every page,
      nav links reach every page and every page links home; apps: named screens, tab bar links
