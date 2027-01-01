<!-- SPDX-License-Identifier: Apache-2.0 -->

# Tools

The Tools page (decision 2027-01-01): what one otherwise looks for on small websites, in the app, on the
device, without an account. Batch convert, shortcuts to what the editors do with files, and seven everyday
tools.

## 1. The page

- **Addresses.** `#/tools` is the page, `#/tools/<id>` a tool. `#/convert` with `to`, `from` and `recipe`
  stays what it was ([conversions.md](conversions.md), 10), with a way back to Tools. An address nobody
  knows shows the page. What a tool is set to may stand in its address's query (`readQuery`, `writeQuery`
  in `apps/web/src/tools/address.ts`).
- **Home's card** is in [shell.md](shell.md), Tools card.
- **Files:** Batch convert as the largest tile, then the shortcuts (2). Files dropped anywhere on the
  page go to Batch convert's list (`lib/handed-files.ts`).
- **Everyday:** Calculator, QR code, Time zones, Timer, Dates, Units, Text, in the order of
  `apps/web/src/tools/registry.ts`, each with a line of what it does.
- **Tiles are links** with their address; only a plain click is handled in the app.
- **A tool** stands in the same frame (`ToolFrame.svelte`): the way back to Tools, its name as the heading,
  then the tool. Its name is the browser tab's title. Opened from its tile it has the focus on its heading;
  the way back gives the tile the focus. A tool that fails to load says so in the frame.
- **Loading.** Nothing of Tools but the card is in the shell's first load. The page loads on first use,
  each tool with its texts when it is opened.
- **Commands.** The command palette ([shell.md](shell.md), Command palette) has Tools, Batch convert, every
  tool and every shortcut.
- **One look.** `tools.css` has the classes all tools are made of (fields, rows, panels, results, notes,
  buttons, tabs): 15 px text, controls of 40 px, 44 px for a finger, a page of 688 px or, for Time zones,
  Dates and Text, 1,088 px.

Not in it (decision 2027-01-01): a password generator, a Pomodoro timer, currency rates.

## 2. Shortcuts

`apps/web/src/tools/shortcuts.ts`. Each leads to a function that an editor has; none has logic of its own.

| Tile                  | What it does                                                                   |
| --------------------- | ------------------------------------------------------------------------------ |
| Merge PDFs            | asks for PDF files and opens one new PDF of them in the PDF editor             |
| Compress pictures     | Batch convert, to WebP, for pictures                                           |
| Remove background     | asks for a picture, opens it in the Image editor and presses Remove background |
| Text from a picture   | asks for a picture, opens it in the Image editor and presses Recognise text    |
| Text from a recording | asks for a sound file, opens it in the Audio editor and presses Transcribe     |

- The function is pressed through the editor's command search once the editor offers it
  ([command-search.md](command-search.md), The shell may press one), for up to a minute; a tab that is
  closed or left before that is left alone, and so is everything when the file picker is closed.
- The address of a shortcut (`#/tools/remove-background`), opened without a click, shows the page with its
  tile in focus: a browser asks for a file only after a click.

## 3. The core

What a tool works out is in `packages/tools-core` (`@gladoffice/tools-core/<tool>`): no browser global and no
interface, so that the CLI, the MCP server and the assistants can call the same code.

## 4. Countries and regions

Every tool takes the names from `regionName` of `@gladoffice/i18n/region-name`, sorts and searches by them, and
says "Countries/regions" for the list and "Country or region" where one is chosen: Mainland China, Taiwan, Hong
Kong, Macau ([i18n.md](i18n.md), Names of countries and regions; decision 2027-01-01).

## 5. Acceptance of the page

`apps/web/tests/components/tools-page.svelte.test.ts`: `the Tools page has Batch convert, the shortcuts and every
tool, each a link`; `a tool has its name as heading and title, and the way back gives its tile the focus`; `the
address of a shortcut shows the page with its tile in focus`; `the routes of tools are the Tools page, and only they
have parts`; `files dropped on the page go to Batch convert`; `Merge PDFs makes a new PDF of the picked files, and
none when the picker is closed`; `a shortcut opens the editor and presses its function once that is on`; `a shortcut
whose picker is closed leaves the editor in front alone`.

`e2e/web/tools.spec.ts`: `Home's Tools card opens the page, and the way back leads Home`; `every tool opens from its
tile and from its address`; `files dropped on the Tools page are in Batch convert's list`; `Merge PDFs opens one PDF of
the picked files`; `Remove background opens the picture with its background tool`.
