<!-- SPDX-License-Identifier: Apache-2.0 -->

# Take GladOffice, or a part of it, and make it yours

GladOffice is one product made of many: a Word editor, a spreadsheet, a PDF editor, a music
editor, a subtitle editor and more. You may take all of it or one part, change it, give it your
own name and publish or sell it. You do not have to ask.

This page is for people. The exact commands, the code of a small page around one editor and the
lists of files are in [FORKING-AGENTS.md](FORKING-AGENTS.md), written for a coding agent. A good
first prompt is:

> Read docs/FORKING.md and docs/FORKING-AGENTS.md of GladOffice. I want only the subtitle editor,
> called CueDesk, in English and German, without AI. Follow the guide, and tell me what you leave out.

## Two ways

1. **Fork everything and take away what you do not want.** You keep the start page, tabs, recovery
   after a crash, themes, the desktop app, and our updates by a normal Git merge. Choose this for
   several editors, or for one of the big ones: Docs, Sheets, PDF, Slides and Design, SVG, Image, Audio.
   They need 40 to 55 other packages, so little is saved by copying them out.
2. **Copy the folders of one part** into a new project and write a small page around it. You get a
   small, quick project, but tabs, recovery and a file list are then yours to write. Choose this
   for the small ones: Subtitles, Music, Code & Text, 3D and most viewers.

`node tools/parts.mjs subtitles` (or any other app or package) prints what a part needs: the
packages, the folders outside them, the data that is not in Git, and an import that pulls in each
of the biggest pieces. The Audio editor, for example, needs the whole design editor and 23 more
packages for the names of its sounds. `--json` gives the same to a program. The parts are not on npm and will not be for
now; you copy source code.

## The parts

"Other packages" is what the part cannot run without. "What brings the most" names the packages
that pull in the most others: if nothing you keep imports it any more, those go too. The last column is data that
`bun run assets:fetch` downloads, or that is built; you need it only for the features that use it.

<!-- parts-table:begin -->

