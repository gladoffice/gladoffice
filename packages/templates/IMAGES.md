# Template Artwork Guide

How to give a template real images: where they come from, how to make them beautiful, and the
rules the validator enforces. Read [AUTHORING.md](AUTHORING.md) first for the template schema.
Commands below run from `packages/templates/`.

## 1. Why images matter

A gallery is judged at thumbnail size, in half a second. A layout with a striking image reads as
_finished_; the same layout with grey placeholder frames reads as a wireframe. Images are also where a
template gets its personality: the material world of its subject — salt marsh at dawn, glazed
porcelain, hand-dyed alpaca yarn — is what makes it feel made for someone.

Every image element carries **artwork shipped with the template**, `"src": "asset:<file>"`,
stored once in `assets/img/` (or a small data URL, section 14); the user replaces it with their
own picture (their product, their face).

### No empty frames

A template never ships an empty picture frame (`"src": ""`): the editor draws it as a
checkerboard, and a gallery card with one reads as unfinished (owner decision, 2026-11-10; the
design guide's rule, docs/spec/ai.md, No empty picture frames). `scripts/validate.mjs` rejects
one. Fill the frame with a library picture of the template's subject and style (the picture
library, `picture_search`), cropped to the frame; a QR frame gets a generated QR code
(`generated.kind: "qr"`); where the design means a shape (a badge, a coloured block), make it
that shape. The one intended-empty exception is a video template's slot for the user's own
material (`"slot"` with a `name`, best with a sample picture as its `src`; docs/spec/video.md
11, Slots); otherwise a user who wants an
empty frame makes one in the editor. The rule is the template validator's only (`validateTemplate`): a saved design
(`validateDocument`, the design agent's and `gladoffice design check`'s verdict) may hold an empty
frame, which the design critic reports as a defect (docs/spec/ai.md, No empty picture frames).
Acceptance: `a template with an empty picture frame fails validation`
(`src/assets-validate.test.ts`); `a design document may hold an empty picture frame`
(`src/assets-validate.test.ts`).

Since every frame holds a picture, no template text asks the maker to add or replace photos or
calls a frame empty or a placeholder ("Replace these frames with your team's portraits", "Two
empty photo slots", and the same in the other languages templates are written in): write what
the page shows instead, a caption, a role line or a sentence of the page. `validateTemplate` rejects such texts with a pattern list in the
catalogue's languages (`PHOTO_HINTS`, `scripts/validate-rules.mjs`); page content about photos
(a photo exhibition, a FAQ, a picture frame as an object) and an app's own button (role `cta`,
"Add a photo") pass. Acceptance: `a template text that asks the maker to add or replace photos
fails validation`; `page content about photos and an app button to add one pass`
(`src/assets-validate.test.ts`).

## 2. Pick a source (decision tree)

Work down this list and take the first that applies:

1. **You can generate images natively** (your harness gives you an image-generation tool). Generate,
   save the result as PNG/JPG/WebP, then register it:
   ```bash
   node tools/images/import.mjs out.png --name tidal-marsh-dawn --kind photo \
     --generator "<tool / model name>" --prompt "<the exact prompt you used>" --author "<your model>"
   ```
2. **An image API key is set** — `OPENAI_API_KEY`, `GEMINI_API_KEY` or `FAL_KEY`:
   ```bash
   node tools/images/gen.mjs --provider openai|google|fal --prompt "<prompt>" \
     --name tidal-marsh-dawn --kind photo --author "<your model>" [--size 1536x1024] [--model <id>]
   ```
   The model can also come from `GLADOFFICE_IMAGE_MODEL`. Raw responses are cached in `.cache/images/`, so a
   crash after generation costs nothing: re-run the same command.
3. **Neither** — draw it in code. This always works:
   ```bash
   node tools/images/art.mjs art/marsh.html --name tidal-marsh-dawn --size 1600x1000 \
     --kind illustration --author "<your model>" [--keep-svg] [--description "…"]
   ```
   Sources are HTML (canvas / SVG / CSS, drawn at the `--size` viewport) or a standalone SVG. The source
   is copied to `assets/src/` so the image stays reproducible and editable. `--keep-svg` ships an SVG
   source as SVG (crisp at any size); otherwise everything becomes WebP.

All three tools refuse to overwrite an existing asset name unless you pass `--force`, convert to WebP
within the size budget, measure the file, and write its provenance into `assets/manifest.json`.
They name new pictures `img2-…` for the open site (`NEW_PICTURE_SITE`), and CI runs
`bun run check:picture-sites` from the repository root to catch new names on closed sites.

## 3. Art-direction checklist

Write these six lines down **before** generating each image (put them in the prompt, or in the
comment at the top of a code-art source):

1. **Subject** — something from the subject's own material world, specific and concrete
   ("cordgrass and tidal channels seen from 40 m up", not "nature").
2. **Composition** — where the **negative space for text** is (state the side: "empty sky across the
   top third", "calm water on the left half"), the camera angle, the focal point.
3. **Light & time** — "low winter sun from the right, long shadows", "overcast north light".
4. **Palette** — taken from the template's `palette`; name the 3–4 colours.
5. **Texture & medium** — photograph on 6×7 film, risograph two-colour print, gouache, paper cut,
   macro photograph, isometric illustration…
6. **Mood** — one or two words.

**Brief conventions** (every artwork brief, ours or one sent to Dot in a package prompt):

- **A picture sent as a style reference**: the brief says "take only the style, not the subject,
  pose, composition or text". The reference lends medium, line, palette and texture; the
  subject and the layout come from the brief's own six lines.
- **Photo to drawing** (a photograph redrawn as an illustration, a line drawing or a cut-out
  drawing): "redraw from scratch, don't add texture onto the photo". A filtered or textured
  photo is rejected in review.
- **Cover and hero art**: design the visual metaphor first. Write in one line what the picture
  stands for and the object or scene that carries it ("a paper boat made from the annual report"
  for a first-year review), then the six lines; a cover that only shows the subject's kind (a
  laptop for a tech deck) goes back.

## 4. Make it stunning, not stock

- **One visual language per template.** All images in a template share light, medium and colour
  grade, so the pages feel like one publication. Mixed sources (a photo here, a flat vector there)
  need a deliberate reason.
- **At least one signature image** with a bold composition: extreme top-down or worm's-eye view, vast
  negative space, macro texture filling the frame, a cutaway / cross-section, an isometric diorama.
- **Let image and layout talk.** Align the horizon to the title baseline; let a diagonal in the image
  lead into the headline; crop so the subject's gaze or motion points at the copy.
- **Specific beats generic.** "Jingdezhen qingbai bowl, translucent blue-white glaze pooling in the
  foot ring" beats "beautiful ceramic".

## 5. Hard rules

- **No text inside images.** Every word belongs in an editable text element.
- No real brands, logos, identifiable real people or celebrities; no imitation of a named living
  artist's style.
- No sexual or violent content.
- Raster images (webp/png/jpg) ≤ **400 000 bytes**, longest side ≤ **2400 px**.
- SVG ≤ **200 000 bytes**, with no `<script>`, no `on*=` event attributes, no `<foreignObject>`, and
  no `href` other than `#fragment` or `data:` URLs.
- All assets referenced by one template (each file counted once) ≤ **1 500 000 bytes**.
- Always reference images as `"src": "asset:<file>"` — never inline base64 into the template (it
  blows up the context of every agent that reads the file, and diffs become unreadable). The same
  holds for a page's `backgroundImage.src` and a shape's `fillImage.src` (picture and texture
  fills). The validator rejects a data URL of **8 192** characters or more in any of them; a
  smaller one (an icon, a small tile) may stay (section 14). `http(s)` and relative URLs are rejected.
- Asset names match `^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$` and are unique across the catalog; one
  asset may be reused by several templates.

## 6. Anti-clichés (regenerate if you see these)

- Glowing blue-purple "tech" gradients, floating brains, circuit boards, holographic interfaces.
- Smiling-business-people handshakes and other stock-photo poses.
- Over-cooked HDR, plastic 3D mascots, meaningless bokeh dots.
- AI tells: six fingers, melted details, nonsense lettering, symmetric faces with dead eyes.

## 7. Code-art techniques

Code art can be gorgeous when it commits to a medium:

- **Grain**: SVG `feTurbulence` + `feColorMatrix` overlay at low opacity for paper or film grain.
- **Light**: stacked radial gradients for glows, haze and vignettes.
- **Isometric** objects and dioramas; **cut paper** stacks with soft drop shadows.
- **Print**: halftone dots, risograph two-colour overprint with slight misregistration.
- **Maps**: contour lines and terrain bands; herbarium-style botanical line drawings.
- **Generative pattern**: Truchet tiles, flow fields, Voronoi cells, woven textiles.
- **Seeded randomness only** (e.g. a small mulberry32 PRNG) so re-rendering gives the same image.
- An HTML source must set `window.__artReady = true` when it has finished drawing (after fonts and
  any async work); `art.mjs` waits for it.

## 8. Using images in a layout

- Set `naturalAspect` = asset `width / height` (from the manifest) on every artwork element, or the
  image is stretched to the frame. `cropX` / `cropY` (0 = left/top edge, 1 = right/bottom edge) pick
  the focal point; `cropScale` ≥ 1 zooms in. The image always covers its frame.
- Text over an image needs contrast: place it on the image's own dark/quiet area, or put a
  semi-transparent colour block (opacity .35–.7) behind it.
- Use `filters` to grade a whole template consistently (e.g. every image `saturate: 85`, `contrast: 105`).
- Corners are a design decision: choose `radius` (or `"circle"`) to match the template's shape language.
- Where the user obviously brings their own picture (team portraits, product shots), still ship a
  fitting library picture; never an empty frame (No empty frames).

## 9. Provenance

`assets/manifest.json` records every file in `assets/img/`:

