# Template Artwork Guide

How to give a template real images: where they come from, how to make them beautiful, and the
rules the validator enforces. Read [AUTHORING.md](AUTHORING.md) first for the template schema.
Commands below run from `packages/templates/`.

## 1. Why images matter

A gallery is judged at thumbnail size, in half a second. A layout with a striking image reads as
_finished_; the same layout with grey placeholder frames reads as a wireframe. Images are also where a
template gets its personality: the material world of its subject — salt marsh at dawn, glazed
porcelain, hand-dyed alpaca yarn — is what makes it feel made for someone.

Two kinds of image element can live in the same template:

- `"src": ""` — an empty **photo frame** the user fills with their own picture (their product, their face).
- `"src": "asset:<file>"` — **artwork shipped with the template**, stored once in `assets/img/`.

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
  blows up the context of every agent that reads the file, and diffs become unreadable). `http(s)` and
  relative URLs are rejected.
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
- Mix shipped artwork with empty photo frames where the user obviously brings their own picture
  (team portraits, product shots).

## 9. Provenance

`assets/manifest.json` records every file in `assets/img/`:

| field                        | meaning                                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `kind`                       | `photo` · `illustration` · `texture` · `pattern` · `graphic`                                   |
| `method`                     | `native` (agent's own image tool) · `api` (`gen.mjs`) · `code` (`art.mjs`)                     |
| `generator`                  | tool/model, e.g. `openai:gpt-image-2.5-sunburst`, `code-art (html) rendered in Chromium`       |
| `prompt`                     | exact prompt — required for `native` and `api`                                                 |
| `source`                     | code source path relative to `assets/`, e.g. `src/tidal-marsh-dawn.html` — required for `code` |
| `author`                     | the model that made the image                                                                  |
| `license`                    | default `CC0-1.0`                                                                              |
| `createdAt`                  | `YYYY-MM-DD`                                                                                   |
| `width` · `height` · `bytes` | measured by the tools; the validator re-checks them                                            |
| `description`                | optional alt-text style description                                                            |

The tools fill this in — don't edit sizes by hand. Never pass off a copyrighted image as generated;
only CC0 or self-generated images go into the store. API keys are never written to the manifest or logs.
The picture library adds fields to some records (section 11).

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
- **Shape**: the template's mood (`styles`, `tags`, name, category) picks a family: playful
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

## 11. Style pictures (picture library)

The picture library (`docs/spec/stylepick.md`, Picture library) ranks every template picture
by how well its subject and style match a slot. Besides the template pictures it holds the
**style pictures**: for every visual style a still life (`still`) and a landscape (`scene`),
and for the styles that draw people a reader by a window (`person`), all 1200×800, made in
byeskills (Codex and Dot) and reviewed one by one there. 2,549 were imported on 2026-10-20:
1,085 still, 1,085 scene, 379 person.

- **Files**: `assets/img/<style>--<theme>.webp`, the name the style picker uses
  (`<style>--<theme>`, with `.webp` for `pictureUrl`); no `img<N>-` prefix, so they are on
  `img0`. Each has a 600×400 thumbnail of the same name in `assets/img/thumb/`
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

  Template pictures get `styles`, `subject` and `palette` the same way when the library
  records them (stylepick step 6).

- **Import**, incremental and idempotent:

  ```bash
  node tools/images/import-style-pictures.mjs <stimuli manifest.json> <folder>... [--sources <dir>] [--dry-run]
  ```

  Each folder holds `<id>.webp` and `thumb/<id>.webp`; the first folder that has a row's
  picture serves it. `--sources` holds the SVG sources of rows made in code. The tool first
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
