<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# PowerPoint decks (`slides`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `slides` (.pptx).

## Commands

- `gladoffice create --type pptx --ops <file> --out <path>`: New deck from a list of slide ops
- `gladoffice create --type pptx --spec <dir|file> [--outline <file>] --out <path> [--audit]`: New deck from page spec files (one per slide, name order) or one deck spec file: px-positioned text, shapes, images, native charts and tables (the designed-deck path, see below)
- `gladoffice slides read <pptx> [--slide n] [--full | --max-chars n] [--layouts] [--units in|cm|pt|px] [--texts]` / `gladoffice slides apply <pptx> --ops <file> [--dry-run] [--mode strict|best-effort]`: Inspect ids, geometry (`box` and `size` in EMU, or converted with `unit` named when `--units` is given) and text previews (clipped to 300 characters, ending in `…(+n chars)` with `truncated: true`; `--max-chars` moves the cap, `--full`: whole text, every table row, speaker notes), then edit with ops. Text elements carry `effective` (first run's font size/family/color/bold/italic and paragraph align) with `src` naming where each value comes from (`run`, `paragraph defRPr`, `shape lstStyle`, `layout placeholder`, `master placeholder`, `master titleStyle`/`bodyStyle`, `presentation defaultTextStyle`, `theme major`/`minor`); `setFont` writes the run level and overrides all of them, `applyTheme` changes the theme fonts and colors. `--texts` lists every text with an id, to translate and write back with the op `writeTexts`. Elements with a hyperlink carry `link` (`url`, `slide` jump or a PowerPoint `action`)
- `gladoffice slides audit <pptx> [--slide n]`: Geometry audit (`out_of_bounds`, `off_slide`, `text_overflow`, `text_overflow_width`, `overlap`, `picture_distorted` = box aspect off the cropped source by >5%): `issues[]` with a `code`, `level`, `path` (`s_n/e_*`) and, except for overlap, a `suggest` `setTransform` op you can pass to `slides apply` as is
- `gladoffice slides check <deck.pptx>`: what keeps a deck from people who hear it or see little (`no_slide_title`, `missing_alt_text`, `table_header`, `low_contrast`, `reading_order`…), each with the op that settles it in `suggest` where there is one
- `gladoffice slides check <outline.json|page.json> [--page n]` / `gladoffice slides replace <pptx> --slide n --spec <page.json>`: Validate a deck outline (exit 1 on errors) or build-and-audit one page file and check it against its outline entry and style.md; rebuild one slide from its page file, other slides untouched

## Which command

| Task                                                    | Command path                                                                                                                                        | Not for                                                                                  |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A presentation from a brief, however short              | `guide slides design` → `style.md` + `outline.json` → `slides check` per page → `create --type pptx --spec` → `slides audit` → `slides read --full` | editing a deck that exists (`slides apply`); a fixture deck (`create --type pptx --ops`) |
| Change text, a picture or one slide of an existing deck | `slides read` → `slides apply --ops` → `slides audit` → `slides read`                                                                               | restyling the whole deck (`applyTheme` op, or rebuild through the staged path)           |

## Behaviour to know

- **PowerPoint (`slides`)**: picture ops (`addPicture`, `replacePicture`, `addMedia`, `setImageFill`, `setBackground`) take a local path or data URL in `bytes`; `pasteSlide` with `from` (another .pptx) and `slide` reuses a slide of another deck (`mode: "source"` keeps its formatting). `setText` runs inherit the element's first run style unless a field is set explicitly (`bold: false`). Ops in one batch run in order, so a later op may target a slide an earlier op added; strict (the default) writes nothing unless every op applied; `--mode best-effort` writes the valid ops and answers `partial`. Created elements get new `e_*` ids: run `slides read` again before targeting them. Every EMU length field also takes a string with a unit suffix: `"2.54cm"`, `"1in"`, `"10mm"`, `"12pt"`, `"96px"`.

## Pitfalls

| Pitfall                                                                                                        | Rule                                                                                               |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| EMU fields (`offset`, `box`, `dx`/`dy`, `wEmu`/`hEmu`, `colWidthsEmu`, `insets`) take integers or unit strings | Do not multiply by 914400 yourself; `slides read` returns EMU integers. Designs are px, never EMU. |
| Deck specs are px on a 1280×720 canvas; slide ops are EMU                                                      | Never mix the two in one file.                                                                     |

## Designing a deck

Whenever the user wants a presentation, however short, do not hand-place ops: follow the staged pipeline the GladOffice app itself uses. You are the model, gladoffice is the engine, and each stage is a file the CLI checks before the next one starts. Ops (`create --ops`, `slides apply`) are for editing a deck that already exists.

1. `gladoffice guide slides design` once per session, then `gladoffice guide slides spec`. Plan photo-free pages unless the user gave you pictures.
2. Make a folder for the deck. Write the style sheet to `deck/style.md` (colors, fonts, layout variants, one sentence of style). Then the outline to `deck/outline.json` (core hook + one entry per page: title, type, layout, brief with real figures, image_queries) and run `gladoffice slides check deck/outline.json --json`; fix every error before going on.
3. One page per step: re-read `deck/style.md` and the page's outline entry, resolve its photos, write `deck/pages/NN.json` (one page object echoing the entry's `title`, `type`, `layout`), run `gladoffice slides check deck/pages/NN.json --json`; it finds `outline.json` and `style.md` one folder up and checks the page against entry N and the palette. Fix until `detail.audit`, `detail.outline.findings` and `detail.style.offPalette` are empty, then the next page. Never write several pages in one file or one step.
4. `gladoffice create --type pptx --spec deck/pages --outline deck/outline.json --out deck/deck.pptx --audit --json` (refuses to run while an outline page has no file or a page disagrees with its entry). Read `detail.audit`, look at the slides (`gladoffice render deck/deck.pptx --out deck/shots`); fix a page in its file and `gladoffice slides replace deck/deck.pptx --slide n --spec deck/pages/NN.json --json`. At most two fix rounds.
5. `gladoffice slides read deck/deck.pptx --full --json` to confirm the text, then report the path. Photos come from local files the user gave you; never draw a grey box in place of a photo. Figures come from the user's material; say so when a number is illustrative.