| field                        | meaning                                                                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`                       | `photo` · `illustration` · `texture` · `pattern` · `graphic`                                                                                                        |
| `method`                     | `native` (agent's own image tool) · `api` (`gen.mjs`) · `code` (`art.mjs`) · `cutout` (`cutout.mjs`, section 13) · `extracted` (`extract-embedded.mjs`, section 14) |
| `extractedFrom`              | an extracted picture's first template (its id) — required for `extracted`                                                                                           |
| `derivedFrom`                | a cut-out's original picture (its asset name) — required for `cutout`                                                                                               |
| `cutoutBox`                  | a cut-out's `{x, y, width, height}`: the part of the original it keeps, in the original's pixels                                                                    |
| `generator`                  | tool/model, e.g. `openai:gpt-image-2.5-sunburst`, `code-art (html) rendered in Chromium`                                                                            |
| `prompt`                     | exact prompt — required for `native` and `api`; a cut-out keeps its original's                                                                                      |
| `source`                     | code source path relative to `assets/`, e.g. `src/tidal-marsh-dawn.html` — required for `code`                                                                      |
| `author`                     | the model that made the image                                                                                                                                       |
| `license`                    | `CC0-1.0`                                                                                                                                                           |
| `createdAt`                  | `YYYY-MM-DD`                                                                                                                                                        |
| `width` · `height` · `bytes` | measured by the tools; the validator re-checks them                                                                                                                 |
| `description`                | optional alt-text style description                                                                                                                                 |
| `medium`                     | optional: how the picture is made, one of the 13 medium ids of section 12 (`medium`); import tools keep a sidecar's `medium`                                        |
| `pixelated`                  | optional, `true` only: a pixel picture drawn nearest-neighbour at any size (section 11c); only on a `.png` of medium `pixel-art`                                    |

The tools fill this in — don't edit sizes by hand. Never pass off a copyrighted image as generated;
only CC0 or self-generated images go into the store. API keys are never written to the manifest or logs.
The image library adds fields to the style pictures' records (section 11) and keeps its
own record for every picture in `assets/library.json` (section 12).

## 10. Shaping existing pictures (retrofit)

`tools/images/shape-pictures.mjs` cuts a share of the catalogue's plain rectangular pictures to a
shape (AUTHORING.md, shaped pictures; TASTE.md §11). The rules live in `shape-pictures-core.mjs`.

- **Candidates** (conservative): an artwork picture (`role` `picture`, a raster `photo` or
  `illustration` asset without transparency), box aspect 3:4 to 4:3, under 45 % of the page,
  touching no page edge, under no text, not one of 3+ same-size pictures, not in a
  `collection`, not paired with a same-height block or in a row with another picture (empty
  frames too), not framed by a shape, not rotated, not already shaped, not in a template on
  the tool's exclusion list (`EXCLUDED_TEMPLATES`). Artwork whose prompt shows text-like content (maps, signage) or
  draws its own edge (a window frame, a wreath, a vignette) is left alone. Logos, infographics,
  photo collages, YouTube thumbnails, banners, website heroes and galleries (and anything on a
  website's first screen) and app pictures wider than half the screen stay rectangles.
- **Shape**: the template's mood (`styles`, `looks`, `tags`, name, category) picks a family: playful
  (blobs, cloud, seal, heart, star), organic (blobs, leaf, droplet) or elegant (circle, arch,
  pill, squircle). A hash of the template id picks a set of related shapes; the element id picks
  within it. Stretch-sensitive shapes need a near-square box; otherwise an arch (tall) or a pill
  (wide). Leaf, droplet, heart and star are for small accents only (under 12 % of the screen);
  a larger picture takes the next set of the family. Figures never get a heart, star, seal,
  cloud, leaf or droplet; photos never a heart or a star.
- **Ring**: a thin border in the palette colour that stands out from the ground behind the
  picture, else white (`--border auto|palette|white|none`). Pictures with a border keep theirs.

```
node tools/images/shape-pictures.mjs --dry-run [--ratio 0.5] [--ids a,b]   # statistics
node tools/images/shape-pictures.mjs --sample 24 --out /tmp/shapes [--ids a,b] [--ratio 1]
node tools/images/shape-pictures.mjs --write --ids a,b [--ratio 0.5]     # --all for every template
```

`--ratio` picks that share of the candidates in every category, one picture per page before a
second. `--write` edits only the shaped pictures' keys in each file's text, so the rest of the
file keeps its formatting. `--sample` writes shaped copies and `samples.json` (ids, shapes, boxes) for rendering;
render a copy with `withRenderPage` and `inlineAssetsForRender` from `tools/lib/browser.mjs`.
Render and look at what `--write` changed before committing it.

## 11. Style pictures (image library)

The image library (`docs/spec/stylepick.md`, Image library) ranks every template picture
by how well its subject and style match a slot. Besides the template pictures it holds the
**style pictures**: for every visual style a still life (`still`) and a landscape (`scene`),
and for the styles that draw people a reader by a window (`person`), all 1200×800, made in
byeskills (Codex and Dot) and reviewed one by one there. 2,549 were imported on 2026-10-20:
1,085 still, 1,085 scene, 379 person. Dot's STYLES14-P added 30 on 2026-12-02 for the
thirteen new styles, on `img2` (13 still, 13 scene, 4 person), and Dot's STYLES8P 19 on 2026-12-30
for the eight styles of that day, on `img2` too (8 still, 8 scene, 3 person; 2,659 stimuli rows
in all).

- **Files**: `assets/img/<style>--<theme>.webp`, the name the style picker uses
  (`<style>--<theme>`, with `.webp` for `pictureUrl`); no `img<N>-` prefix, so they are on
  `img0`. A stimuli row with `site` N (every style picture imported since 2026-11-22) is
  `assets/img/img<N>-<style>--<theme>.webp` on picture site N instead
  (`stylePictureFile`, `@gladoffice/stylepick/picker/pictures`; `docs/spec/architecture.md`,
  Pictures site → `img2`). Each has a 600×400 thumbnail of the same name in `assets/img/thumb/`
  (`pictureUrl(name, { thumb: true })`; `docs/spec/architecture.md`, Pictures site). The two
  drawn in code keep their SVG source in `assets/src/<style>--<theme>.svg`.
- **Records**: `assets/manifest.json`, like every picture, with the fields of section 9
  (`kind` is `photo` for a style in the `photo` group of `styles/styles.json`, else
  `illustration`; `method` `native`, or `code` for the two drawn in code; `author` `Dot`, or
  `Codex (byeskills)` for the earlier batches) and these library fields:

  | field     | meaning                                                                                                  |
  | --------- | -------------------------------------------------------------------------------------------------------- |
  | `origin`  | `stylepick`: imported from the stylepick stimuli manifest (`source` already names a code source)         |
  | `styles`  | style ids (`styles/styles.json`); a style picture has its own style only                                 |
  | `subject` | `still-life` (theme `still`), `landscape` (`scene`) or `person` (`person`), until the subject list lands |
  | `palette` | the five main colours, most area first, as measured in byeskills                                         |
  | `flags`   | optional; `crop-square-tight`: fine at 3:2, but not in a slot narrower than 1.3:1 (below)                |
  | `sha256`  | the picture's hash in the stimuli manifest; a changed hash re-imports the picture                        |
  | `thumb`   | `{ width, height, bytes }` of the thumbnail                                                              |

  Every picture, these included, also has a library record in `assets/library.json`
  (section 12); the records above stay as they were imported.

- **Import**, incremental and idempotent:

  ```bash
  node tools/images/import-style-pictures.mjs <stimuli manifest.json> <folder>... [--sources <dir>] [--dry-run]
  ```

  Each folder holds `<id>.webp` and `thumb/<id>.webp` (or the row's file name); the first
  folder that has a row's picture serves it. A row without `site` whose picture is not
  imported yet gets the open picture site (`NEW_PICTURE_SITE`, 2), written back into the
  stimuli manifest (not with `--dry-run`), and is copied as `img2-<id>.webp`; a picture
  imported before keeps its name. `--sources` holds the SVG sources of rows made in code. The tool first
  checks every accepted row: name `<style>--<theme>`, a known style and theme, the picture's
  bytes, SHA-256 and size and the thumbnail's bytes as the manifest gives them, both WebP.
  Any mismatch or missing file stops it before it writes anything. It then copies only
  pictures that are new or changed, writes their records, and leaves the rest byte for
  byte as they were, so running it again changes nothing. It never overwrites a picture of
  another origin, and never deletes one: a row gone from the manifest is reported and its
  picture stays (picture sites only grow).

- **Validation**: `bun run validate` and the test `every style picture is valid`
  (`src/style-pictures.test.ts`) check every record of origin `stylepick`: the name, a
  WebP file of the recorded size, bytes within the raster limit (section 5), longest side
  ≤ 2400 px, `license`, `generator`, `prompt`, a known style and subject, known flags, and a
  WebP thumbnail with the picture's aspect, its recorded size and bytes; and that no
  thumbnail is left without its picture. `every stylepick stimulus has a picture record and
