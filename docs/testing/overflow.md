<!-- SPDX-License-Identifier: Apache-2.0 -->

# Overflow walk

Finds interface text, and text the user can enter, that is cut without an ellipsis, overlaps,
spills out of its box or breaks the layout. A report, not a gate: run by hand or on GitHub
(`.github/workflows/overflow.yml`), never in the push set.

## Run it

```bash
# a dev server of the checkout, then the walk:
(cd apps/web && bunx vite --config vite.config.ts --port 4351 --strictPort &)
GLADOFFICE_TEST_URL=http://127.0.0.1:4351 GLADOFFICE_OVERFLOW_KINDS=sheets \
  bunx playwright test -c e2e/web/overflow.config.ts
bun e2e/web/overflow-report.ts ../tmp/overflow
```

| variable                      | default                                 | meaning                                                                    |
| ----------------------------- | --------------------------------------- | -------------------------------------------------------------------------- |
| `GLADOFFICE_TEST_URL`         | `http://127.0.0.1:4351`                 | a dev server; a build does not work                                        |
| `GLADOFFICE_OVERFLOW_OUT`     | `../tmp/overflow/` next to the checkout | where the finds and crops go                                               |
| `GLADOFFICE_OVERFLOW_KINDS`   | all                                     | a comma list of editors and shell pages                                    |
| `GLADOFFICE_OVERFLOW_MINUTES` | `13`                                    | the most time for one editor at one width; `0` shows each only as it opens |
| `GLADOFFICE_OVERFLOW_SHARD`   | `1/1`                                   | `2/5`: the second of five shards                                           |

It needs the Noto Sans family on the system (`fonts-noto-core`, `fonts-noto-cjk`).

On GitHub five shards first show every editor and page as it opens (`overflow/first/`), then walk
each for 13 minutes at most. A whole walk of a large editor takes 30 to 60 minutes: start the
workflow by hand with `minutes` and a few `kinds`, as a shard ends after five hours.

## Variants

Every surface is shown in English and in five variants:

- `widest`: for each key the widest of the 21 translations, in pixels in headless Chromium
  with the Noto Sans family;
- `word`: for each key the translation with the widest unbreakable word;
- `hi`, `th`, `ar`: the real Hindi, Thai and Arabic dictionaries.

The first two take whole translations, so placeholders stay valid. `overflow-dump.ts` reads every
dictionary; `overflow-variants.ts` chooses and answers the dev server's requests for the French
(`widest`) and German (`word`) dictionary files with the chosen texts. On a dev server every
dictionary is a file of its own, whichever way its editor loads it; the small tables that hold all
languages in one file get their two entries replaced in the same answer. The product holds no hook,
and nothing reaches a build. Univer's own panels keep their real French and German packs.

The walk compares the texts of each variant with the English ones. A text that stays English and
is not the same in the dictionary is listed in the part's `english`: `known` when a dictionary has
it (it did not follow the live switch), else hard-coded or the user's own.

## Surfaces

`overflow-walk.ts` finds menus, tabs, folds, dialogs and popovers by what the controls say of
themselves, with the UI sweep's clicking and deny-list ([`ui-sweep.md`](ui-sweep.md)), level by
level, four deep, then the context menus of one of each kind of row, tab and canvas, then the same again with
a table, a picture or a shape selected (`overflow-samples.ts`). A surface stays open through the
language switch; one that closes is opened again in that language. What it did not open is listed
in `missed` with the reason. The report also counts the components that draw a menu, a dialog or a
popover, in the source and as seen on the page. The shell reports paths from `apps/web/`,
so `src/components/BarMenu.svelte` counts as `apps/web/src/components/BarMenu.svelte`.

## Long content

`overflow.content.walk.ts` opens files whose own name and inner names (sheet, defined name, layer,
page, section, track, bookmark, style, font, comment author, form field, attachment, chapter,
folder) are long: many words, and one word of 120 characters, each cut to its format's limit. In
the other walks every text field of an open dialog gets both texts once.

## Detector

`measureOverflow` (`overflow-detector.ts`) reads each visible text's own line boxes against the
boxes that cut them, with the height of its real letters. An ellipsis whose full text a tooltip or
label gives, a scrollable box, text for screen readers and document content are no faults. A second
pass spaces the letters 10 % wider, as another system font would; what only it finds is marked
`wide`. `overflow.detector.walk.ts` proves it on planted faults and correct look-alikes. It does
not see text drawn on a canvas or by CSS `content`.

The detector also checks the whole box of a dialog, menu or popover, even when none of its text
is in sight. Any part outside the window that scrolling cannot bring into view is an `offscreen`
find. It is P1 if the close button or more than half the area is out of reach, otherwise P2.

## Output

`parts/<editor>-<width>.json` per walk, `crops/`, and from the report script `finds.jsonl` (one
find a line), `groups.json` and `GROUPS.md`: the finds by cause, that is by component line and
kind, one text of one editor counted once for all languages, widths and surfaces. P1: a control cannot be reached; P2: text cut or overlapping; P3: an ellipsis without the
full text, a field's hint, or only with wider letters. A person looks at the crops before a group
counts.