| Part                       | Other packages | What brings the most                                | Data and built files                                                                                                                      |
| -------------------------- | -------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/audio`               | 19             | ui (+4)                                             | tts, stt, inpaint, colorize, denoise, larger, music-scores                                                                                |
| `apps/code`                | 19             | markdown-docx (+3)                                  | fonts, dict                                                                                                                               |
| `apps/desktop`             | 74             | apps/web (+52), ai-web (+3), apps/svg (+2)          | img, fonts, models, svg-library, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, pdf, xlsx-wasm |
| `apps/docs`                | 56             | artboard (+9), ai-web (+4), apps/svg (+3)           | img, fonts, models, svg-library, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, xlsx-wasm      |
| `apps/extension`           | 1              |                                                     |                                                                                                                                           |
| `apps/music`               | 15             | ui (+4)                                             | fonts, music-scores, dict                                                                                                                 |
| `apps/pdf`                 | 53             | artboard (+15), apps/svg (+5), ai-web (+4)          | img, fonts, models, svg-library, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, pdf, xlsx-wasm |
| `apps/scene3d`             | 16             | ui (+4)                                             | models                                                                                                                                    |
| `apps/sheets`              | 49             | artboard (+19), ai-web (+3), apps/scene3d (+2)      | img, fonts, models, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, xlsx-wasm                   |
| `apps/styles-site`         | 77             | apps/web (+13), apps/svg (+2), ai-web (+2)          | img, fonts, models, svg-library, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, pdf, xlsx-wasm |
| `apps/subtitles`           | 13             | ui (+4)                                             |                                                                                                                                           |
| `apps/svg`                 | 52             | artboard (+16), ai-web (+4), apps/code (+2)         | img, fonts, models, svg-library, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, xlsx-wasm      |
| `packages/artboard`        | 44             | ai-web (+5), apps/scene3d (+2)                      | fonts, models, tts, stt, translate, inpaint, colorize, denoise, larger, music-scores, geo, dict, xlsx-wasm                                |
| `packages/cli`             | 71             | artboard (+3)                                       | img, fonts, models, svg-library, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, pdf, xlsx-wasm |
| `packages/ebook`           | 17             | markdown-docx (+3)                                  | fonts, dict                                                                                                                               |
| `packages/image-editor`    | 46             | templates (+21), artboard (+20), ai-web (+4)        | img, fonts, models, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, xlsx-wasm                   |
| `packages/viewer-archive`  | 11             | viewer-kit (+6), ui (+5)                            |                                                                                                                                           |
| `packages/viewer-cad`      | 11             | ui (+5)                                             |                                                                                                                                           |
| `packages/viewer-calendar` | 11             | ui (+5)                                             |                                                                                                                                           |
| `packages/viewer-email`    | 13             | ui (+4)                                             | fonts, dict                                                                                                                               |
| `packages/viewer-font`     | 13             | ui (+4)                                             | fonts, dict                                                                                                                               |
| `packages/viewer-hex`      | 11             | viewer-kit (+6), ui (+5)                            |                                                                                                                                           |
| `packages/viewer-model`    | 12             | ui (+5)                                             |                                                                                                                                           |
| `packages/viewer-notebook` | 14             | ui (+4), viewer-email (+2)                          | fonts, dict                                                                                                                               |
| `packages/viewer-paged`    | 48             | image-editor (+35), templates (+20), artboard (+19) | img, fonts, models, tts, stt, translate, inpaint, colorize, denoise, larger, motion, music-scores, geo, dict, xlsx-wasm                   |
| `packages/viewer-video`    | 13             | ui (+4)                                             |                                                                                                                                           |

<!-- parts-table:end -->

What each of them is, where it starts and how to run and test it: [FORKING-AGENTS.md](FORKING-AGENTS.md#the-parts-one-by-one)
and the part's own `README.md`. Two are not in the table: `apps/web` is the shell that holds all of
them (start page, tabs, files), and `apps/mobile` is a project for phones that is not released. `packages/artboard` is the editor behind Slides, Design, Website &
App and Video. Packages such as `docx-engine`, `pptx-engine`, `xlsx-gateway`, `subtitles-core` and
`music-core` have no interface at all: they read, change and write files, also in Node
([npm-packages.md](developers/npm-packages.md)).

## Recipes

Tried means that somebody followed the steps to a working program.

| You want                 | Do this                                                                                                                              | Tried                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| Only the subtitle editor | Way 2. 14 packages; the finished site is 3.4 MB                                                                                      | yes, 2026-12-31        |
| Only PDF                 | Way 1, and keep the kind `pdf`                                                                                                       | no                     |
| Only Docs and Sheets     | Way 1, and keep `docs` and `sheets`. Sheets needs the spreadsheet engine, built with Rust                                            | no                     |
| One editor less          | Way 1: hide it, or remove it completely                                                                                              | the type check only    |
| Your name and logo       | See [Name, logo and colours](FORKING-AGENTS.md#name-logo-and-colours)                                                                | in the subtitle editor |
| Your own addresses       | See [Addresses](FORKING-AGENTS.md#addresses). A web build loads nothing from us; links and the desktop app need work                 | no                     |
| Fewer languages          | Way 2: delete the language files. Way 1: see [Languages](FORKING-AGENTS.md#languages)                                                | in the subtitle editor |
| No AI                    | Way 2: there is none until you add it. Way 1: nothing is sent until a user sets up a provider; there is no switch that builds it out | in the subtitle editor |

## What stays and what may change

- **Stable:** the file formats ([docs/format](format/README.md)). From Alpha on, a file written by
  one version opens in every later one of the same major version.
- **Stable from 1.0:** the command line, the MCP tools and the names of their operations. Until then
  a change is listed in the changelog ([agent-connector.md](spec/agent-connector.md)).
- **May change any day:** everything else, above all the functions between packages, the settings of
  the build and the look. We do not keep old versions of them working for forks.

If you change a file format, please give it a name and an extension of your own. A `.glad` file that
GladOffice cannot open helps nobody.

## Keep getting our updates

We are in the same position ourselves: our Word, Excel and PowerPoint engines come from GenOffice,
and we take its updates ([UPSTREAM.md](../UPSTREAM.md)). What works for us:

- Put your code in packages of your own. A new file never conflicts.
- Where our code must call yours, change one line there, not twenty.
- Do not rename, move or reformat our files.
- Take our releases one after another with a merge, not a rebase, and run the tests after each.

[FORKING-AGENTS.md](FORKING-AGENTS.md#updates) has the commands for both ways.

## Licence

This is a summary and not legal advice. The licence texts decide: [LICENSE](../LICENSE) and
[NOTICE.md](../NOTICE.md).

| What                                                 | Licence                         |
| ---------------------------------------------------- | ------------------------------- |
| Code, and the text in the app                        | Apache-2.0                      |
| Templates (`packages/templates`)                     | MIT                             |
| Pictures, SVG artwork, music scores, prompts to copy | CC0-1.0                         |
| Text only on our websites (Help, style descriptions) | CC BY-SA 4.0                    |
| Fonts, AI models, third-party libraries              | their own, each a different one |

### What Apache-2.0 asks of you

When you pass on the code or a program made from it, changed or not (section 4):

1. **Give a copy of the licence** (`LICENSE`) with it.
2. **Say in each file you changed that you changed it**, in a way people notice. We write
   `Modified by GladOffice.` below the licence line of a GenOffice file; write the same with your
   name. Leave our line and theirs.
3. **In source code, keep the notices that are there**: copyright, patent, trademark and attribution
   notices, except those of parts you left out. So keep the `SPDX-License-Identifier` lines too.
4. **Pass on the attribution notices in `NOTICE.md`** that belong to the parts you use: in a NOTICE
   file, in the documentation, or on a page such as About or Licences where such notices usually
   stand. For our code that is the block "GladOffice, Copyright 2026 Tom Chen and GladOffice
   contributors". If you take anything that comes from GenOffice, also the block "GenOffice,
   Copyright 2026 Mainfunc, Inc." Nearly every part does: `ui`, `i18n`,
   `agent-core` and the Office engines hold GenOffice code. Take along the entries for the fonts,
   models and libraries you use too.

You may put your own copyright on your changes and give them other terms. You need not publish your
source code.

### Other parts

- **Templates:** keep the text of `packages/templates/LICENSE` with them.
- **Pictures, scores and prompts under CC0:** nothing is asked.
- **Text of our Help and Styles sites (CC BY-SA 4.0):** if you publish it, name GladOffice as the
  source, link to it and to the licence, say what you changed, and put your changed text under the
  same licence. Text of your own avoids all of this.
- **Fonts:** most are under the SIL Open Font License. Keep the `OFL.txt` beside them, do not sell a
  font by itself, do not use a reserved name for a changed one, and leave a changed one under the
  same licence.
  [ASSET-MODIFICATIONS.md](../ASSET-MODIFICATIONS.md) says what we changed; keep the entries of what
  you take.
- **AI models:** each has its own licence, named in `NOTICE.md` and beside its files. `NOTICE.md`
  also says which were trained on pictures offered for research only: read that before you sell.
- **The AAC encoder** in `packages/audio-core` is under Fraunhofer's licence: its full text goes with
  it, the source code must be available free of charge, no copyright fee may be charged for it,
  Fraunhofer's name may not advertise your product, and it grants no patent licence. If you do not
  need it, leave out `packages/audio-core/src/encoders/fdk_aac.wasm` and what loads it (`fdk-aac.ts` beside it).
- **A licence file inside a part** (`LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `MICROSOFT-LICENSE.txt`
  and the like) stays with it.
