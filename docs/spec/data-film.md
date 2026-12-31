<!-- SPDX-License-Identifier: Apache-2.0 -->

# Data to video

Decision 2026-12-31: a range of a spreadsheet becomes an animated chart film, a new video
document ([video.md](video.md)) made of the editor's own elements and effects. Nothing links
it to the workbook: after a change of the data the film is [made again](#made-again).

## What the user does

1. In Sheets, select a table with its headings, then Insert › Charts › **Chart video**.
2. The dialog asks for the kind, the style, the title, the length in seconds, landscape
   (1920 × 1080) or portrait (1080 × 1920) and which way time runs (across the columns or down
   the rows, set as the table is read). A line below says what the film leaves out, or why this
   kind cannot be made; Create is then off. **Update an earlier chart video…** takes a film made
   before ([Made again](#made-again)).
3. Create opens the film in a new tab of the Video editor, unsaved.

The CLI makes the same film with `design create --data <json|file> --out film.glad`, the MCP
server with `design_create`'s `data`, the assistant in Sheets with `create_document`, type
`video`.

## The table

`filmTable` (`@gladoffice/sheets-core/film-table`) reads the cells: names (what is compared),
periods (when) and a value per name and period.

- Headings are found as the chart code finds them (`chartDataFromValues`,
  `hasNumericYearAxis`), without its limits of 12 series and 500 rows. One case is added: a
  first row of rising years or of dates is a heading although it is numeric.
- A date is read as the text its cell shows, so it follows the Region.
- Periods run along the heading that reads as time (dates, years, months, quarters); when
  both or neither do, along the first row. A table of one value column without a time label
  is one period.
- Blank, text and error cells are gaps. A name without any number is left out.
- The unit (currency, percent, a word) and the decimals come from the number format of the
  first value.

- Rows and columns the sheet hides, by hand or by a filter, are left out.
- A row or column of totals is left out, wherever it stands: its heading is a word for a total
  in one of the app's languages (`TOTAL`), or ends in Total (`North Total`, as Data › Subtotal
  writes). It is known by its heading only: a sum under another name (World) is a name like any
  other. Where nothing but totals is left they are the table.

A **long table** has one value a row, in three columns of any order (decision 2026-12-31): text
names, periods that read as time, and numbers, the last column of numbers being the values. It is
long only when a name comes again at another period; any other table of three columns is read as
above. Its periods are sorted when they are dates, years or ISO dates, or all months or
all quarters without a year (by their place in the year), and else stand in the order they first
come in. Values of the same name and period are added; dates whose format hides the year (`mmm`)
are the same period only within one year, and show it when a label would come twice. A value
without a name or a period is left out and said. Time runs down the rows; across the columns swaps names and periods.

## The film

`dataFilm` (`@gladoffice/artboard/video/data-film`), pure, no browser: an opening title with
the first and last period, the chart, and a closing frame with the three largest names of the
last period (one name: its last value), which holds. Nothing in it needs a picture.

| Kind      | What plays                                                                                                                                   | Takes                                     |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `race`    | Bars run through the periods, each at its rank of the moment; the longest bar fills the width (a table with negative values keeps one scale) | 2 names or more; shows 10                 |
| `columns` | Columns rise and fall through the periods on one scale; with one name, a column per period, one after another                                | 12 columns, portrait 8                    |
| `line`    | Lines draw at an even speed, a point, the name and the running value at each head                                                            | 2 periods or more; 8 lines, portrait 6    |
| `ring`    | The last period as a ring that sweeps round, its shares listed beside it                                                                     | values of 0 or more; 7 names and the rest |

- Beside the title the period runs with the chart; every bar, column and line head carries
  its running value.
- Values are written by the Region: its separators, and three digits with a short unit in a
  film that reaches a million (`1.23M`, `1,23 Mio.`).
- Ties keep the table's order. Between two periods a value moves evenly; a gap between two
  values is bridged, before the first and after the last value a name is not shown (a line
  ends there, a column's value is `–`).
- More than 60 periods: every n-th is shown, the last always. More names than a kind takes:
  the largest of the last period (a race: the first ten of each moment).
- A long name is cut with an ellipsis; the layer keeps the whole name.
- Length 10 to 180 s; without one, 8 s and 0.6 s a period, at least 14 s and at most 45 s.
- As drawn, before anything plays, every element is at its place at the end, so the canvas,
  a thumbnail and a static export show the finished chart (a bar whose last value is 0 as a
  thin one: it is drawn at 1/90 of the longest, since a bar is scaled up from what is drawn). A race's bars that are out of the
  ten at the end wait below the page.

Every element is an ordinary one: its text, colour, place and motion can be edited. The bars and
columns are not a chart element, since a chart cannot show running values or change its order;
the ring is one.

### Styles

`FILM_STYLES`: Isotype (the default), Swiss, Editorial, Dark (`dark-tech`) and Chalkboard, by
the ids of the style catalogue. The charts are drawn in the Isotype's colours and Jost;
`inStyle` (`data-film-look.ts`) then changes these for the style's, so a style never moves
anything. A style's font is therefore no wider than Jost, and its text colours keep 4.5:1 on the
ground (the large period 3:1).

### Made again

Decision 2026-12-31. A film made from a table is drawn again from the changed one:
`dataFilm(table, options, earlier)`. The film's own scenes and elements are known by their ids
(`film-…`; the chart scene's id also says the kind and the style), so the file has no field for
it, and a copy of a scene or an element, which gets a new id, is the person's own.

- The kind, style, title, length and shape are the earlier film's (`filmOf`); all but the shape
  may be changed. The title is the one its opening shows.
- What the film drew is drawn anew, also where it was edited. Everything else stays: elements
  added to its scenes, below or above the chart as they were, further scenes, music, captions,
  film settings, transitions, and the lengths of the opening and the closing.
- A scene of the film that was deleted stays deleted; without the chart's scene, or at another
  page size, the document is no chart film and is refused.
- The result is a new unsaved document of the earlier file's name; the earlier file is untouched.
- A film made before this (up to 1.0.0-alpha.0.dev.9) has no such ids and is refused.

In Sheets the dialog takes the film as a file; the CLI and MCP by `film` in `data`. The
assistant in Sheets cannot name a file, so it makes new films only.

### The engine

`count-up` takes `params.kf`: a JSON list of texts shown one after another in equal parts of the
run, then the element's own text (motion/effects.md 2.1). It is named `kf` because a file's
parameters of other names hold 200 characters. A version without it counts the text up from 0.

## Notices

`filmPlan` gives them as codes, which the dialog words in the user's language and the CLI in
English: `periods` (every n-th shown), `names` (n of m shown), `gaps` (n bridged), `rest` (n
names in Other), `last` (a ring shows one period), and what the reading left out (`left`):
`hidden`, `totals` (rows and columns), `summed` (values added to another), `unnamed` (a long table's values without a name or a period). Problems, which make no film: `no-names`
(a race of one name), `no-periods` (a line of one period), `negative` (a ring), `empty`
(a ring whose values are all 0).

## Budget and limits

Written with a budget of 700 lines of core, 250 of UI and 150 of CLI; the core came to about
1,500 formatted lines (four charts and three scenes, each placed for two shapes), the rest kept
to it. The table module and the film's plan
(`data-film-plan.ts`: what fits, the notices) load with the dialog, on its first use; the shell
draws the film (`EditorContext.chartFilm`), its code loaded when Create is pressed or an earlier
film is chosen (`readChartFilm`). Sheets reads at most 18,000 cells (6,000 rows of a long table);
the CLI refuses a sheet it cannot read whole until `range` names the table. Long tables, totals,
hidden rows, styles and films made again had a budget of 450 lines without tests.

## Acceptance

`packages/sheets-core/tests/film-table.test.ts`: `years above and names beside`, `periods down the
first column`, `dates read as the cell shows them`, `one value column is one period`, `more
than 12 names are all read`, `errors and blanks are gaps`, `the unit comes from the number
format`, `a long table: a name, a point in time and a value in each row`, `dates of a long table
are sorted, and values of one name and date are added`, `months without a year of two years stay
apart`, `a table of three columns that is not long is read as before`, `totals are left out, unless nothing else is there`, `hidden rows and columns
are left out`.

`packages/artboard/src/video/data-film.test.ts`: `every kind survives save and reopen
unchanged`, `a race ranks by the value of the moment`, `ties keep the table's order`,
`the running value ends on the element's text`, `negative bars grow left of the zero line`,
`a gap is bridged and said`, `60 periods at most, the last kept`, `one period grows and
holds`, `a line needs two periods`, `a ring refuses negative values`, `the scenes last what was
asked`, `values follow the locale`, `a column stands only where its name has values`, `every period and
its value show, however short`, `a race of many periods stays within a step and its places
settle`, `a race starts with every name on a place of its own`, `a ring closes on names of its own,
with their shares when that is what it has`, `a style changes colours and font, and nothing else`,
`a film made again keeps what was added to it`, `what the reading left out is said`.

`packages/cli/tests/data-film.test.ts`: `design create --data makes a film from a workbook`, `from
a CSV`, `a long table with a hidden row, and the film made again from its changed data`, `says what
is wrong with the table`. `apps/web/tests/chart-film.test.ts`: `a film says what it was made with,
and is made again`. `apps/sheets/tests/chart-video.test.ts`: `the dialog
makes a film and opens it`, `an earlier film is made again with its own settings`, `the dialog says
why there is no film`, `the assistant makes a film`.