its files` checks that every accepted row of `packages/stylepick/stimuli/manifest.json`
  has been imported.

- **The crop flag**: a picture flagged `crop-square-tight` is fine at 3:2 but loses part of
  its subject in a square or portrait crop. The picture ranking skips it for a slot whose
  aspect (width / height) is below 1.3: `pictureFitsSlot(record, slot)` in
  `scripts/picture-library.mjs`, the one place the rule lives, for the ranking to call.

## 11a. Typical pictures (image library)

Besides the template pictures and the style pictures, the library holds **typical pictures**:
plain photos (and abstract backgrounds) of the subjects people put into a presentation,
résumé, website or post (an office meeting, a portrait, a family meal, a city skyline, a
festival), made for no template and in no style. The first set, Dot's package PX1
(2026-11-18), has 497 of them in 17 categories (people at work, portraits, family, office,
technology, education, health, nature, holidays, travel, abstract, city, food, animals,
sport, home, industry); the second, PX2 (2026-11-18), has 415 more (soft and texture
backgrounds, abstract backgrounds, everyday people, secular celebrations, 13 industries,
education levels, cuisines, weather and seasons, life events); the third, PX3 (2026-11-18),
has 511 more (four of them redrawn in package R5), about four in five of them portrait or square (calm backdrops, lifestyle,
work, family and sport people, still life, dishes and drinks, interiors, workspaces, nature
and city details, secular seasons); the fourth, PX4 (2026-11-23), has 242 more for the
subjects the library still lacked (festivals and celebrations in a secular reading, people
and jobs, events and occasions, animals, places, buildings, transport and weather, health,
money, technology, food and school; the 7 of the 249 left out at first came back redrawn
in Dot's package TR18 on 2026-11-24); the fifth, PX5 (2026-11-29), has 526 more: three
new pictures for each of 17 subjects the audit still reported, and 125 everyday subjects
raised to six typical pictures each (festivities, people at work, moments, animals, places,
health, money and technology, food and drink, hobbies and sport, everyday objects; 21 of the
547 left out for Dot's rework); the sixth, PX6 (2026-11-29), has 1,313 more for 498 subjects
of the broad gap list (activities, concepts, viewpoints, observances in a secular reading,
weather and climate, foods and dishes, buildings and vehicles, landscapes, animals, plants,
everyday articles; 26 of the 1,339 left out for Dot's rework); 43 of the 47 PX5 and PX6
pictures left out came back redrawn in Dot's package PXR1 the same day (same ids, `pack:
PXR1`); the seventh, PX7 (2026-11-30), has 2,554 more for 1,267 subjects of the 2026-11-29 gap
audit (2,633 delivered, 79 left out for Dot's rework; 3 of the 4 earlier redraws came back in
its batch PX7-R; the 79 pictures left out came back redrawn in Dot's package PX7RW the same
day, same ids, `pack: PX7RW`, all kept): classic stock and everyday subjects,
animals, plants, food and drink, objects, places, buildings and vehicles, people at work and in
activities, weather, science and money concepts, holidays, backgrounds and viewpoints, space
and science fiction, and 74 cartoon, anime, manga and comic illustrations (`kind` `illustration`,
the new categories `toon` and `cosmos`); each was reviewed by eye before the import.

- **Files**: `assets/img/img2-typical-<id>.webp` on picture site 2, the open site (`<id>` is
  the package's item id, `people-work-001`; a picture imported before 2026-11-19 keeps its
  `img1-typical-<id>.webp`), byte for byte as delivered (WebP, at most 400 KB, longest side
  at most 2400 px). No thumbnail.
- **Records**: `assets/manifest.json` with the fields of section 9 (`kind` `photo` or
  `illustration`, `method` `native`, `author` `Dot`, `generator` `Dot: <model>`, the exact
  `prompt`, `CC0-1.0`, the delivery's `description`) and these:

  | field      | meaning                                                                             |
  | ---------- | ----------------------------------------------------------------------------------- |
  | `origin`   | `typical`                                                                           |
  | `pack`     | the delivery package (`PX1`)                                                        |
  | `subjects` | the package's subject ids (`packages/stylepick/data/subjects.json`), main one first |
  | `tags`     | the delivery's 5 to 10 English search tags                                          |

  The main subject is also the picture's label in `packages/stylepick/data/picture-subjects.json`.

- **In the library** (section 12): a typical picture is always in (never `unused`), like a
  style picture; its `subjectSentence` is its description without the final full stop, and
  its `keywords` are the lexicon concepts of its description and its tags, then the tags
  themselves. A tag that is no lexicon concept (`woman`, `wheelchair`) is thus found by an
  English search in the browser, in the in-app agent's `picture_search` and in the CLI's
  `design pictures`, which all match through one matcher (section 12, Searching); other
  languages find it once the
  lexicon has terms for it in every language: `scripts/lexicon-concepts.mjs` then makes it a
  concept (the import lists the tags still without terms for the lexicon's next translation
  job, TODO.md). The PX1 tags became concepts on 2026-11-22 (Dot TR4 and TR6), the PX2, PX3
  and R5 tags on 2026-11-23 (Dot TR15), the other 541 PX4 tags on 2026-11-24 (Dot TR18); of PX5's 1,615 tags, the 933 with terms
  already were concepts, the other 682 got terms in the lexicon job TR29 (Dot, 2026-11-30); of PX6's 3,590 tags, 1,268 were
  concepts and the 2,322 others got terms in TR29 too (2,912 distinct tags of PX5 and PX6 in all, now 14,312
  lexicon concepts). The 54 tags that only the PXR1 redraws carry got terms in the lexicon job TR30 (Dot, 2026-11-30;
  now 14,366 lexicon concepts); only the older concept `spectators` has no terms yet (TODO.md). Of the 8,989 tags of PX7 and PX7RW, 2,507 were concepts, 39 more became concepts at the imports
  (terms in every language already) and the other 6,443 wait for a Dot lexicon job (TODO.md; now 14,405 lexicon concepts).
- **Import**, idempotent, after the visual review:

  ```bash
  node tools/images/import-typical-pictures.mjs --pack PX1 --date 2026-11-18 <folder>... [--dry-run]
  node scripts/build-index.mjs   # or build-library.mjs, then the browser index
  ```

  Each folder holds the kept `<id>.webp` and `<id>.json` pairs. The tool checks every pair
  (the sidecar's fields, its SHA-256, size and pixel size against the WebP, the licence, a
  known subject) and stops before writing anything when one fails. It then copies the new
  or changed pictures and writes their records and labels; running it again changes nothing.

- Tests: `a typical picture is always in the library, with its description and tags`,
  `a search in another language finds typical pictures by their tags`
  (`src/picture-library.test.ts`); `imports typical pictures with their records and labels`,
  `refuses a typical picture whose sidecar does not match its file`
  (`src/typical-pictures.test.ts`).

## 11b. Slot pictures (generated pictures for template frames)

A frame whose template asks for an AI picture holds a library picture as a stand-in until one
is made (`tools/dot-templates/ai-stand-ins.json`, IMPORT.md, Package T). Dot's picture
packages (TP1, 2026-11-19: 239 pictures for 134 templates) deliver `<id>.webp` and `<id>.json`
pairs whose sidecar names the frame (`template`, `page`, `element`) besides `kind`, `styles`,
`description`, `tags`, `width`, `height`, `textSide`, `ground`, `model`, `prompt`, `license` and
`sha256`. The WebP already has the frame's aspect (within 1 %) and, for a cut-out original,
a transparent ground.

- **Files**: `assets/img/img2-<template suffix>-<element>.webp` (the template id's last part,
  `t010`, and the element id without a leading `img-`: `img2-t010-tray-cover.webp`), byte for
  byte as delivered.
- **Records**: the fields of section 9 (`method` `native`, `author` `Dot`, `generator`
  `Dot: <model>`, the exact `prompt`, `CC0-1.0`, the delivery's `description`), plus `pack`
  (the package, `TP1`) and `tags`. The label in `packages/stylepick/data/picture-subjects.json`
  is the reviewer's subject for the picture, else the label of the stand-in it replaces.
- **Placing**: the frame's `src` becomes the new picture, `naturalAspect` its width / height
  (four decimals) and `cropX`, `cropY`, `cropScale` go back to `0.5`, `0.5`, `1` (the picture
  was made for the frame; a crop chosen for the stand-in no longer applies); everything else
  of the element (mask, radius, filters) stays. The frame's entry leaves `ai-stand-ins.json`.
- **Import**, idempotent, after the visual review (a rejected picture is left out of the
  folders, or listed with `--skip`):

  ```bash
  node tools/images/import-slot-pictures.mjs --pack TP1 --date 2026-11-19 \
    [--subjects <id→subject json>] [--skip <id,…>] <folder>... [--dry-run]
  node scripts/build-index.mjs
  ```

  Every pair is checked first (the sidecar's fields, its SHA-256, byte size at most 400 KB,
  pixel size, the licence, a frame that exists as an image element, the frame's aspect within
  1 %, a name no other picture holds); one problem stops the run before anything is written.
  Then `node scripts/validate.mjs --strict <template>…` on the touched templates (the
  per-template picture budget).

- Tests (`src/slot-pictures.test.ts`): `places slot pictures in their frames with records and
labels`, `takes a reviewer subject and leaves skipped pictures out`, `refuses a slot picture
whose sidecar or frame does not match`.

## 11c. Pixel pictures (the SVG library's pixel assets)

The 394 pixel assets of the SVG library (style `pixel`, docs/spec/svg-asset-library.md
section 15) are also pictures of the picture library (owner decision, 2026-12-04). They stay
in the SVG library; the picture is made from the same `.px` source
(`apps/svg/pixel-sources/<id>.px`) by `tools/svg-assets/pixel/raster.mjs`: the 250 stills as
**PNG**, the 144 animated assets as **APNG** that plays its first clip that moves, looping, both at the
native grid size (one image pixel per art pixel; section 15, Pictures, has the rules). PNG is
allowed here although the other library pictures are WebP (owner decision, 2026-12-04): WebP
has no lossless animation that every browser and office suite reads, and a native-size PNG
of a few colours is a few hundred bytes. The validator's PNG rules are the raster ones
(at most 400 KB, longest side at most 2400 px).

- **Files**: `assets/img/img2-pixel-<asset id>.png` on the open picture site
  (`img2-pixel-animals-pf-small-fox-pixel.png`; the asset id ends in `-pixel` already, the
  prefix says the family in every listing).
- **Records**: `assets/manifest.json` with the fields of section 9: `kind` `illustration`,
  `method` `code`, `source` the `.px` relative to `assets/`
  (`../../../apps/svg/pixel-sources/<id>.px`), `generator`
  `tools/svg-assets/pixel/raster.mjs`, `author` the `.px` header's `author`, `CC0-1.0`, the
  import day as `createdAt`, `description` the SVG library's English name of the asset
  (no new text per asset), `medium` `pixel-art`, and these:

  | field       | meaning                                                                    |
  | ----------- | -------------------------------------------------------------------------- |
  | `origin`    | `pixel`                                                                    |
  | `pixelated` | `true`: drawn nearest-neighbour (`image-rendering: pixelated`) at any size |
  | `tags`      | the SVG library record's English tags                                      |

  `pixelated` is the marker the hosts draw crisp by, not the medium: an AI-painted picture in
  a "pixel-art style" has the medium `pixel-art` but no `pixelated`, and is drawn smooth.
  The validator accepts `pixelated` only as `true`, only on a `.png` of medium `pixel-art`.
  The label in `packages/stylepick/data/picture-subjects.json` comes by rules from the
  asset's category and its name and tags (no hand labelling): stylepick's `subjectOf` over
  the name and the tags, kept when its group is one the category allows, else the
  category's own subject (`PIXEL_SUBJECTS`, `tools/images/import-pixel-pictures.mjs`):
  people in `people` (else `people/portrait`), animals in `animals` (else
  `animals/wildlife`), nature in `nature` or `food` (else `nature/forest-plants`), buildings in
  `city` or `nature` (else `city/buildings`), objects in `home`, `city`, `business`, `learning`
  or `arts` (else `sport/games-toys`), tiles in `nature` (else `abstract/texture-pattern`),
  vehicles always `city/transport` and symbols (interface pieces and effects) always
  `sport/games-toys`.

- **In the library** (section 12): its `subjectSentence` is its description, its keywords the
  lexicon concepts of the description and the tags, then the tags (as a typical picture's),
  its `pixelated` is `true`, and it is **not suggested** (`library: false`, reason `pixel`):
  a game sprite never enters a Suggested ranking or a restyle of a template, whose frames
  want a picture of a subject in the template's style; it is browsed and searched like
  every other picture (the browser, `picture_search` with a kind or a type, `design