- **Code under MPL-2.0:** mediabunny (sound and video files, from npm), the font decoder in
  `packages/pptx-engine/src/vendor/mtx` (it comes with `ui`, so with nearly every part), resvg in the
  command line, and the optional LibreOffice converter. Say where the source code is, leave these
  files under MPL-2.0, and publish the changes if you change them.
- **The desktop app** also carries spelling dictionaries (most under GPL, LGPL or MPL, as you choose)
  and, on Linux, LGPL libraries. `NOTICE.md`, "Desktop app", says what goes with them.
- **Libraries from npm:** your program must carry their notices. The full web build writes them to
  `licenses/THIRD-PARTY-NOTICES.txt`. In a page of your own, switch on Vite's `build.license`, and
  add by hand what is not an npm package: fonts, models and WebAssembly files.

### The name and the logo

Apache-2.0 gives no right to our name, logo or other marks, except as needed to say where the
work comes from and to reproduce the NOTICE (section 6). "Based on GladOffice" is fine. An
app called GladOffice, or one with our logo, is not covered.

### What we would like

This is a wish, **not a condition of the licence**. Please give your product a name and logo of its
own, so that people know who made it and whom to ask. And please write in About or in the README:

> Based on [GladOffice](https://github.com/gladoffice/gladoffice)
