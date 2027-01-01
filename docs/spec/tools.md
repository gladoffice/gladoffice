<!-- SPDX-License-Identifier: Apache-2.0 -->

# Tools

The Tools page (decision 2027-01-01): what one otherwise looks for on small websites, in the app, on the
device, without an account. Batch convert, shortcuts to what the editors do with files, and seven everyday
tools.

## 1. The page

- **Addresses.** `#/tools` is the page, `#/tools/<id>` a tool. `#/convert` with `to`, `from` and `recipe`
  stays what it was ([conversions.md](conversions.md), 10), with a way back to Tools. An address nobody
  knows shows the page. What a tool is set to may stand in its address's query (`readQuery`, `writeQuery`
  in `apps/web/src/tools/address.ts`). An open tool follows an address that is opened with another query; what the
  tool itself writes there leaves it as it is.
- **Home's card** is in [shell.md](shell.md), Tools card.
- **Files:** Batch convert as the largest tile, then the shortcuts (2). Files dropped anywhere on the
  page go to Batch convert's list (`lib/handed-files.ts`). The rows are full at every width (decision 2027-01-01): of
  four columns Batch convert takes three with a shortcut beside it; of three, two columns and two rows; of two it has a
  row to itself, and so has the last shortcut.
- **Everyday:** Calculator, QR code, Time zones, Timer, Dates, Units, Text, in the order of
  `apps/web/src/tools/registry.ts`, each with a line of what it does.
- **Tiles are links** with their address; only a plain click is handled in the app.
- **A tool** stands in the same frame (`ToolFrame.svelte`): the way back to Tools, its name as the heading,
  then the tool. Its name is the browser tab's title. Opened from its tile it has the focus on its heading,
  the calculator on its line, to type at once;
  the way back gives the tile the focus. A tool that fails to load says so in the frame. Batch convert stands in the
  same frame and has its width, background, heading and way back (decision 2027-01-01).
- **What is typed stays** for as long as the page is open: a look at a document, another tool or another tab of a tool
  loses nothing, in Text not even what can be taken back. It is kept in memory alone, never stored (`kept.svelte.ts`).
  Typed numbers change their form with the interface language, never their value: `1.234` of English is `1,234` in
  German. A day or a moment that nobody chose is that of the visit.
- **Loading.** Nothing of Tools but the card is in the shell's first load. The page loads on first use,
  each tool with its texts when it is opened.
- **Commands.** The command palette ([shell.md](shell.md), Command palette) has Tools, Batch convert, every
  tool and every shortcut. The shell fetches the palette on every visit, so the tools' names load when it
  opens (`apps/web/tests/shell-first-load.test.ts`).
- **Search words.** The palette finds each of them, Batch convert too, by what people type: "stopwatch", "holiday",
  "percent", "world clock" (decision 2027-01-01). `words_<id>` in `apps/web/src/tools/locales/` is one list a tool,
  separated by commas and never shown. In each language it holds what its speakers type for the tool, not a translation
  of the English list. With the names the palette loads the ranking of every search
  ([command-search.md](command-search.md), Ranking), so a name goes before a search word, a whole search word before a
  part of some other name ("age" gives Dates, not the languages), and equals stay in the palette's order.
- **One look.** `tools.css` has the classes all tools are made of (fields, rows, panels, results, notes,
  buttons, tabs): 15 px text, controls of 40 px, 44 px for a finger, a page of 688 px or, for Time zones,
  Dates and Text, 1,088 px.

Not in it (decision 2027-01-01): a password generator, a Pomodoro timer, currency rates.

## 2. Shortcuts

`apps/web/src/tools/shortcuts.ts`. Each leads to a function that an editor has; none has logic of its own.

| Tile                  | What it does                                                                   |
| --------------------- | ------------------------------------------------------------------------------ |
| Merge PDFs            | asks for PDF files and opens one new PDF of them in the PDF editor             |
| Compress pictures     | Batch convert, to WebP at quality 80, for pictures                             |
| Remove background     | asks for a picture, opens it in the Image editor and presses Remove background |
| Text from a picture   | asks for a picture, opens it in the Image editor and presses Recognise text    |
| Text from a recording | asks for a sound file, opens it in the Audio editor and presses Transcribe     |

- Compress pictures is Batch convert with a quality in its address ([conversions.md](conversions.md), 10.4): the page says
  that it makes pictures smaller and shows Quality and Resize before a file is there. 80 makes about half of a photo's
  JPEG, where the 90 that Batch convert starts with saves a quarter to a third.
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

