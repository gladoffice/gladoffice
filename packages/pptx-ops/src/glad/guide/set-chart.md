<!-- SPDX-License-Identifier: Apache-2.0 -->

### setChart

`{patch:{kind?,barDir?,categories?,series?,title?,colors?,legend?,dataLabels?,dataLabelFmt?,valAxisFmt?,fontSize?,color?,fontFamily?,gridlines?,catAxisTitle?,valAxisTitle?,catAxisHidden?,valAxisHidden?,gapWidthPct?,holeSizePct?,switchRowCol?,pointColors?,seriesColors?,seriesShapes?,overlapPct?,minorGridlines?,catGridlines?,dataTable?}} (group members: add group:"<top-level group id>")`

Changes a native chart's type, data, colors or elements, keeping its frame and
z-order. With `group:"<top-level group id>"` beside `target`, `target.el` is a chart
in that group. The chart is rebuilt from the patch; every field the patch leaves out
keeps its current value. A chart made outside GladOffice is converted on the
first edit (its data and the fields below survive; finer formatting does not).

The chart's Excel workbook stays, with its formulas, formats and other sheets; changed
data go into its cells. One that cannot take them (an `.xls` or `.xlsb`, a linked file, cells
in the way) is replaced by a new one with only the chart's values, and the answer has a
`warning`.

| Field                        | Type                                                                                                                 | Notes                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| kind                         | `"bar"` / `"barStacked"` / `"line"` / `"area"` / `"pie"` / `"doughnut"` / `"scatter"` / `"radar"` / `"comboBarLine"` | As in `addChart`                                                  |
| barDir                       | `"bar"` / `"col"`                                                                                                    | Horizontal bars or columns                                        |
| categories                   | string[]                                                                                                             | Replaces the labels; send `series` too when the count changes     |
| series                       | array of `{name, values:(number \| null)[]}`                                                                         | Replaces every series. Use null for a gap.                        |
| title                        | string                                                                                                               | `""` keeps no title                                               |
| colors                       | `"#RRGGBB"[]` / `{ "<index>": "#RRGGBB" }`                                                                           | The series in order, cycled, or single ones; on a pie, its slices |
| legend                       | `"none"` / `"bottom"` / `"top"` / `"right"` / `"left"`                                                               | As in `addChart`                                                  |
| dataLabels                   | boolean                                                                                                              | Values on the bars, points or slices                              |
| dataLabelFmt                 | string                                                                                                               | Data label number format, e.g. 0%                                 |
| valAxisFmt                   | string                                                                                                               | Value axis number format, e.g. 0.0%                               |
| fontSize                     | number, pt                                                                                                           | Chart text 6..72; no text fields on a waterfall and its like      |
| color, fontFamily            | `"#RRGGBB"`, string                                                                                                  | Chart text color and typeface                                     |
| gridlines                    | boolean                                                                                                              | Major gridlines on the value axis                                 |
| catAxisTitle, valAxisTitle   | string                                                                                                               | Axis titles; `""` removes one                                     |
| catAxisHidden, valAxisHidden | boolean                                                                                                              | Hide an axis with its labels                                      |
| gapWidthPct                  | number                                                                                                               | Gap between bars, % of a bar's width (0..500, PowerPoint 150)     |
| holeSizePct                  | number                                                                                                               | Doughnut hole (10..90)                                            |
| switchRowCol                 | boolean                                                                                                              | Swap categories and series                                        |
| pointColors                  | `{ "<series>": { "<point>": "#RRGGBB" \| null } }`                                                                   | One bar's or slice's color by 0-based index; null clears it       |
| seriesColors                 | `{ "<series>": "#RRGGBB" }`                                                                                          | One series' color by 0-based index; the others keep theirs        |
| seriesShapes                 | `{ "<series>": "box" \| "cylinder" \| "cone" \| "coneToMax" \| "pyramid" \| "pyramidToMax" }`                        | 3-D columns and bars: the solid a series is drawn as              |
| overlapPct                   | number                                                                                                               | Overlap of the bars of a group, -100 to 100                       |
| minorGridlines, catGridlines | boolean                                                                                                              | Minor gridlines on the value axis; gridlines on the category axis |
| dataTable                    | boolean                                                                                                              | The numbers in a table under the plot                             |

```json
{
  "op": "setChart",
  "target": { "slide": 0, "el": "e_CHART" },
  "patch": {
    "categories": ["Q1", "Q2", "Q3", "Q4"],
    "series": [{ "name": "Installs", "values": [40, 85, 150, 260] }],
    "legend": "none",
    "dataLabels": true,
    "fontSize": 16
  }
}
```

Common mistakes

- `values` longer or shorter than `categories`: send both when the count changes.
- A field outside the table (`legendPos`): the op is refused with the list.
- Re-adding the chart with `addChart` to change it: that makes a second chart.