pictures --type vector`; the Type filter puts it under Vector). The names and tags in other
  languages are the SVG library's: its tags became lexicon concepts with the SVG library's
  (lexicon job LX1, `lexicon/sources/library-concepts.json`), so a search in any language
  finds them through the lexicon as it finds the SVG assets.
- **Import**, idempotent:

  ```bash
  node tools/images/import-pixel-pictures.mjs --date 2026-12-04 [--dry-run]
  node scripts/build-index.mjs   # or build-library.mjs, then the browser index
  ```

  It reads every `.px` of `apps/svg/pixel-sources/` and its record in the SVG library
  (`apps/svg/library/index.json`: the English name and tags; a `.px` without a library record,
  or one that does not compile, stops the run before anything is written), makes the PNG or
  APNG, and writes the new or changed pictures, their records and labels; running it again
  changes nothing (a picture's `createdAt` stays the day it was first imported).

- Tests (`src/pixel-pictures.test.ts`): `imports pixel assets as PNG and APNG pictures with
their records and labels`, `a second import changes nothing`, `refuses a .px without a library
record`, `a label comes from the name when the category allows its group, else the
category's subject`; (`src/picture-library.test.ts`) `a pixel picture is pixelated, never
suggested, with its name and tags`, `the pixelated flag goes through the index rows to the
browse hit`, `the pixel pictures are in the package index, pixelated, browsed and searched
but never suggested`; (`src/assets-core.test.ts`) `the manifest's pixelated is true only on a pixel-art PNG`.

## 12. Image library records

The image library (`docs/spec/stylepick.md`, Image library) needs, for every picture, what
it shows, in which styles, what colours it has and where text can sit on it. That is derived
data, kept apart from the provenance in `assets/manifest.json`: **`assets/library.json`**, one
record per picture of the manifest, written only by the builder. Kept apart because it is
recomputed whenever templates change (a picture's styles come from the templates that use
it), so a delivery of templates would otherwise rewrite the 15 MB manifest; one record per
line keeps the diff of a delivery to the lines it adds.

```json
{
  "version": 1,
  "measure": 1,
  "pictures": {
    "<name>": {
      "sha256": "…",
      "bytes": 193822,
      "aspect": 1.5,
      "palette": ["#966D48", "…"],
      "textSide": "left",
      "styles": ["ablaq-masonry"],
      "subjectSentence": "…",
      "subject": "landscape",
      "thumb": true
    }
  }
}
```