## 5. Calculator

`apps/web/src/tools/calculator/`, core `@gladoffice/tools-core/calc`. Three tabs: Calculator, Percent, Loan
(`?part=percent`, `?part=loan` in the address).

- **Exact numbers.** Every number is a fraction of two whole numbers (`exact.ts`), so 0.1 + 0.2 is 0.3 and
  1 ÷ 3 × 3 is 1. Only writing a result rounds: to 28 digits on the page, 30 by default in the core. Whole digits
  below 1e30 are never rounded; from there on, and below 1e-9, a power of ten is written (`1.5e-12`).
- **Expressions.** + − × ÷, brackets, signs, and a bracket after a number multiplies. × and ÷ go before + and −,
  from left to right. No `eval`. A percentage standing alone after + or − is of what is left of it: 200 + 10 % is
  220, 100 + 10 % + 10 % is 121; anywhere else it is a hundredth: 200 × 10 % is 20. A bracket left open at the end
  closes there. At most 1,000 characters.
- **Numbers of the language.** Results have the decimal and group signs of the interface language (`Intl`).
  Reading takes point and comma in every language, because text is pasted from anywhere; only one mark with three
  digits after it may be either (`1.234`), and there the language decides; the Arabic `٫` is always a decimal sign. Spaces and apostrophes between thousands,
  digits of other scripts, `*`, `x`, `/`, `:` and an equals sign at either end are understood. The numeric keypad's
  decimal key writes the language's sign.
- **The line and its result.** The result follows what is typed; an operator waiting for its number changes
  nothing. Enter or = keeps the result in Last results (the newest 20, for as long as the page is open, never
  stored) and puts it, selected, on the line: a digit begins anew, an operator goes on from it. It is put there with
  32 digits, so that the rounding of 1 ÷ 3 is gone again after × 3. Escape clears. A kept result goes back in at the
  caret. Copy takes the result without group signs.
- **Mistakes** are said in words under the result: division by zero, text that cannot be read, a line too long.
  A screen reader hears the result or the mistake after Enter, not after every digit.
- On a phone our keys take the place of its keyboard (`inputmode="none"`).
- **Percent** shows four questions at once: x % of y; x is what % of y; the change from x to y (of the size of x, so
  −10 to −5 is a rise of 50 %); a price less x %, with what it saves.
- **Loan**: equal payments at the end of each month, a twelfth of the yearly rate a month; either the monthly payment
  from the amount, or the amount from the payment; interest in all and paid in all. Terms are whole months up to
  100 years, rates 0 to 1,000 %. Nothing is rounded in between, which the page says.

Tests: `packages/tools-core/tests/calc/calc.test.ts`, `apps/web/tests/components/tools-calculator.test.ts`.

## 6. Units

`apps/web/src/tools/units/`, core `@gladoffice/tools-core/units`. Length, weight, temperature, area, volume, speed
and data.

- **Factors** are the definitions themselves as exact fractions (1 in is 2.54 cm, 1 lb is 0.45359237 kg, 1 US gallon
  is 231 in³, 1 °F is 5/9 K), so there and back gives the same number. Results are written to 12 digits; whole digits
  are never rounded.
- Both sides can be typed in; the other follows. Swap exchanges the units and keeps the number where it is. Choosing
  the unit of the other side swaps them too. Under them the same in every other unit of the kind.
- **Data**: bits, decimal units (1 kB is 1,000 bytes) and binary ones (1 KiB is 1,024 bytes) are groups of the list,
  each with its symbol.
- US and UK measures of the same name are units of their own and say which they are.
- **Names** are `Intl.NumberFormat`'s, in every language; only units it does not know have a string (`unit_*`).
- The address holds the pair (`?from=mile&to=kilometer`); units that do not belong together are ignored. The last pair
  of each kind, and the last kind, are remembered (`gladoffice.tools.units`).
- A temperature below absolute zero is converted, and said to be impossible.

Tests: `packages/tools-core/tests/units/units.test.ts`, `apps/web/tests/components/tools-units.test.ts`.

## 7. Time zones

`packages/tools-core/src/zones`, `apps/web/src/tools/zones`. One moment in several cities.

