<!-- SPDX-License-Identifier: Apache-2.0 -->

# Data to video

Decision 2026-12-31: a range of a spreadsheet becomes an animated chart film, a new video
document ([video.md](video.md)) made of the editor's own elements and effects. Nothing links
it to the workbook: after a change of the data the film is made again.

## What the user does

1. In Sheets, select a table with its headings, then Insert › Charts › **Chart video**.
2. The dialog asks for the kind, the title, the length in seconds, landscape (1920 × 1080) or
   portrait (1080 × 1920) and which way time runs (across the columns or down the rows, set
   as the table is read). A line below says what the film leaves out, or why this kind cannot
   be made; Create is then off.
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

A long table (name, period, value in three columns) is not read in this version.

## The film

`dataFilm` (`@gladoffice/artboard/video/data-film`), pure, no browser: an opening title with
the first and last period, the chart, and a closing frame with the three largest names of the
last period (one name: its last value), which holds. The look is the Isotype style's (colours
and Jost, drawn for charts that are read at a glance), so nothing in it needs a picture.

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

### The engine

`count-up` takes `params.kf`: a JSON list of texts shown one after another in equal parts of the
run, then the element's own text (motion/effects.md 2.1). It is named `kf` because a file's
parameters of other names hold 200 characters. A version without it counts the text up from 0.

## Notices

`filmPlan` gives them as codes, which the dialog words in the user's language and the CLI in
English: `periods` (every n-th shown), `names` (n of m shown), `gaps` (n bridged), `rest` (n
names in Other), `last` (a ring shows one period). Problems, which make no film: `no-names`
(a race of one name), `no-periods` (a line of one period), `negative` (a ring), `empty`
(a ring whose values are all 0).

## Budget and limits

Written with a budget of 700 lines of core, 250 of UI and 150 of CLI; the core came to about
1,500 formatted lines (four charts and three scenes, each placed for two shapes), the rest kept
to it. The table module and the film's plan
(`data-film-plan.ts`: what fits, the notices) load with the dialog, on its first use; the shell
draws the film (`EditorContext.chartFilm`), its code loaded when Create is pressed. Sheets reads at most 2,000 cells, as for a chart; the
CLI refuses a sheet it cannot read whole until `range` names the table.

## Acceptance

`packages/sheets-core/tests/film-table.test.ts`: `years above and names beside`, `periods down the
first column`, `dates read as the cell shows them`, `one value column is one period`, `more
than 12 names are all read`, `errors and blanks are gaps`, `the unit comes from the number
format`.

`packages/artboard/src/video/data-film.test.ts`: `every kind survives save and reopen
unchanged`, `a race ranks by the value of the moment`, `ties keep the table's order`,
`the running value ends on the element's text`, `negative bars grow left of the zero line`,
`a gap is bridged and said`, `60 periods at most, the last kept`, `one period grows and
holds`, `a line needs two periods`, `a ring refuses negative values`, `the scenes last what was
asked`, `values follow the locale`, `a column stands only where its name has values`, `every period and
its value show, however short`, `a race of many periods stays within a step and its places
settle`, `a race starts with every name on a place of its own`, `a ring closes on names of its own,
with their shares when that is what it has`.

`packages/cli/tests/data-film.test.ts`: `design create --data makes a film from a workbook`, `from
a CSV`, `says what is wrong with the table`. `apps/sheets/tests/chart-video.test.ts`: `the dialog
makes a film and opens it`, `the dialog says why there is no film`, `the assistant makes a film`.
