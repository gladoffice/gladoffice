// SPDX-License-Identifier: Apache-2.0
import type { OpGroup } from '../op-docs'
import layoutOps from './guide/layout-ops.md?raw'
import recolorDeck from './guide/recolor-deck.md?raw'
import setChart from './guide/set-chart.md?raw'

const blocks = (md: string) => md.slice(md.indexOf('### '))

const ADD_CHART_ROWS = `\
| descr       | string | Alternative text for screen readers |
| legend      | \`"none"\` / \`"bottom"\` / \`"top"\` / \`"right"\` / \`"left"\` | Default \`"bottom"\`; use \`"none"\` for a single series (the title names it) |
| dataLabels  | boolean | Default false; true writes each value on its bar, point or slice |
| dataLabelFmt | string | Data label number format, e.g. 0% |
| valAxisFmt | string | Value axis number format, e.g. 0.0% |
| gapWidthPct | number | Gap between bars, % of a bar's width (0..500, default 150; 50 draws thick bars) |
| catAxisTitle, valAxisTitle | string | Axis titles |
| catAxisHidden, valAxisHidden | boolean | Hide an axis with its labels: the value axis where \`dataLabels\` say the numbers |
| fontSize    | number, pt | Chart text (axes, legend, labels) 6..72; default 10 pt, small on a slide: 14 to 18 reads from the back of a room |
| color       | \`"#RRGGBB"\` | Chart text color; default the theme's text color (set a light one on a dark slide) |
| fontFamily  | string | Chart text typeface; default the theme's |
`

const LINE_CHART = `\
\`\`\`json
{
  "op": "addChart",
  "target": { "slide": 1 },
  "kind": "line",
  "title": "Installs per quarter",
  "categories": ["Q1", "Q2", "Q3", "Q4"],
  "series": [{ "name": "Installs", "values": [40, 85, 150, 260] }],
  "offset": { "x": "80px", "y": "160px", "cx": "720px", "cy": "460px" },
  "legend": "none",
  "dataLabels": true,
  "fontSize": 16,
  "dataSource": "user"
}
\`\`\`

`

const NO_REDACTION = `\
### setRedaction (not-ai-callable)

\`{}\`

Refused: it would only mark the picture, which stays in the file for anyone to take
out. Remove a picture with \`deleteElement\`.
`

const PICK_A_LAYOUT =
  "Pick the layout from what the content is: levels of a hierarchy (needs, tiers) → `pyramid`; reporting lines → `hierarchy`; a journey, steps or events in time → `process` (numbered nodes); a loop → `cycle`; two to four overlapping groups → `venn` (more is refused); two axes → `matrix`; parallel points → `list`. No layout draws a funnel (filtering, conversion: a bar chart sorted from the largest stage down, each bar with its count), a balance (a trade-off: two columns with the same rows) or an anatomy (the object's picture in the middle, a line from each label to its part). Put the numbers and formulas in the node text, not in a separate list; no decorative mascots or clip art in an explanatory diagram."

/**
 * What our guides say other than upstream's: the group, upstream's words, ours. An entry whose
 * words upstream has changed does nothing, and its test names it (tests/glad/guide.test.ts).
 */