| field               | meaning                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sha256`, `bytes`   | the picture's hash and size when it was measured; another hash measures it again                                                                                                                                                                                                                                                                                                                                        |
| `aspect`            | width / height from the manifest, three decimals                                                                                                                                                                                                                                                                                                                                                                        |
| `palette`           | up to five main colours, most area first (measured, below)                                                                                                                                                                                                                                                                                                                                                              |
| `textSide`          | where text can sit: `left`, `right`, `top`, `bottom`, `center` (a calm middle in a busy border), `any` (calm all over) or `none` (measured, below)                                                                                                                                                                                                                                                                      |
| `cutout`            | `true` for a figure on a transparent ground (8 % or more of the picture transparent); absent otherwise                                                                                                                                                                                                                                                                                                                  |
| `styles`            | style ids: a style picture's own; a template picture's the union of the `styles` (picker styles, never `looks`) of the templates that use it, sorted                                                                                                                                                                                                                                                                    |
| `subjectSentence`   | the prompt's `Subject:` sentence as written (AUTHORING.md, Restylable templates), without the label and the final full stop; absent when the prompt has none                                                                                                                                                                                                                                                            |
| `subject`           | a subject id of stylepick's list (`packages/stylepick/data/subjects.json`, `<group>/<subject>`): the picture's label in `packages/stylepick/data/picture-subjects.json` (every picture of the manifest is labelled; new ones by stylepick's `tools/subjects/label-shards.ts`), else the one its `Subject:` sentence or description names by keywords (stylepick's `subjectOf`), else a style picture's own `subject`    |
| `flags`, `thumb`    | the manifest's `flags`; `true` when the manifest records a thumbnail                                                                                                                                                                                                                                                                                                                                                    |
| `pixelated`         | `true` when the manifest says so (a pixel picture, section 11c); absent otherwise                                                                                                                                                                                                                                                                                                                                       |
| `library`, `reason` | `library: false` for a picture the library leaves out, with why: `listed` (in `assets/library-exclude.json`), `kind` (a `texture`, `pattern` or `graphic`), `unused` (no template uses it), `role` (used as a `logo`, `icon`, `qr`, `chart` or `video`, or never as a `picture`), `decoration` (used with a `deco` kind: a texture, an ornament…), `pixel` (a pixel picture, section 11c). Style pictures are always in |

`assets/library-exclude.json` (name → why, in a few words) lists the pictures with decoration or
texture baked in (stylepick step 4): frames, wreaths and borders around an empty middle,
textures and papers without a subject, ornament pieces, which a template uses with the role
`picture` but which are not pictures of a subject. Empty photo frames (`src: ""`, only in a
user's own templates) have no picture and no record.

**Measuring.** Chromium draws each picture with its longest side 96 px (WebP, PNG, JPEG and
SVG alike, `tools/images/measure-pictures.mjs`, one page per processor) and
`scripts/picture-measure.mjs` (pure) measures the pixels in the page:

- **palette**: the opaque pixels (alpha ≥ 128) in a histogram of 4 bits per channel, then a
  weighted k-means (k = 5) in CIE L\*a\*b\*, started from the heaviest bin and then each
  time the bin farthest from the centres so far (weight × distance²), at most 16 rounds.
  Deterministic.
- **textSide**: the detail map is the gradient of L\* (0–255) plus half the gradients of a\* and
  b\* at each pixel, the picture laid on white. Each side's band (left and right 40 % of the
  width, top and bottom 35 % of the height, the shares the generation prompts ask to keep
  calm) is cut in three along the side; its detail is the mean of its two calmer thirds (one
  busy corner does not spoil it). Then, in order: every band at most 5 → `any`; the side the
  prompt asks to keep calm ("keep the left 40 % calm", "negative space on the left"), when its
  band is at most 20 and at most 0.8 × the opposite band's; else the calm sides (at most 5, or
  at most 14 and at most 0.55 × the opposite band's), the calmest winning with left and right
  favoured by 1.25 (text runs in columns); else `center` when the middle half in each
  direction is at most 14 and at most 0.55 × the ring around it; else `none`.
- **cutout**: 8 % or more of the pixels have alpha below 16.

Checked on a sample of 500 pictures (2026-10-20): of the 300 whose prompt names a calm side,
the measured side is that side for 251; without the prompt the measurement alone agrees for
166 and, looked at with the bands drawn on 60 pictures, most of the others have a second calm
side (a sky above a still life's wall) rather than a wrong one. Changing a threshold or the
method bumps `MEASURE_VERSION`, and the next run measures every picture again.

**Building.** `node scripts/build-library.mjs` (`--check` exits 1 when the records are out of
date, `--all` measures every picture again):

1. reads the manifest, every template and the two lists above;
2. hashes every picture (SHA-256, one worker per processor);
3. measures only the pictures that are new or whose hash changed (all of them when the
   method changed);
4. derives the other fields for every picture and writes the file when it changed. Running it
   again changes nothing.

The Dot delivery import (`tools/import-delivery.mjs`, step `library`) adds the pictures of
templates Dot lists as not restylable to `assets/library-exclude.json` (a reason already
there is kept) and runs the builder.

It runs in the template build (`scripts/build-index.mjs`, which then writes the browser index)
and at the end of the style picture import (section 11); after `import.mjs`, `gen.mjs` or
`art.mjs` the records follow at the next template build. A first run over 10,381 pictures took
147 s on 20 processors (hashing 2 s warm, measuring 116 s); a run with nothing new takes
about 10 s, most of it reading the templates. `bun run validate` (a full run) and the test
`every picture has an up-to-date library record` check `checkLibrary`: every picture has a
record and every record a picture, the bytes and aspect match the manifest, the measurements
are well formed and the derived fields are what the templates and the manifest give now.

**Every picture is in the library** (owner, 2026-11-11: "all our pictures should be in the
library"). `library: false` now means only **not suggested**: such a picture never enters
a Suggested ranking or a restyle, but it is in the browser index and is browsed and
searched (the image editor's library browser, docs/spec/image-editor.md;
`picture_search` with a kind). The builder derives five more fields for every record, by
rules only (no AI at build or run time):

- `kind`: `picture` (a picture of a subject), `texture`, `pattern`, `graphic` (the
  manifest's kind), `decoration` (reason `decoration` or `listed`) or `logo` (reason
  `role`: logos, icons, QR codes, charts); an unused picture has the kind its manifest
  kind gives.
- `orientation`: `landscape` (aspect above 1.1), `portrait` (below 0.9) or `square`.
- `colours`: the palette's colours mapped by hue and lightness to twelve names (red,
  orange, yellow, green, teal, blue, purple, pink, brown, black, white, grey), most area
  first, each once.
- `copySpace`: `true` when `textSide` is not `none`.
- `keywords`: the words of `subjectSentence` that are concepts of the template search
  lexicon (its English concept list, `scripts/build-lexicon.mjs`), each once, in the
  sentence's order. A query in any language reaches them through the lexicon, as the
  template search does.
- `medium` (owner decision, 2026-12-01): how an illustration (or a 3D render) is rendered,
  one of 13 ids (`PICTURE_MEDIUMS`, `packages/platform/src/picture-mediums.mjs`):
  `photo`, `3d-render`, `watercolour`, `gouache-or-painted`, `oil-or-acrylic`,
  `ink-or-line-art`, `pencil-or-charcoal`, `woodcut-or-linocut`, `risograph-or-screenprint`,
  `flat-vector`, `paper-cut-or-collage`, `pixel-art`, `mixed-or-other`. What a picture _is_
  stays its manifest `kind` (photo, illustration, texture, pattern, graphic); no medium is
  made up for a photo, a texture or a pattern. The first of these that gives one:
  1. the manifest's `medium` (section 9; a delivery's sidecar carries it; when present it must
     be one of the 13: `""` or `null` is refused);
  2. a reviewed label in `assets/picture-mediums.json` (`{ "<asset name>": "<medium>" }`,
     one per line); a cut-out (section 13) takes its original's (`derivedFrom`);
  3. rules (`ruleMedium`), for a `kind: illustration` only: an `.svg` file is `flat-vector`;
     a style sample (`<style>--<theme>`) takes the medium its style implies, where
     stylepick's style data says it plainly (`STYLE_MEDIUMS`: the style's `category`, e.g.
     `printmaking/relief-print` → `woodcut-or-linocut`, or the style id, e.g. `watercolor`,
     `ink-wash`, `pixel`, `lowpoly`); else the medium word the prompt names first
     (`PROMPT_MEDIUMS`, one small table: watercolour, gouache, oil or acrylic painting, ink,
     ink-wash or line drawing, pencil or charcoal drawing, woodcut or linocut, risograph or
     screen print, flat vector, paper cut or collage, pixel art, 3D render). The prompt's
     `Avoid:` sections never count; its `Medium:` section, where it has one, speaks for the
     rest; and what it rules out ("no 3D render", "No words, symbols, gradients or 3D
     rendering") does not count, to the end of that sentence.

  Otherwise it is unset, which is allowed: the Type filter still shows the picture by its kind.

  **Type filter** (owner decisions, 2026-12-01). One filter, derived from both facts, in the
  browser's Type select, the library address's `type`, `picture_search`'s `type` and
  `design pictures --type` (`design_pictures.type`). One table (`ofPictureType`,
  `packages/platform/src/picture-mediums.mjs`); the index carries the kind as form bits
  (below). The medium decides where it is known, the kind where it is not: a photoreal picture
  whose manifest kind is `illustration` but whose medium is `photo` is a Photo, where users
  look for it.

  | type           | label              | pictures                                                                                         |
  | -------------- | ------------------ | ------------------------------------------------------------------------------------------------ |
  | (none)         | Any                | every picture                                                                                    |
  | `photo`        | Photo              | medium `photo`, or kind `photo` with no medium                                                   |
  | `3d`           | 3D render          | medium `3d-render`, whatever the kind                                                            |
  | `illustration` | Illustration (all) | an illustration medium (the five below, `mixed-or-other`), or kind `illustration` with no medium |
  | `painted`      | Painted (indented) | medium `watercolour`, `gouache-or-painted`, `oil-or-acrylic`                                     |
  | `drawn`        | Drawn (indented)   | medium `ink-or-line-art`, `pencil-or-charcoal`                                                   |
  | `print`        | Print (indented)   | medium `woodcut-or-linocut`, `risograph-or-screenprint`                                          |
  | `vector`       | Vector (indented)  | medium `flat-vector`, `pixel-art`                                                                |
  | `collage`      | Collage (indented) | medium `paper-cut-or-collage`                                                                    |
  | `texture`      | Texture & pattern  | kind `texture` or `pattern`                                                                      |

  So Illustration (all) is kind `illustration` minus the mediums `photo` and `3d-render`, an
  illustration of unknown or mixed medium included, and each sub-type is within it. A graphic
  shows under Any only. Every photo and illustration is under Photo, 3D render or
  Illustration (all), every texture and pattern under Texture & pattern: none is hidden.

  The reviewed labels come from Codex vision passes (owner decision, 2026-12-01), imported by
  `tools/images/import-medium-labels.mjs`: a label at confidence 0.8 or more is kept; one
  below 0.8 is looked at again and kept when both looks agree, the first look's kept when
  they disagree within one sub-type (painted…collage, or `3d`: the filter is the same), and
  left unset otherwise. A pass updates only the pictures it covers; the other labels stay
  (`--replace` starts over). `checkLibrary` refuses a manifest or a label medium that is not
  one of the 13.

**Browser index** (`src/library/`, served as `library/` beside the template files, never in the
initial JavaScript or the catalogue index; read for every restyle, since a template's pictures
follow the style, and for Replace on a styled document, docs/spec/editors.md, Pictures for a
style): the suggested pictures (those without `library: false`), sharded by the
template style vocabulary's `group` (`styles/styles.json`, the catalogue's 15 families); a
picture is in the shard of each group of its catalogue styles, one without a catalogue style in
`other.json`. `index.json` holds the catalogue style ids in order, the shard of each, the
shard names, the text sides, the subjects and, for each subject, its similar subjects
(`similar`, positions in `subjects`: the other subjects of its group, stylepick's
`similarSubjects`); each shard is a list of rows
`[name, styles, aspect × 100, textSide, flags, subject]` (styles as positions in the index's
list, the text side as a position in `sides`, flags as bits: 1 `crop-square-tight`, 2 cut-out,
4 thumbnail, 8 not suggested; the subject as a position in `subjects`, or −1), followed by
three more fields: the kind as a position in `kinds`, the colours as bits in the order of
`colours` (both lists in `index.json`), and the keywords as positions in the index's
keyword list (orientation and copy space are read from the aspect and the text side), and two for the
browse order (docs/spec/libraries.md, 8): how many templates use the picture, and its import
day as a position in `days` (the manifest's `createdAt` dates, newest first; −1 for none),
and last its medium as a position in `mediums` (`index.json`; −1 for none).
Flag 16 marks a typical picture (`origin: "typical"`); flags 32, 64 and 128 give its form
from the manifest's `kind`: photo, illustration, texture or pattern (a graphic has none); flag
256 marks a pixelated picture (the record's `pixelated`, section 11c), which the decoded entry
and every hit the library hands out (`choose`, `candidates`, `search`, `browse`) carry as
`pixelated: true` (absent otherwise), so the picture browser, its thumbnails and the hosts'
placement and exports draw it nearest-neighbour. The pictures that
are not suggested are in shards of their own, `extra-1.json`, `extra-2.json`… (in name
order, as many as keep each within the budget), listed in `index.json` as `extra`; a
ranking never loads them, browsing and searching load every shard. The subject sentences
(tooltips) are not in the shards: each shard has a file beside it, `<shard>.text.json`,
with its rows' sentences in order, loaded when a tooltip of that shard is first needed.
The keywords are not in `index.json` either (2026-11-30: the typical pictures' tags had
pushed it over its budget), nor in one file (2026-11-30, after PX7: 17,206 keywords, 72 KB
gzip). The keyword list (every keyword once in code-point order, which the rows' positions
count in) is written as a token index in hashed shards, `keywords-0.json` …
`keywords-<n−1>.json` (`index.json` gives `keywordShards`, n): a token is a keyword, folded
(lower case, without diacritics), or one word of a multi-word keyword, and each shard maps
its tokens (`lexiconBucket(token, n)`, the lexicon's FNV-1a hash) to the positions of the
keywords they stand for (one number, or the positions in rising order, each after the first
as its distance from the one before). n is the fewest shards that keep each within **24 KB
gzip** as the file is written (with its closing newline), half the file budget, so a search reads little. A search reads only the shards of
its tokens: the folded concepts of its positions after the lexicon expansion, and their
singulars (`textures` → `texture`); a picture has a keyword token when one of its keyword
positions is listed under it. Never for a ranking, a restyle or a browse without a query.
The CLI reads every shard. What each picture shows, as an alternative text, is in
`alt.<lang>.<n>.json` (docs/spec/document-accessibility.md, Part G). Every file stays within **48 KB gzip** (docs/spec/quality.md, Budgets); a shard the new
fields push over it is split (`<group>-2.json`…, all parts listed for the group). Tests:
`the browser index lists library pictures in the shard of each of their groups`, `rows
decode to the record they came from`, `every picture is in the browser index with its
kind`, `pictures that are not suggested are only in the extra shards`, `colour names come
from the palette by hue`, `orientation and copy space come from the aspect and the text
side`, `keywords are the lexicon concepts of the subject sentence`, `the keywords are a token
index in hashed shards, each within its budget, and a search reads only its tokens' shards`.

