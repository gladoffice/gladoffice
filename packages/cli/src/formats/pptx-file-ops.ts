// SPDX-License-Identifier: Apache-2.0
// Ops the app's agent does not call but the CLI and MCP can, documented for them. Pictures:
// the app inserts web images through its own tools; here the bytes field takes a local file
// path, which the CLI reads (docs/spec/ai.md, Slide pictures). setChart: the app edits a
// chart through its edit_chart tool; here the op's patch is the engine's chart edit
// (editChartElement in packages/pptx-engine). The guide shows these entries instead of the
// app's.

/** The fields of setChart's patch: the engine's chart edit (editChartElement). */
export const CHART_PATCH_FIELDS = [
  'kind',
  'barDir',
  'categories',
  'series',
  'title',
  'colorScheme',
  'legendPos',
  'dataLabels',
  'gridlines',
  'catAxisTitle',
  'valAxisTitle',
  'gapWidthPct',
  'holeSizePct',
  'switchRowCol',
  'pointColors',
] as const

interface FileOpDoc {
  sig: string
  body: string
}

export const FILE_OPS: Record<string, FileOpDoc> = {
  addPicture: {
    sig: '{bytes:path|dataURL|base64,ext?,offset:{x,y,cx,cy}}',
    body: [
      'Adds a picture to a slide. `bytes` is a local image file (png, jpg, gif, webp, svg; ext is',
      'taken from its name), a data URL or base64 with `ext`. `offset` is the frame in EMU (or',
      "with in/cm/mm/pt/px suffixes); give it the picture's aspect, or the picture is stretched",
      '(slides_audit reports it).',
      '',
      '```json',
      '{ "op": "addPicture", "target": { "slide": 1 }, "bytes": "photos/team.jpg", "offset": { "x": "1in", "y": "1.5in", "cx": "4in", "cy": "3in" } }',
      '```',
    ].join('\n'),
  },
  replacePicture: {
    sig: '{bytes:path|dataURL|base64,ext?}',
    body: 'Swaps the bytes of the target picture (`target.el`), keeping its frame, crop and effects. `bytes` as for addPicture.',
  },
  setChart: {
    sig: `{patch:{${CHART_PATCH_FIELDS.map((f) => (f === 'series' ? 'series?:[{name,values}]' : `${f}?`)).join(',')}}}`,
    body: [
      "Changes a chart's type, data, colours or elements (`target.el` is the chart's id from",
      '`slides read`); its position, size and z-order stay. Fields left out keep their value.',
      '',
      '| Field | Type | Notes |',
      '| ----- | ---- | ----- |',
      '| kind | `"bar"` / `"barStacked"` / `"line"` / `"area"` / `"pie"` / `"doughnut"` / `"scatter"` / `"radar"` / `"comboBarLine"` | As for addChart |',
      '| barDir | `"col"` / `"bar"` | Bars upright (`col`) or horizontal (`bar`) |',
      '| categories | array of strings | The category labels |',
      '| series | array of `{name, values:[numbers]}` | Replaces every series; one value per category |',
      '| title | string | `""` removes the title |',
      '| colorScheme | array of `"#RRGGBB"` | Series colours, cycled over the series |',
      '| legendPos | `"b"` / `"t"` / `"r"` / `"l"` / `"none"` | Legend at the bottom, top, right or left, or none |',
      '| dataLabels | boolean | Values written on the bars, points or slices |',
      '| gridlines | boolean | Value-axis gridlines |',
      '| catAxisTitle, valAxisTitle | string | Axis titles; `""` removes one |',
      '| gapWidthPct | number | Gap between bar groups, percent of a bar width |',
      '| holeSizePct | number | Doughnut hole size, percent |',
      '| switchRowCol | boolean | Swap categories and series (alone in its patch) |',
      '| pointColors | `{<series index>: {<point index>: "#RRGGBB" \\| null}}` | One bar or slice in its own colour; null returns it to the series colour |',
      '',
      '```json',
      '{ "op": "setChart", "target": { "slide": 3, "el": "e_95295372" }, "patch": { "series": [{ "name": "Installs", "values": [40, 85, 150, 260] }], "legendPos": "none", "dataLabels": true } }',
      '```',
    ].join('\n'),
  },
  setImageFill: {
    sig: '{source:{bytes:path|dataURL|base64,ext?}|{mediaPath},tile?}',
    body: 'Fills the target shape with a picture (stretched, or tiled with `tile`). `source.bytes` as for addPicture.',
  },
}

/** A group guide with these ops' app-only blocks replaced by the CLI's. */
export function withFileOps(markdown: string): string {
  return markdown.replace(
    /^### (\w+) \(not-ai-callable\)\n[\s\S]*?(?=^### |(?![\s\S]))/gm,
    (block, name: string) => {
      const doc = FILE_OPS[name]
      return doc ? `### ${name}\n\n\`${doc.sig}\`\n\n${doc.body}\n\n` : block
    },
  )
}

/** A failure's usage line in the CLI's words for these ops (the executor appends the app's). */
export function withFileOpUsage(error: string): string {
  return error.replace(/^Usage: (\w+) .*?(?= Nothing was applied\b|$)/m, (line, name: string) => {
    const doc = FILE_OPS[name]
    return doc ? `Usage: ${name} ${doc.sig}` : line
  })
}