- **Cities.** One's own, from the browser's zone, is first and stays. Others are added by typing a city, a country or a
  region, in the interface language or English; any of a zone's names finds it (Kolkata, Calcutta), and typing "China"
  finds Mainland China, Hong Kong, Macau and Taiwan. A city that shares its zone has its own name and place: Beijing beside
  Shanghai, San Francisco beside Los Angeles. Hong Kong and Macau are called as the regions are (4), not as CLDR
  names them (Macao). The cities a country's times are known by come first (CLDR's zones for the
  world: New York before Detroit), and for a few countries the city people expect (`FIRST`: Beijing, New York, Sydney, New Delhi and so on). A country typed in
  full, or as USA, UK or UAE, comes before a city with that word in its name (India before Indianapolis). "China" gives Beijing, then
  the cities of Hong Kong, Macau and Taiwan and Shanghai, before all others. They are kept in `gladoffice.tools.zones` and stand in the
  address (`#/tools/zones?with=Beijing;Asia/Tokyo`: a zone for the city it is named after, else the city's English name); a
  link opens its cities without replacing the kept ones.
- **Data.** Offsets, days and clock changes come from the runtime's Intl, never from a list of ours. The
  cities are the capitals and large cities of `@gladoffice/geo/cities`, which the globe's stops use too, each with its zone
  in `city-zones.ts` (ours), and, for the other zones, the city CLDR names them after. Zones, their countries and cities are CLDR's (`places.json`, `cities/<language>.json`, made by `packages/tools-core/tools/zone-places.mjs`;
  Unicode License V3, NOTICE.md); only English and the interface language load. A zone newer than the browser is not
  offered.
- **Moment.** It follows the clock until a date or a time is chosen; Now goes back to that. The slider goes over the day of
  one's own city in quarters of an hour; a press or a drag on any city's day does the same. A day has the hours it has: 23
  or 25 when the clocks change. A chosen time the clocks skip is as long after the change; one shown twice is the first.
- **Each city** shows its time, its offset (`UTC+5:45`), its weekday and date when that is another than one's own, and a
  clock change within two weeks of the chosen date, before or after it.
- **Working hours** are 9:00 to 18:00 by each city's own clock, every day of the week; those all cities share are filled
  in the accent and written beneath in one's own time, or a line says that there are none.
- **Copy** gives the moment as text, a line a city: `Tokyo: Saturday, January 2, 2027 at 2:00 AM (UTC+9)`.

Every capital is found by name, and so are the hundred largest cities and others a person expects
(`tests/zones/large-cities.ts`). To add a city: a row in `packages/geo/src/cities.ts`, its name in each file of
`city-names/` (a translator) and its zone in `city-zones.ts`.

Tests: `packages/tools-core/tests/zones`, `apps/web/tests/components/tools-zones.test.ts`.

## 8. Timer

`packages/tools-core/src/timer`, `apps/web/src/tools/timer`. Two tabs, Countdown and Stopwatch (`?tab=stopwatch`).

- **Measured against the clock.** A countdown keeps the moment it ends, the stopwatch the moment it began; nothing counts
  ticks. So a sleeping computer, a slowed background tab and a reload lose no time. The ticks come from a worker, since
  browsers run the timers of a hidden page only once a minute. It is fetched when the tool opens, so that a countdown may
  start offline; where it cannot load, the page ticks itself.
- **After a reload** a countdown that still runs loads its clock after the first paint (`bar-extras.ts`), so that its end
  is told without the tool being opened.
- **Countdown.** Hours, minutes and seconds are typed, or a quick choice starts at once. Pause, Continue, Start over, a
  minute more, which after the end counts from now. Several run side by side; a new one takes the place of those that ended. Up to 99:59:59.
- **The end.** The digits, the frame and the words change, the browser tab says "Time is up", and a chime sounds for five
  seconds unless Sound at the end is off or it is stopped. The chime is made by Web Audio (`sound.ts`), no file. When the
  tool is not open, a notice in the app says it. A countdown that ended while the app was closed is shown as ended, without
  a sound.
- **Notification at the end** is off. Turning it on asks the browser; a refusal turns it off again and says so. It is
  shown only when the page is out of sight. The desktop app allows it for its own page.
- **The tab's title** says what is left of the countdown that ends first, while the tool is open.
- **Full screen** shows one countdown or the stopwatch alone, as large as fits. The screen stays on while one of them runs
  and the tool is open (`@gladoffice/platform/keep-awake`, as in Present).
- **Stopwatch.** Start, Stop, Continue, Lap, Reset, to the hundredth; each lap with its own time and the total.

