<!-- SPDX-License-Identifier: Apache-2.0; Modified by GladOffice. -->

# Shared bundled fonts

Font files that more than one app ships. Each app used to carry its own copy;
keeping a single set here means one download per package, one licence record,
and one place for the build-time patch to write to.

| Font                                 | Files                                                | License    | Used by                               |
| ------------------------------------ | ---------------------------------------------------- | ---------- | ------------------------------------- |
| Carlito GO                           | `Carlito-*.ttf`, `Carlito-*.woff2`                   | OFL 1.1    | docs, sheets, pdf, slides             |
| Caladea                              | `Caladea-*.ttf`, `Caladea-*.woff2`                   | Apache-2.0 | docs, sheets, pdf, slides             |
| Liberation Sans, Serif, Mono         | `Liberation{Sans,Serif,Mono}-*.ttf`, `-*.woff2`      | OFL 1.1    | docs, sheets, pdf, slides             |
| Noto Sans CJK SC (GB2312 subset)     | `NotoSansCJKsc-Regular-subset.woff2`                 | OFL 1.1    | docs, sheets                          |
| Noto Sans Arabic (subset)            | `NotoSansArabic-Regular-subset.woff2`                | OFL 1.1    | docs, sheets                          |
| Inter (upright slices)               | `Inter-*.woff2`, `Inter-OFL.txt`                     | OFL 1.1    | every app's interface (`--font-ui`)   |
| JetBrains Mono (upright Latin slice) | `JetBrainsMono-latin.woff2`, `JetBrainsMono-OFL.txt` | OFL 1.1    | every app's interface (`--font-mono`) |

`ui.css` registers Inter and JetBrains Mono for the interface tokens; the app's page,
`editor.html` and the sites import it beside `tokens.css` (docs/spec/shell.md, One UI font).

"Carlito GO" is Carlito 1.103 (LibreOffice's metric-compatible Calibri
substitute) with Vietnamese stacked diacritics rebuilt by
`tools/patch-carlito-vi.py`, renamed per OFL 1.1 §2 ("Carlito" is a Reserved
Font Name). Caladea and Liberation are the unchanged LibreOffice files. The full OFL
text lives in `apps/docs/src/renderer/fonts/LICENSE-OFL.txt`
and the per-font notes in `apps/docs/src/renderer/fonts/README.md`.

Each `.woff2` file is the lossless WOFF2 encoding of the `.ttf` beside it
(`node packages/fonts/tools/woff2.mjs`; run it again after `tools/patch-carlito-vi.py`).
Browsers draw the WOFF2 file; code that needs TrueType bytes (the PDF exports'
embedded faces, metric tests) reads the `.ttf` (docs/spec/fonts.md, Bundled
metric-compatible faces).

`office.css` registers the faces Docs and Sheets both draw: the Office faces above
and the two script subsets (`Noto Sans CJK GO`, the CJK-range view of the CJK subset,
and `Noto Sans Arabic`). Both apps import it as `@gladoffice/ui/fonts/office.css`;
the Docs-only aliases stay in `apps/docs/src/renderer/fonts/fonts.css`. The subsets
are described in `apps/docs/src/renderer/fonts/README.md` (CJK and Arabic fallback).

Reference the files through the package export, from CSS or from an asset import:

```css
src: url('@gladoffice/ui/fonts/Carlito-Regular.woff2') format('woff2');
```

```ts
import carlitoRegular from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url' // PDF embedding
```