**Searching** (2026-11-30). The library browser, the in-app agent's `picture_search` and the
CLI's `design pictures` (docs/spec/ai.md, Outside agents) score a picture with one matcher,
`matchPicture` in `src/picture-search.ts`. A query position (a word or a lexicon phrase, with
the English concepts it stands for) matches a picture by its subject (the id's words and the
subject and group names: 3, a word starting a subject word 2), its keywords (the lexicon
concepts of its sentence and, for a typical picture, its tags and the tags themselves: 2), a
word of its subject sentence (1, where the host has the sentences: the agent and the CLI), a
colour name or its kind (1 each; a kind also where it is one word of a lexicon phrase, so
"paper texture" weighs textures), and a style's id or name (1, only where nothing else
matched; a picture that needed a style ranks just below the same score without one); its file
name alone matches it first. The browser keeps the pictures every position matches; a
`picture_search` keeps those any position matches, more positions first. The lexicon comes
with the same languages as the template search (docs/spec/editors/design.md, Templates:
`expandQuery` of `src/lexicon.ts`, the `lexiconExpander` of `@gladoffice/artboard/search/expand`
over the template files' shards, which the other libraries share: docs/spec/libraries.md, 9):
the interface language's, English's
for a query with a Latin letter, every language of the query's writing systems, and every
Latin-script language once a Latin word is no term of those; so a word of any language is
found whatever the interface language. Only the subject and style names shown stay in the
interface language and English. Everything loads on first search: the
keyword shards and the lexicon shards the query needs, and for `picture_search` the sentence files.
A **type** (2026-12-01, Type filter above) is a filter, not a search word: the browser's Type
select, the library address's `type` (docs/spec/libraries.md, 1), `picture_search`'s `type`
and the CLI's `design pictures --type` keep only the pictures of that type; with a type and no
kinds, a search takes every kind. Tests (`src/picture-medium.test.ts`): `the medium comes from
the manifest, then the reviewed labels, then the rules`, `the medium is one of the 13 ids,
and the manifest and the reviewed labels are checked`, `the medium rules: svg, style samples
and prompt words, for illustrations only`, `the vision labels keep sure first passes,
agreeing second looks and same-sub-type disagreements`, `a type comes from the kind and the
medium: a 3D render only under 3D, an unknown illustration under Illustration (all)`, `the
browser index rows carry the medium and the form, and the browser filters by type`,
`picture_search keeps only pictures of the type`. Tests: `picture_search finds a
typical picture by one of its tags`, `picture_search finds pictures for a word in another
language`, `with a German interface the picture browser finds pictures for a Chinese and a
Spanish word`, `a query word that names a kind weighs that kind, also inside a lexicon
phrase`.

Acceptance (`src/picture-library.test.ts`): `palette lists the main colours, most area first`,
`a calm side is found where the prompt asks for it and where the picture is calm`,
`a busy picture has no text side and a quiet one any`, `a frame around an empty middle has its
text in the centre`, `a transparent figure is a cut-out`, `the subject sentence is read from
the prompt`, `a picture is measured only when it is new or changed`, `running the builder
twice changes nothing`, `pictures used as logos, decoration or listed are not in the library`,
`styles are the union of the templates that use a picture`, `every picture has an up-to-date
library record`.

## 13. Cut-outs

Dot's PX-C01 through PX-C04, PX-D01 through PX-D28, PX-E01 through PX-E30, PX-CR1, PX-ER1, PX-RD1 and PX-RD2 deliveries supply native-alpha PNGs for the picture library (section 11a).
Every PX-D and PX-CR1 sidecar carries the brief's `medium`; the import refuses a missing or unknown value and keeps
it in the manifest record (section 9). A picture whose WebP stays over 400,000 bytes at the encoder's lowest quality
step is left out, and so is a clear object (glass, film, clear plastic) that keeps a baked white haze, which shows as a
grey cloud on a dark ground and as a solid white fill on a light one. The haze gate (pale half-transparent pixels over 5 percent of the canvas or in a blob of 30,000 pixels) sends a picture to the dark-ground look; the owner may reinstate a picture over the limit after looking at it: PX-E17-042 (caramels in clear twist wraps, 8.049 percent, blob 8,864 pixels, the pale pixels are the cellophane itself) is in by the owner's decision of 2026-12-06, in its own pack `img-20261206pxe17b-01`. A PX-D or PX-CR1 record keeps the subject tags of its brief, not the meta tags every brief
carries (`transparent background`, `isolated subject`, `wide composition`, `vertical composition`,
`square composition`, `photograph`, `illustration`); a medium label that the picture contradicts is corrected in
the record, not in the sidecar. A PX-E record keeps the sidecar's tags instead (minus the meta tags): its brief asks Dot to keep the
suggested tags that are visible and add the missing ones, five to ten in all (PX-E briefs; approved by the coordinator, 2026-12-04). Each keyword shard keeps its own gzip budget (section 12) and the builder adds a
shard when one would pass it: a search reads only the shard of each query token (coordinator decision, 2026-12-02).
Review the whole subject on light and dark backgrounds and its edges at native size.
At least 8 % of the pixels must have alpha below 16, with fully transparent padding on
every side as specified in the brief. Reject baked checkerboards, white or black mattes
and clipped subjects. Encode accepted PNGs with the cut-out WebP encoder, retaining the
canvas and alpha. Their manifest records use `method: native`, the delivered `alphaNote`
and the brief's tags. The library builder measures the alpha and sets the cut-out flag.

**Owner rules (2026-10-25).** Never cut an object out of a complex or scenic ground (a sea,
a cloth, a wooden board, a desk scene, background props): the model drops content or leaves
holes. A picture meant to stand free on the page is _generated_ on a transparent ground, or,
when that is not possible, on a plain white, green or red ground, and then cut out. A picture
whose ground already blends with the page stays as it is. Of the near-ground 32-picture
sample only g20995, g3032 and g5131 were accepted (2026-10-25).

**Near-ground bulk run (2026-10-27, owner-reviewed).** `cutout-fix.mjs --check near-ground`
over today's catalogue: 1,762 pictures through the model (`birefnet-general`, 0 failed), then
937 placements on 898 pages of 742 templates kept (1,191 skipped: non-ground content dropped,
only a detail shown, or no clear object). The owner reviewed every page before and after;
a checked page is accepted, any other page rejected. **Accepted: 433 of 898 pages** (439
placements in 394 templates, 424 new cut-outs, all on picture site 1 since img0 is full; list:
`src/near-ground-bulk-accepted.json`; the retired video templates' rows were dropped on
2026-11-16, leaving 403 placements on 397 pages of 360 templates). The apply reran the same rules on the same model
results, so the edits match the reviewed ones; the cut-outs are cut from the full-size
originals. Four cut-outs over the size limits were re-encoded from the original pixels and
their alpha: two at quality 0.74, two scaled to 1,020 and 875 px high. Nine rows now hold
the product pictures that replaced their cut-outs on 2026-11-02 (promo templates show their
product; cut out the same way, frames fitted). Rejected pages keep
their pictures; do not run the bulk pass again. Acceptance: `opening an accepted near-ground
template keeps its cut-out and placement through save and reopen: bulk run`.
Re-cut those three original pictures at full resolution using the near-ground method
from `feat/cutout-near-ground`: keep only the part shown by the old element, fade any
cut side away from the page edge, trim with a 2 % margin and register the result. Apply
the accepted sample placements. Acceptance: `opening an accepted near-ground template keeps its cut-out and placement through save and reopen`.

A picture of an object on a plain or near-plain ground often looks better as a **cut-out**:
the object alone on a transparent ground, standing directly on the page. Two cases call for
it (TASTE.md, Cut-outs and crops):

- a circle, ellipse or other mask (or a circle or ellipse shape placed right behind the
  picture) around a picture that already shows a framed or shaped object (a square frame, a
  tray, an oval bowl): the design then reads as "a circle around a square". Cut the object
  out and drop the mask and the shape;
- a picture whose ground is close to, but not the same as, the page colour behind it (a red
  table photographed on a red slide): the picture's edge shows as a slightly different
  rectangle. Cut the object out, or set the contrast on purpose.

`tools/images/cutout.mjs` makes the cut-out. It never changes the original: it writes a new
asset (`<original>-cut.webp` by default), so other templates that use the original keep it.

```bash
# once: a Python venv with rembg (CPU) and the model's weights; prints two export lines
tools/images/cutout-setup.sh [<dir>] [--model birefnet-general-lite]
export GLADOFFICE_CUTOUT_PYTHON=<dir>/venv/bin/python U2NET_HOME=<dir>/models

node tools/images/cutout.mjs <asset.webp> [--name <slug>] [--smooth 3] [--open 4] \
  [--fade bottom:0.1] [--min-part 0.0005] [--margin 0.02] [--model birefnet-general] \
  [--place <template>:<element id>[:<page>]] [--dry-run] [--force]
```

**Setup** (`tools/images/cutout-setup.sh`, bash on Linux, macOS or Windows): `<dir>` defaults
to `~/.cache/gladoffice-cutout`. It makes `<dir>/venv` from Python 3.11 or later (`PYTHON`
names another), installs rembg 2.0.85 with onnxruntime, numpy, Pillow and scipy, downloads the
chosen model's weights into `<dir>/models` by cutting out a small test picture, checks that
numpy and Pillow import (the cut-out checks measure pictures with the same Python,
`tools/images/cutout-measure.py`) and prints the two `export` lines. Run it again at will:
what is there is kept. Without network (pip or the download fails) it says so and exits
non-zero: cut-outs cannot run there.

**Outside makers** (working in their own sandbox) get a cut-out the first way that works:

1. Generate the object on a transparent ground, when the image tool can, and import it as
   usual. A picture that is 8 % or more transparent counts as a cut-out (below).
2. Cut it out with the lite model: `cutout-setup.sh --model birefnet-general-lite`, then
   `cutout.mjs` with `--model birefnet-general-lite`. It needs network for the setup and
   8 GB of memory.
3. List the picture in the delivery report for the owner to cut out.

- **Model** (`--model`, one of three; the record's `generator` names the one used): BiRefNet
  (`birefnet-general`, the default, MIT; weights `BiRefNet-general-epoch_244.onnx`, 970 MB)
  through rembg 2.0.85 (MIT) and onnxruntime on the CPU: about 16 s per picture with three
  threads, plus 5 s to load the model, and about 10 GB of memory. It runs only while a
  template is made, never in the browser. Measured on the nine pilot pictures cut with a
  model (2026-10-21, three threads):

  | `--model`               | weights | per picture | load | memory | same as the default (IoU)            |
  | ----------------------- | ------- | ----------- | ---- | ------ | ------------------------------------ |
  | `birefnet-general`      | 970 MB  | 16 s        | 5 s  | 10 GB  | —                                    |
  | `birefnet-general-lite` | 224 MB  | 7 s         | 4 s  | 8 GB   | 0.95–0.99 on six, 0.62–0.87 on three |
  | `isnet-general-use`     | 179 MB  | 2 s         | 1 s  | 2 GB   | 0.18–0.99                            |

  The lite model (BiRefNet on a smaller backbone, MIT) cuts as cleanly along edges, whiskers
  and window bars; where it differs it draws the object's extent differently: it kept a
  second object the default left out (tongs beside a tray, a jug behind a bowl, cut by the
  picture's edge), dropped a part (a table under painted signs, a ribbon's end), and on one
  flat illustration (a light crate on a light green ground) lost half the crate. Check
  every lite cut-out by eye. ISNet left holes in flat light objects (a print in a tray,
  painted signs) and kept parts of the ground: use it only for a quick look.

- **A picture that is already transparent** (8 % or more of it) keeps its own outline: the
  model would only see its transparent ground as black. The tool then only cleans it.
- **Cleaning** (`tools/images/cutout.py`): parts smaller than `--min-part` of the picture's
  area are dropped (specks); `--open <px>` removes debris thinner than twice that along an
  outline (a dotted fringe above a bowl's rim); `--smooth <px>` blurs the mask by that many
  pixels and sharpens it again, which removes the ragged edge left where a light object meets
  a light ground (leave it at 0 for fur, feathers and leaves). The colours along the edge
  of a model's cut-out are freed of the old ground (the ground near each edge pixel is
  estimated and subtracted), so a white ground leaves no white fringe on a dark page.
- **Cut edges**: where the original's edge cuts through the object (a ribbon running out of
  the picture), the cut-out has a straight edge there. Place that edge on the page's edge or
  under a band, or fade it out: `--fade bottom:0.1` fades the alpha over the last tenth of
  the longer side (`top`, `right`, `bottom`, `left`, comma-separated).
- **Trim**: the result is cut to the object's bounds (alpha ≥ 32) plus `--margin` (a share
  of the longer side), then encoded as WebP with alpha within the raster limit (section 5).