Tests: `packages/tools-core/tests/timer`, `apps/web/tests/components/tools-timer.test.ts` (a stand-in for Web Audio).

## 9. Dates

`packages/tools-core/src/{dates,holidays}`, `apps/web/src/tools/dates`. Four tabs (`?tab=between|shift|age`) that share one
country or region and its state (`?place=AU/VIC`). No events, no reminders. The data is in [holidays.md](holidays.md).

- **Country or region.** Guessed from the Region (Settings, else the browser's), found by typing a name in the interface
  language, in English or a code; "China" finds the four. A choice is kept in `gladoffice.tools.holidays` and goes into the
  address; a guess does neither. Only the chosen one's file loads, and a failure is shown with Try again.
- **Calendar.** A month with the holidays' names in its days and a list beside it, or a year of twelve small months; a
  month's name opens it. The week begins as in the reader's own region, not in the country whose holidays are shown; the
  weeks are numbered ISO where it begins on Monday, and from 1 January where it begins on Sunday or Saturday. On a
  phone the days show colour alone and the list has the names. Make-up working days of Mainland China are marked as
  worked. Under the list: the years the holidays are known for and the day of the data, whether that year is complete, up
  to when the days off are announced, whether states have more, and that an approximate date can still move. Days in a
  row of one holiday are one entry of the list.
- **Names.** In English and Chinese interfaces the name in that language with the local one under it; elsewhere the local
  name with the English one under it. The days of the calendar have the first of the two.
- **Days between.** The difference is the large answer; the line below says it with both the first and the last day
  counted. Also in weeks, and in years, months and days. Two dates in the wrong order count the same. Working days count
  both ends and leave out the weekend of that date and the holidays; made-up days count. What was taken off is said.
- **Add or take away.** Years and months first, then weeks and days. A month too short for the day gives its last day, and
  the page says so. Working days: the start date does not count. Years outside 1 to 9999, and more than 200 years of
  working days, give a line instead of an answer.
- **Age.** In years, months and days, in days, and the next birthday. Born on 29 February, the age goes up on 1 March in a
  year without that day.

Tests: `packages/tools-core/tests/dates`, `packages/tools-core/tests/holidays`,
`apps/web/tests/components/tools-dates.test.ts`.

## 10. QR code

`#/tools/qr` makes a code; `#/tools/qr?do=read` opens the part that reads one. The address never holds what
was typed or read, and neither is kept anywhere.

- **Make: Text or web address**, **Wi-Fi** (name, security, password, hidden network) or **Contact** (first and last
  name, phone, email, organization, website). The code is drawn while one types. What was typed stays while
  the Read part is open.
  - A Wi-Fi code waits for its password unless the network is open. The password shows as typed: the code tells it
    to everybody who scans it. `WPA` stands for WPA2 and WPA3 too, as phones read it.
  - A contact is vCard 3.0. A Chinese, Japanese or Korean name has the family name first, without a space.
  - **Error correction** is the one option: Low 7%, Medium 15% (at first), High 25%, Highest 30%. Text too long
    for the chosen level is said instead of a code.
  - Black on white in both themes, with the standard's margin of four modules. **Save PNG** (at least 1,024 px
    across, whole px a module), **Save SVG**, **Copy picture**.
- **Read: Choose picture**, a picture dropped or pasted, or **Use camera**. Every code of a picture is shown. A
  picture is read at no more than 4,096 px.
  - **The camera** is asked for only after Use camera is pressed, the one at the back first; with more than one
    there is a list. It stops when a code is read, on Stop camera, when Make, another tool or another tab of the app
    is opened and when the browser's tab is hidden. Its picture stays on the device. A refusal and a missing camera
    are said in words. The desktop app allows it to its own page only
    ([desktop-electron.md](desktop-electron.md), Permissions).
  - **What a code says:** text, large, with Copy. A web address (`http`, `https`, or `www.` in front) has its host
    large and the whole address as a link, which opens in a new tab when it is pressed, never by itself. The host is
    the one the address leads to (`https://bank.example@evil.test` shows `evil.test`), letters of other alphabets as
    `xn--`. Wi-Fi codes and contacts (vCard 2.1 to 4.0, MECARD) are shown in fields, each with Copy. Every other
    scheme (`javascript:`, `mailto:`, …) is text.