## Editing an existing deck

A rewrite of one slide, a new title, a swapped picture: use ops, not the staged pipeline, and keep the deck's own design.

1. `gladoffice slides read deck.pptx --slide n --full --json` for the element ids and the current text.
2. `setText` on the existing element (runs you leave unstyled inherit the original font, size and color), `addElement` / `addPicture` for new content, `deleteElement` for what goes. Write with `--out` when the user wants the original kept.
3. `gladoffice slides audit deck.pptx --slide n --json` after the edit: a longer sentence in the same box overflows; apply the `suggest` ops it returns (they grow or move the box).
4. Ids of edited elements change: run `slides read` again before a second round of ops.

## Reading a deck

- pptx: `gladoffice slides read file.pptx --full --json` for every slide's text, tables and speaker notes.

## Before you say "done"

Three lines per artifact, every time:

| Artifact | 1. Check                                                                                | 2. Re-read                                                                     | 3. Report                                    |
| -------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------- |
| Deck     | `slides audit deck.pptx --json` → `detail.issues` empty (apply `suggest` ops otherwise) | `slides read deck.pptx --full --json`: every slide says what the outline meant | The `.pptx` path and anything you left as is |

## Example

Deck from ops (an existing deck's edits, or a fixture; a presentation for a person goes through the staged path above):

```json
[
  {
    "op": "addElement",
    "target": { "slide": 0 },
    "kind": "textbox",
    "offset": { "x": 914400, "y": 685800, "cx": 7315200, "cy": 914400 },
    "paragraphs": [{ "runs": [{ "text": "Q3 Review", "bold": true, "fontSize": 36 }] }]
  },
  { "op": "addBlankSlide", "target": { "slide": 0 } }
]
```

```
gladoffice create --type pptx --ops deck.json --out q3.pptx --json
```