export const GUIDE_EDITS: [OpGroup, string | RegExp, string][] = [
  [
    'deck',
    'Matches that span two differently formatted runs are not\nreplaced.\n',
    'Common beginnings and ends stay in their runs. The changed middle takes its first run’s formatting. A middle crossing link targets is skipped. Speaker notes, chart and SmartArt text stay as they are: `remaining` in\nthe answer names where the text is still found (change notes with `setNotes`).\n',
  ],
  ['deck', '### replaceFont', `${blocks(recolorDeck)}\n### replaceFont`],
  ['deck', 'Restrict to one page ', 'Restrict to one page (0-based index) '],
  [
    'deck',
    'the op reports "nothing changed" as an error; skip it when the values are already in place.',
    'the op reports "nothing changed" when the footer, slide-number visibility and date settings already match on every slide.',
  ],
  [
    'element',
    "put the member's id in `target.el`.\n",
    "put the member's id in `target.el`.\nTo edit a slide master or layout, as Slide Master view does, give\n`target:{part, el}` instead of `slide`: `part` is a layout's `path` from\n`slides read --layouts` or a `ppt/slideMasters/slideMasterN.xml` path.\n",
  ],
  [
    'element',
    /### setElementAltText \(not-ai-callable\)\n\n[^\n]*\n\nSets `<p:cNvPr descr>`\. /,
    '### setElementAltText\n\n`{text?,decorative?} — what a screen reader says of a picture, chart, diagram or group`\n\nGive `text` (empty removes it), or `"decorative": true` for one it passes over.\n\n```json\n{ "op": "setElementAltText", "target": { "slide": 0, "el": "e_PICTURE" }, "text": "Sales by region, highest in the north" }\n```\n\n',
  ],
  ['element', /### setRedaction\n[\s\S]*?(?=\n### )/, NO_REDACTION],
  [
    'element',
    'Optional shade modifiers of the theme color',
    'Optional shade modifiers of the theme color, in 1/1000 percent (60000 = 60%)',
  ],
  ['element', 'Gap between columns; kept', 'Gap between columns, ≥ 0; kept'],
  ['insert', /integer >= 1 (?= *\| {3})/, 'integer 1..75, number of rows and of columns '],
  [
    'insert',
    "| The item's place; required",
    "| The item's place, 0-based indexes from the top; required",
  ],
  ['element', '1/60000 degree (90 deg', '1/60000 degree, 0 to 21600000 (90 deg'],
  [
    'element',
    'Degrees clockwise; omitted = 0 ',
    'Degrees clockwise, any (360 = a full turn); omitted = 0, or the angle it has when `box` is the frame it has ',
  ],
  ['element', '| Feather radius ', '| Feather radius, ≥ 0 '],
  ['insert', '{kind:"bar"|"barStacked"', '{kind:"bar"|"column"|"barStacked"'],
  [
    'insert',
    'holeSizePct?}`',
    'holeSizePct?,legend?,dataLabels?,dataLabelFmt?,valAxisFmt?,gapWidthPct?,catAxisTitle?,valAxisTitle?,catAxisHidden?,valAxisHidden?,fontSize?,color?,fontFamily?,barDir?}`',
  ],
  [
    'insert',
    'Inserts a native, PowerPoint-editable chart.',
    'Inserts a native, PowerPoint-editable chart. Use it for every data chart; never draw one from rectangles or donuts. Change it later with `setChart` (table ops). `offset` takes `"80px"` and `"1in"` too: on a 16:9 deck 1 px = 9525 EMU (1280 x 720 px).',
  ],
  [
    'insert',
    '`comboBarLine` draws the last series',
    '`bar` draws horizontal bars and `column` vertical columns, as PowerPoint names them; `comboBarLine` draws the last series',
  ],
  ['insert', '| barDir ', `${ADD_CHART_ROWS}| barDir `],
  ['insert', '| `"bar"` ', '| `"bar"` / `"col"` '],
  [
    'insert',
    'Optional: horizontal bars instead of columns',
    'Optional: `"col"` stands a `bar` chart\'s bars up as columns',
  ],
  ['insert', '"kind": "bar",', '"kind": "column",'],
  ['insert', /Common mistakes\n\n(?=- Inventing numbers)/, `${LINE_CHART}Common mistakes\n\n`],
  [
    'insert',
    'use the `edit_chart` tool, which keeps position and z-order.',
    'use `setChart` with a patch, which keeps position and z-order.\n- Drawing a data chart from shapes: an `addChart` chart stays editable data in PowerPoint.',
  ],
  [
    'insert',
    'Inserts a SmartArt-style diagram built from grouped shapes.',
    `Inserts a SmartArt-style diagram built from grouped shapes.\n\n${PICK_A_LAYOUT}`,
  ],
  ['insert', '| Node texts, in order; ', '| Node texts, in order (`venn` without `real`: 2..4); '],
  ['slide', '### setBackground', `${blocks(layoutOps)}\n### setBackground`],
  ['slide', '|"wipe"|…, variant?}`', '|"wipe"|…, variant?, duration?}`'],
  [
    'slide',
    '`fromLeft` for gallery, ferrisWheel and conveyor.',
    "`fromLeft` for gallery, ferrisWheel and conveyor. `duration` (ms) becomes\nPowerPoint's speed: fast up to 600, medium up to 875, slow above.",
  ],
  ['slide', '"kind": "fade" }', '"kind": "fade", "duration": 1000 }'],
  [
    'slide',
    '(both come from the comments pane data).',
    "(both come from the comments pane data; an author's first\ncomment has idx 1).",
  ],
  ['slide', '"authorId": 0, "idx": 0', '"authorId": 0, "idx": 1'],
  [
    'table',
    'style presets and borders.\n',
    "style presets and borders; and a native chart's data and style (setChart).\n",
  ],
  [
    'table',
    /Chart edits \(`setChart`\) live in the\n`edit_chart` tool\./,
    "`setChart` edits a chart the same way\n(`el` is the chart's id, type `chart`).",
  ],
  ['table', /### setChart \(not-ai-callable\)\n[\s\S]*?(?=\n### |$)/, blocks(setChart)],
  [
    'text',
    'Optional paragraph spacing ',
    'Optional paragraph spacing, ≥ 0 (percent of single, points) ',
  ],
  [
    'text',
    '(autoshapes default to centered text).\n',
    '(autoshapes default to centered text).\nThe same plain text leaves the element as it is. A word changed within one run keeps the\nformatting of the other runs, also in `setTableCell`.\n',
  ],
  ['text', '2010+ and GenOffice draw', '2010+ and GladOffice draw'],
]

export const withOurGuide = (group: OpGroup, md: string): string =>
  GUIDE_EDITS.reduce(
    (text, [g, from, to]) => (g === group ? text.replace(from, () => to) : text),
    md,
  )