- **The reader** is ZXing-C++ 3.2.2 as WebAssembly (zxing-wasm 3.1.9, MIT; ZXing-C++ Apache-2.0), 0.96 MB, 0.41 MB
  compressed, from our own origin, loaded when a first code is read. A picture without a code is looked at a second time
  at half the size, where grain is gone. Of 162 codes drawn for it (1 January 2027) it found 152, `@nuintun/qrcode` 147,
  `qr` 140 and jsQR 128; it alone reads codes of low contrast and Shift_JIS. The browser's own `BarcodeDetector` is not
  used: not every browser and system has it, so results would differ.
- **The core** (`@gladoffice/tools-core/qr`): `qrSvg`, `qrShape`, `fitsQr`, `qrLevels`, from which the Design editor's QR
  codes come too (margin of two modules); `wifiText`, `contactText`, `readQrText`, `webAddress`; `qrReader(wasm)`, given
  the WebAssembly file's address or bytes, as the library alone would fetch its file from a CDN.

Tests: `packages/tools-core/tests/qr/qr.test.ts`, `apps/web/tests/components/tool-qr.test.ts`, `e2e/web/tools-qr.spec.ts`
(Chromium's fake camera with a film written by the test).

## 11. Text

`apps/web/src/tools/text`, core `@gladoffice/tools-core/text`. Two tabs, Count and change, and Compare
(`#/tools/text?view=compare`). Each keeps its text while the other is looked at; nothing of it is stored.

- **Counts**, always there beneath the field: words, characters with and without spaces, sentences, paragraphs,
  lines, reading time. The words are those of Docs: one counter for both, `@gladoffice/tools-core/word-count`, by
  Word's rule (each character of Chinese and Japanese, Korean by word, Thai by the engine's dictionary, as it has
  no spaces), with one difference: Docs takes `it’s` for two words and `it's` for one, the tool both for one. What is
  read as one character counts as one, such as a line break, an emoji of several signs or a letter with its accents.
  Where a count fails, a dash stands in place of the numbers. A paragraph is a line that is not empty. A full
  stop in `3.14`, `example.com`, `e.g.`, `J. Smith`, `Dr.` or the `1.` of a list ends no sentence. Reading time:
  238 words, or 500 characters of Chinese or Japanese, a minute.
- **Case** by the interface language: Turkish i and İ, the IJ of Dutch; ß becomes SS and a Greek sigma at the end
  of its word its own form in any language. An English title leaves articles, conjunctions and prepositions of up
  to three letters small; NASA and iPhone stay as they are written. A line break begins a sentence.
- **Lines:** sorted by the interface language, numbers in them by their value; blank lines first, in both
  directions, and lines that are only a number before the others; equal lines keep their order. Remove duplicate lines keeps the first of each, and empty lines. Trim spaces takes
  those at both ends of each line.
- **Undo** takes back one button's change after another, and what was typed since as one step of its own; Ctrl+Z
  and Ctrl+Y (⌘Z, ⇧⌘Z) do it in the field. The steps are the tool's own: the browser's command that would put a
  change into its undo takes over a minute for a megabyte.
- **Compare** shows both texts line by line, next to each other, or under 760 px one below the other. A line that
  has a third of its letters in common with its counterpart is a changed one, with the differing words marked; the
  others are removed or added. Every difference has a sign (− and +), struck or underlined words and a name for
  screen readers, not only a colour. Long runs of unchanged lines are folded, and 400 rows are drawn at a time.
  The engine is `@gladoffice/platform/lcs`; past 2,000 differing lines it puts those between the first and the last
  difference side by side in turn, if both texts have as many.
- **Large texts.** All work is done in a worker, one piece at a time and then for the newest text. A megabyte
  (20,000 lines) takes 0.2 to 0.6 s to count, 0.1 to 0.9 s to change and 0.1 to 1.2 s to compare. The fields get
  their direction from `unicode-bidi: plaintext`: with `dir="auto"` Chrome takes 5 s to show a megabyte.

Tests: `packages/tools-core/tests/text/text.test.ts`, `apps/web/tests/components/tools-text.test.ts`, and for the
count in Docs `apps/docs/tests/word-count.test.ts`.

## 12. Command line and MCP

Outside agents have the same functions, by the same core (decision 2027-01-01).

