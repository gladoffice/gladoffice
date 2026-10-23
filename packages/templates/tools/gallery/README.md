<!-- SPDX-License-Identifier: MIT -->

# TheGallery import

Turns a TheGallery site (MIT, Copyright (c) 2026 Kyle Provost) into a GladOffice website
template. The rules (ids, page split, captured pictures, content cleaning, credit,
translations) are in `docs/spec/template-semantics.md`, Imported website templates. The tool
does the mechanical half; you finish each site by hand, in its plan file, and look at the
result. Run everything from `packages/templates/` with `TMPDIR=~/.cache/gladoffice-e2e-tmp`.

TheGallery's checkout is found as `--root`, `GLADOFFICE_GALLERY_ROOT`, or a `TheGallery`
folder beside the repository (or beside its worktrees folder). Work files (the draft,
shots) go to `.cache/gallery/<site>/`. Nothing here runs at app run time.

## Commands

```bash
node tools/gallery/gallery.mjs serve [--port 4188]          # look at the sites yourself
node tools/gallery/gallery.mjs shots <site> --at 0,1800      # 1440×900 shots at scroll depths
node tools/gallery/gallery.mjs extract <site>                # DOM → .cache/gallery/<site>/draft.json
node tools/gallery/gallery.mjs snapshot <site> --element "<css>" --out <file.html> \
  [--remove "<css>,<css>"] [--note "Subject: …"]             # an inline SVG → a standalone source
node tools/gallery/gallery.mjs build <site> --force          # draft + plan → templates/<id>.json
node tools/gallery/gallery.mjs compare <site> --out <dir>    # contact sheet: the site vs ours
```

- **extract** opens the site at 1440 × 900 with reduced motion (final states), runs the
  plan's `prepare` script (open accordions, set a HUD to its end), and records every text
  block (runs with their computed styles and line boxes), every box with a fill, border or
  plain gradient, every `::before`/`::after` with a box (made real for measuring), and every
  inline SVG shape and text, converted to native shapes (paths in their own 0-100 box,
  arcs as curves, hatching clipped to convex clip paths, runs of one style merged) and
  texts. Fonts map to hosted families (`fonts.json`; every gallery family is hosted), a
  `font-stretch` becomes `fontStretch` where the family has a width axis, and a weight
  stays as the site has it when the family ships it or a variable face covers it (else the
  nearest shipped one). A one-line text whose
  runs differ in colour, size or tracking becomes one text per run (template runs carry
  only family, weight and width). It prints a report: fixed layers, canvases, CSS
  backgrounds and SVG filters and patterns it could not convert, font substitutions,
  clamped weights and widths. Those are the hand work.
- **snapshot** copies one inline SVG, its computed styles and the gradients, patterns,
  filters and clip paths it uses into a standalone HTML page, without its text and the
  parts named by `--remove`, in the state the site shows with reduced motion. Render it
  with `art.mjs` (below).
- **build** restacks the draft's sections into the plan's pages (header on top, footer at
  the end of every page), maps `#anchors` to page links, applies the plan's content
  replacements, writes the credit (`source`), notes and metadata, runs the plan's `finish`,
  lists every colour in `palette`, then fills roles and decoration kinds
  (`infer-roles`, `infer-deco`). The template is a build product: change the plan, not
  the JSON, and rebuild.
- **compare** shoots the site at the plan's `compare` depths (with `prepare` applied) and
  renders our pages with the editor's renderer (`GLADOFFICE_RENDER_URL` reuses a running
  artboard dev server), side by side, one row per depth.

## The plan file

`sites/<site>.mjs` exports the site's decisions (see `betonbrut.mjs`, `nordlys.mjs`):

| key                                   | what                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `prepare`                             | JavaScript run in the site before extracting and shooting: the state the template shows               |
| `name`, `description`, `tags`, `author` | metadata; `i18n` stays `null` until the translator writes it (the build marks placeholders)         |
| `styles`, `looks`                     | picker styles and looks (AUTHORING.md)                                                                 |
| `header`, `footer`, `pages`           | section keys (from the extract report) and the pages: `{ id, name, role, sections }`                   |
| `links`                               | `#anchor` → page id                                                                                    |
| `crop`                                | section key → `[from, to]` in its own pixels (a negative `from` leaves room for the header)           |
| `drop`                                | element ids, or `{ section, id, cls, data, type, svg }` regular expressions on the draft               |
| `replace`                             | the content cleaning: `{ from, to }`, a string or a RegExp (spec, Content cleaning)                    |
| `roles`                               | element id → role, on every page that has it: display type the role inference would take for body or UI text (AUTHORING.md, Web type scale) |
| `notes`                               | planned effects, font gaps, what is not carried (spec, Identity)                                       |
| `compare`                             | `{ at, page, y, label }`: the site's scroll depth and the place in our page that shows the same        |
| `finish(t, { draft, plan })`          | the hand edits as code: pictures, motion, groups, roles; helpers in `kit.mjs`                         |

## One site, step by step

1. Read the study note (`gallery-study/sites/<site>.md`) and the site's HTML, CSS and JS.
2. `extract`; read the report. Write the plan's pages, links, crops and replacements
   (check every name, address, number and credit against the spec's cleaning rules).
3. Pictures, only for what shapes cannot draw:
   - an SVG drawing with filters or patterns: `snapshot`, then
     `node tools/images/art.mjs <file.html> --name <site>-<what> --size WxH --scale 1.5 --transparent --kind illustration --license MIT --credit "TheGallery/<site> (MIT, Copyright (c) 2026 Kyle Provost)" --author "<model>"`;
   - a canvas or WebGL scene: port its drawing code into a standalone HTML source
     (`nordlys-sky.html`: the three.js shader as raw WebGL, the frame frozen), then the same
     `art.mjs` call;
   - CSS noise or textures: a small SVG or canvas source (`betonbrut-grain.html`).
   Keep each picture under 400 KB and the template under 1.5 MB.
4. `build --force`, `node scripts/validate.mjs <id>`, `node tools/render.mjs <id> --scale 0.5`;
   look at every page.
5. Motion and roles in `finish` (docs/spec/motion.md 9.11, 9.13, 9.14): reveals as the
   site's; a pinned stage is `pin-scrub` on its section with `scroll-scrub` steps in the
   site's windows of the pin (`of` an entrance; the effect's own params are written `of.` and their
   name: `{ of: 'wipe', 'of.from': 'bottom' }`; `of-from` is read too, motion.md 9.24); a fixed canvas or header is
   `fixed-backdrop`; a hero that fades is `scroll-fade`; numbers bound to the scroll are
   `scroll-value`; a shader hero is `shader-bg` on the captured picture (live over it, the
   picture at rest). Group what reveals together (`wrap`) to stay within 24 moving
   elements a screen; write what is not carried into `notes`.
6. `compare`, look at the sheet, fix, again until close.
7. `node tools/translations.mjs extract <id> --lang <l> --out <dir>` for each language but
   the template's own, for the translator (TODO.md).

The two pilots took about three hours each including the tool; a site with a canvas hero
and no new technique should take about one to two hours.