- **Record**: `assets/manifest.json` gets the new record right after its original's (no other
  line changes): `method: "cutout"`, `derivedFrom` (the original), `cutoutBox` (the kept
  part, in the original's pixels), `generator` (rembg's version and the steps: the model or
  the picture's own transparency, `open`, `smooth`, `fade`), and the original's `kind`,
  `prompt`, `author` and `license`. The library record (section 12) follows at the next
  build (`node scripts/build-library.mjs`); it is marked `cutout`.
- **Output**: one JSON line: the new asset's name and size, the object's box in the
  original (pixels and fractions), its coverage (the share of the original that is
  opaque, alpha ≥ 128) and, with `--place`, the box on the page where the kept part now
  appears in that element (the cover crop of AUTHORING.md, image with artwork) — the box to
  give the cut-out so it keeps its place. `--dry-run` prints the same without writing.

Then edit the element by hand: `src` to the cut-out, `naturalAspect` to its aspect, crop
back to `0.5 / 0.5 / 1` (or a crop that hides a cut edge), `radius: 0`, no `mask`, no
border, and delete the circle or ellipse shapes that framed it; size and place it so the
composition still works and text stays clear; keep its `role` and its place in the z-order.
A soft `shadow` follows the cut-out's outline, not its box: use it for photographed objects
that would otherwise float, in the page's one light direction. When a template has no shaped
picture left, drop the `shaped-pictures` look and its tag. Render before and after and look
at both.

**Fixing the catalogue in bulk** (`tools/images/cutout-fix.mjs`) does the same for the pages
the candidates report flags `circled-cutout`, `masked-object` or `near-ground` (below), one
check per run:

```bash
node tools/images/cutout-fix.mjs --candidates candidates.json \
  --check circled-cutout|masked-object|near-ground --work <dir> [--exclude <list.json>[,<list.json>]] \
  [--alpha-dir <dir>] [--ids a,b] [--limit N] [--model birefnet-general] [--write] [--render] \
  [--scale 0.25 | --render-width 1200] [--model-only] [--list-only]
```

- **Which pictures**: those the report flags with the check, still as scanned (the same
  element shows the same picture), not rotated (nor in a rotated group), flipped or
  `stretch`-cropped. `masked-object` takes only circles and ellipses (`radius: "circle"`, mask
  `circle` or `ellipse`) and leaves scenes alone (library subjects `people/…`, `city/…`,
  landscapes, the near-ground list): there the circle is the design. Templates named in
  `--exclude` (JSON lists of ids or of `{ "template" }` records, comma-separated) and
  templates that already show a cut-out are left out. A later pass excludes the templates an
  earlier one changed (the circle pass kept the `src` of `circled-cutout` pictures, so list
  them from its merge: `git diff --name-only <merge>^1 <merge> -- templates`).
- **`circled-cutout`** needs no model: the picture keeps its `src`; its mask,
  `radius: "circle"` and border go, and the element shrinks to the object's box (alpha ≥ 32,
  plus a 2 % margin) where and as large as it showed it, with the crop that shows just that box.
- **`masked-object`**: every picture of the run goes through the model (`cutout.py`, three
  threads, one process per five pictures, so an interrupted run resumes where it stopped), then is cleaned, trimmed and recorded as `cutout.mjs` does
  (`<original>-cut.webp`, the record right after the original's; a cut-out the manifest
  already has is reused). A side of the picture the object runs into (more than 2 % of that
  side opaque) fades out (`fade <side>:0.1`) unless its new place lies on the page's edge.
  The element takes the cut-out where the object showed (the box `--place` gives), crop
  `0.5 / 0.5 / 1`, `radius: 0`, no mask, no border. A `photo` asset without a shadow gets one
  soft shadow straight below it (offset 2.5 % and blur 5 % of its height, black at 28 %);
  illustrations take none.
- **`near-ground`** (a plain rectangular picture whose ground nearly matches the page beside
  it): only pictures without a mask or `radius: "circle"` (rounded corners are fine), not
  scenes (as above) nor patterns and textures (library subjects `abstract/…`). Before the
  model runs it also skips a picture with a see-through shape over it (a shape above it
  covering 10 % or more of its box that is not an opaque solid fill: a scrim or a gradient
  would show as a rectangle on the page) and one with text under it (a text box below it in
  the z-order overlapping its box: the text would show through). The model cuts the whole
  picture as for `masked-object`; then only what the element showed counts (its cover crop,
  clipped to the page): the object outside it is dropped, so the cut-out lies inside the old
  box and keeps the object's position and scale exactly. A side the object runs into fades as
  above, measured against the shown part (a cut on the page's edge stays sharp: it bled off
  the page before). Each original and shown part makes one asset, `<original>-cut.webp`, or
  `-cut-2.webp` and up when that name is taken; a cut-out of the same original the manifest
  already has is reused when its kept box lies inside the shown part. The element changes as
  for `masked-object`. Further skips: the model's object under 1 % or over 90 % of the shown
  part; more than 40 % of the object outside the shown part (the picture showed a detail of
  something larger); more than 12 % of the shown part dropped although it is not ground (the
  rule below, the whole rectangle): a drawn scene, not an object on a plain ground.
- **Backings** (`near-ground`): rectangles (`rect`, `rounded-rect`) without a `role` below the
  picture, width and height each 0.8–1.2 × the picture's and lying 85 % or more inside its box,
  are deleted: the picture hid them, and they would show as a rectangle around the cut-out.
  A larger panel the picture stands on is the page's design and stays.
- **Rings** (`circled-cutout`, `masked-object`): circle and ellipse shapes without a `role` centred on the picture (centres within
  30 % of its longer side: offset echoes count, width and height each 0.8–1.5 × the picture's), wherever they lie
  in the z-order, are deleted: the backing disc and the outline rings. When no picture of
  the template keeps a shape (a mask or `radius: "circle"`), the `shaped-pictures` look goes
  with its tag `shaped pictures` and, in each translation, the tag that names it (one of
  the look's names in `looks/i18n`, or a tag that stands at its index in the translations
  whose tags line up with the English ones).
- **Skipped** (listed with the reason in `<work>/<check>/skipped.json`): more than 3 % of the
  object off the page; the object newly covering 3 % or more of a text box; more than 40 %
  of the object hidden before (the circle showed a detail of something larger); the model's
  object under 1 % or over 90 % of the picture; more than 12 % of the old circle dropped
  although it is not ground (its CIE76 ΔE from the median colour of the dropped rim is over
  20): the circle held a drawn scene, not an object on a plain ground.
- **Edits** change only the touched keys, elements and array items in each template's text;
  the rest of the file keeps its bytes (`tools/lib/json-text-edit.mjs`), and every edited
  text must parse to the template the same edits give on the parsed object.
- Without `--write` it only plans (`<work>/<check>/plan.json`). `--render` renders each changed
  page before and after at scale 0.25 (a long page around the changed pictures) and writes
  contact sheets of 24 pages, before beside after (`<work>/<check>/sheet-NN.jpg`).
  `--scale` sets the render scale (0.25 by default); `--render-width <px>` instead renders
  each page about that many pixels wide (scale 0.25–2), as a review page wants.
  `--list-only` stops before the model: it writes the pictures that pass the checks made
  before the model (`<work>/<check>/eligible.json`: template, category, page, element,
  picture, its ΔE to the ground, bytes and library subject) and exits.
  `--model-only` stops after the model pass; its results stay in `<work>/alpha` (or
  `--alpha-dir`, which several passes may share: the model's result depends only on the
  picture) and later runs reuse them. Rebuild the image library afterwards (`node scripts/build-library.mjs`).

The validator checks a cut-out's record: `derivedFrom` names a picture in the manifest that
is not itself a cut-out, and `cutoutBox` is a box of whole pixels.

**Finding candidates** (report only, never edits a template):

```bash
node tools/images/cutout-candidates.mjs --out candidates.json [--sample 200] [--sample-masked 60] \
  [--seed 1] [--near 0,20] [--alpha-dir <dir>] [--dir <templates folder>] [--ids a,b]
```

For every artwork picture (role `picture`, a raster asset; transparent ones only for
`circled-cutout`) it measures the
visible part of the picture (`tools/images/cutout-measure.py`, the picture at 256 px, CIE
L\*a\*b\*) and flags, per page:

- `masked-object`: a circle, ellipse, shape mask or rounded corners, the rim just inside the
  outline uniform (70 % of its pixels within ΔE 12 of its median; 50 % when the subject
  sentence names a shaped thing: a frame, tray, bowl, box, tile, book…) and the middle
  different (median ΔE ≥ 15): an object on a plain ground;
- `circled-cutout`: a picture that is already transparent, given a circle, ellipse or
  shape mask, or a circle or ellipse shape right behind it (the same box within 8 %);
- `near-ground`: along the picture's sides that lie inside the page (shapes above the picture
  that cover it from an edge move that edge), the edge colour against the colour just
  outside (that covering shape, else the topmost plain solid rectangle or ellipse below the
  picture, else the page background): CIE76 ΔE from 0 to 20 on the closest side, unless
  the picture's library subject is a scene (`city/…`, `people/…`, a coast, countryside,
  mountains, sky, outdoor sport, industry);