- **`everyday`** is one command and one MCP tool for the functions without a document (names decided 2027-01-01), as a
  tool each would cost the tool list 4 KB: `gladoffice everyday <name>` with a flag a field, or all fields as a JSON
  object in `--input`; MCP `everyday {name, input, out?, force?}`. The table of names, fields and examples
  (`packages/cli/src/commands/everyday.ts`) makes the options, the checks and `guide everyday`.
  - `calc {expression, locale?}`, `percent` (`percent` and `whole`, `part` and `whole`, or `from` and `to`), `loan
{amount | payment, rate, years | months}`, `units {value, from, to}`, `zones {at?, from?, to}`, `dates {from, to? | add?,
working?, country?, state?}` or `{birth, to?}`, `holidays {country, state?, year}`.
  - Input from agents is often wrong: an unknown name or field is refused with the supported ones, an unknown unit with
    those of its kind, a city or country with the nearest. Nothing is guessed: a place with several time zones, and
    "China", which may be any of four lists, are refused with the choices; a year without data is `out_of_range`.
    The name or code of a country or region goes before a time zone of the same name (`Portugal`).
  - A JSON number is that number, whatever the `locale`. One of more than 15 digits, which JSON may have rounded
    before it arrives, is refused with the advice to send it as a string.
  - Numbers in `detail` are text with all digits; `exact` is false where one was rounded. Countries and regions are
    named by `regionName`. `notes` say what the page says: a state to choose, days not announced, years not complete.
  - Nothing asks a server. The package carries the holiday files compressed (`dist/holidays`, 0.4 MB instead of
    2.2 MB) and reads one a call.
  - `qr_make {text | wifi | contact, level?}` gives the code as SVG, or writes `out`, `.svg` or `.png` (at least
    1,024 px, whole px a module, drawn by resvg without a browser). `qr_read {file}` reads every picture `image read`
    does, on white, with the WebAssembly file of the package (`dist/zxing_reader.wasm`). An address is returned with
    the host it leads to and never opened. Both paths pass the checks of every command (`GLADOFFICE_ALLOWED_ROOTS`, no
    overwriting without `force`), and the audit log leaves out `--wifi`, which holds a password. What is
    encoded is what was given, with the spaces at its ends; only blank text counts as none. No error about a network or
    a contact says what was given. Over HTTP `file` may be an address, fetched only for a function that has a `file`
    and when all fields are known.
  - The timer is left out: a process that waits helps no agent, which has the clock of its own computer.
  - The app's assistant has no such tool for now (decision 2027-01-01).
- **Text** is in the `text` command, its MCP tools and, for the ops, the Code editor's assistant.
  - `text read --json` and `text_read` give `counts` of the whole file: words, characters with and without spaces,
    sentences, paragraphs, reading time in seconds. The lines are `lines`, without the empty one after the last line
    break. A file of over 1,000,000 characters has no `counts`: it is read in many parts, and each would count it again.
  - The ops `changeCase {case, language?}`, `sortLines {language?, descending?}`, `removeDuplicateLines`,
    `removeEmptyLines` and `trimLines` take all lines, or those of `from` and `to`. The language is `en` unless given.
    Lines that stay keep their own line ending; after sorting, each place keeps its own.
    Sorting leaves a file without a line break at its end so.
  - `text diff` stays a unified diff, which agents read best.

Tests: `packages/cli/tests/everyday.test.ts` (a test a function, `refuses an unknown name or field with the supported
ones`, `runs every example of the guide, and the guide names the tool`); `packages/cli/tests/text.test.ts` (`text read counts the whole file, whatever the range`; `changeCase, sortLines
and the cleaning of lines change all lines or a range`; `the line ops keep the terminators of the lines they keep`; `the
line ops refuse a wrong range, case and language`).

## 13. Acceptance of the page

`apps/web/tests/components/tools-page.svelte.test.ts`: `the Tools page has Batch convert, the shortcuts and every
tool, each a link`; `a tool has its name as heading and title, and the way back gives its tile the focus`; `the
address of a shortcut shows the page with its tile in focus`; `an open tool follows its address, and its own changes of it
leave it alone`; `the routes of tools are the Tools page, and only they
have parts`; `files dropped on the page go to Batch convert`; `Merge PDFs makes a new PDF of the picked files, and
none when the picker is closed`; `a shortcut opens the editor and presses its function once that is on`; `a shortcut
whose picker is closed leaves the editor in front alone`.

`e2e/web/tools.spec.ts`: `Home's Tools card opens the page, and the way back leads Home`; `every tool opens from its
tile and from its address`; `files dropped on the Tools page are in Batch convert's list`; `Merge PDFs opens one PDF of
the picked files`; `Remove background opens the picture with its background tool`; `the rows of Files are full at every
width` (also right to left); `Batch convert has the frame of the tools`.