- `cut-subject` (with `--sample N`: N pictures whose crop hides 8 % or more of them, cut out
  with the model): the crop cuts through the object (object pixels on both sides of a crop
  edge), 5 % or more of the object is hidden, and the object covers under 60 % of the
  picture;
- `masked-object-model` (with `--sample-masked M`: M masked pictures cut out): the model
  finds an object filling 10–90 % of the mask.

The two model checks are prototypes: on the first run (2026-10-21) they flagged 125 of 200
and 58 of 60 sampled pictures, mostly crops and masks that are fine, so they are not used to
pick work yet.

Acceptance (`src/cutout.test.ts`): `a cut-out names the picture it was cut from`, `a
cut-out record keeps the original provenance`, `the object box is where the alpha is`, `the
trim keeps a margin inside the picture`, `the object is placed where it showed in the
element`, `the visible part of a cropped picture`, `a side on the page edge is not an inner
side`, `the ground behind a picture is the top solid shape under it, else the page`, `colour
distance is CIE76 in L*a*b*`, `a circle or ellipse right behind a picture frames it`,
`shapes above a picture move its visible edge`, `the model is one of the cut-out models,
birefnet-general by default`.

Acceptance (`src/cutout-fix.test.ts`): `a text edit keeps every other byte`, `a deleted
key or item takes its comma with it`, `a new key copies the object's layout`, `the crop
shows just a part of the picture`, `rings are concentric circles without a role`, `a
transparent picture in a circle shrinks to its object`, `a masked picture becomes its
cut-out where the object showed`, `only a photo gets a shadow`, `an object off the page or
over text is skipped`, `a detail shown in a circle is skipped`, `a cut-out that drops
part of the picture is skipped`, `a side the object runs into fades unless it lies on the page edge`, `the shaped-pictures look and its tags go with
the last shaped picture`, `the edited text parses to the edited template`, `near-ground takes
plain rectangular pictures only`, `a see-through shape over the picture or text under it is
skipped`, `only the part the element showed is cut out`, `a near-ground picture becomes its
cut-out inside its old box`, `backing rectangles of the picture's size go`, `a cut-out name
is never taken twice`, `the object outside the shown part counts as hidden`.

## 14. Embedded pictures

A template names a picture in three places: an image's `src`, a page's `backgroundImage.src`
and a shape's `fillImage.src` (a picture fill, or the tile of a procedural texture, which keeps
its settings in `texture`; `scripts/picture-sources.mjs` lists them). Each takes
`asset:<file>`. Every loader resolves all three the same way: the app points them at
`pictureUrl(name)` (`resolveAssetRefs`) and the editor inlines them as data URLs when it opens a
template (`inlineTemplateImages`, so documents stay self-contained); the render tools
(`inlineAssetsForRender`) and the CLI (`designFromTemplate`) read the file from disk. A
background or fill whose picture cannot be loaded is dropped, leaving the page's or shape's
colour; an image becomes an empty frame.

**The limit.** A data URL of `ASSET_LIMITS.embeddedChars` (8 192) characters or more in a
picture source is an error (`embeddedPictureProblems` in `scripts/validate-core.mjs`). Below
that, small pieces drawn in place may stay inline: an SVG icon or band, a small texture tile
(after the move of 2026-11-01, 161 such sources in 45 templates, the longest 7 994 characters).

**Moving them.** `tools/images/extract-embedded.mjs` does it mechanically, with no AI:

```bash
node tools/images/extract-embedded.mjs (--all | <id…>) --plan <dir>        # what would move
node tools/images/extract-embedded.mjs (--all | <id…>) --labels <labels.json> --write
node scripts/build-index.mjs                                                # library + index
```

- It decodes every data URL over the limit; identical pictures (the same decoded bytes)
  become one file, across and within templates, and a picture already shipped with the same
  bytes (`library.json`'s `sha256`) keeps its name.
- A raster becomes WebP by the usual rules (`encodeWebp`: transparency and pixel size kept,
  quality 0.86, lowered for the 400 KB limit, the longest side at most 2400 px); a WebP within
  the limits is kept byte for byte. An SVG stays an SVG when it is safe and within 200 KB; a
  larger one (an SVG wrapping a big raster in a clip path) is drawn as WebP at the scale of its
  sharpest embedded raster, at most twice its size (sharp on a 2× screen). `--quality` lowers
  the WebP quality for a template that would go over the per-template budget.
- New pictures go on the open picture site, 2 (`--site`), named `img2-texture-<kind>-<hash>.webp`
  for a texture tile and `img2-<template short id>-<element id>.<ext>` otherwise (`page-<n>-background`
  for a page background; the hash is added when the name is taken).
- Each gets a manifest record: `method: extracted`, `extractedFrom` (the first template),
  `generator` "extracted from the template's embedded data", the template's `author` and
  `created` date, `CC0-1.0`, no prompt. A texture tile is `kind: texture` with the subject
  `abstract/texture-pattern`; any other picture takes its `kind` and subject from `--labels`
  (`{ "<name>": { "kind", "subject" } }`; `--plan` writes each one's original for labelling,
  by Codex looking at the pictures, as the other small batches were).
- The templates' data URLs become `asset:<file>`; nothing else in their files changes.

The run of 2026-11-01 moved 5,648 sources in 1,178 templates to 3,848 new pictures (3,743 texture
tiles, 105 others; 8.9 MB) and 46 pictures already shipped; those templates went from 505.5 MB
to 309.7 MB. One template, website-nonna-pina-gelato-tl010, went over the per-template budget
with its five clipped photos drawn at 2× and was re-run with `--quality 0.62` (1.47 MB). Tests: `src/extract-embedded.test.ts` (`finds data URLs of 8 KB or more in images,
backgrounds and fills, at any depth`, `names a texture by its kind and hash, any other picture
by its template and element`, `records where the picture came from, with no prompt, and the
validator accepts it`); `src/assets-validate.test.ts` (`rejects an embedded data-URL picture of
8 KB or more in an image, a background or a fill`, `allows a small inline icon or tile`, `a
background or fill picture may be a shipped picture, checked like an image`);
`src/assets-runtime.test.ts` (`resolves page backgrounds and picture or texture fills, dropping
one it cannot resolve`); `packages/artboard/src/utils/inlineImages.test.ts` (`inlines page
backgrounds and picture or texture fills, dropping one that failed`).

## 15. Pictures outside git

The pictures in `assets/img/` are not in git: they live in packs attached to GitHub releases,
and `packs.json` at the repository root pins each file to its SHA-256 and pack (the hosted fonts
work the same way; docs/spec/architecture.md, Large files outside git). `assets/manifest.json` and
the other records are edited through `bun run assets:edit templates` once packs.json pins them
(`tools/packs/README.md`). The picture sources in
`assets/src/` (PNG originals, source zips, code-art sources) are neither in git nor published;
without that folder the validator checks only that a code picture names its source.
Run these from the repository root:

- **After cloning:** `bun run assets:fetch`. `bun install` says when pictures are missing but
  does not fetch them. The downloaded packs stay in the machine's cache
  (`~/.cache/gladoffice/packs` on Linux, or `GLADOFFICE_PACKS_CACHE`), so a new worktree or clone
  extracts them without downloading again; deleting the cache only costs a new download.
- **After pulling:** `bun run assets:fetch` again. Files already on disk are kept, even when they
  differ from their pin; `--replace` takes the pinned bytes when someone regenerated a picture
  under the same name (`bun run assets:status` lists it as changed, and the build refuses it).
  `--replace` discards your own edits to pinned files.
- **After adding or changing pictures** (any tool above), before pushing:
  ```bash
  bun run assets:pack     # new packs in .cache/packs-out/<tag>/, pins in packs.json
  bun run assets:upload   # prints the gh commands; add --run to run them
  ```
  Commit `packs.json` with the templates only after the upload: CI fetches by its pins. The
  validator fails while a picture on disk is in no pack, and `bun run check:binaries` (CI)
  rejects a commit that adds a picture to git. `node tools/packs/packs.mjs prune <path>` unpins
  a file you deleted on purpose.
- Packs are append-only: a changed picture goes into a new pack, and old packs stay on their
  releases so older commits still build.
