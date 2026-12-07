// SPDX-License-Identifier: Apache-2.0
// What Save As offers for the open file (docs/spec/conversions.md, Data and subtitle
// conversions). The converters themselves load from ./convert on a Save As.
import type { SaveFormat } from '@gladoffice/platform'

const formats: Record<string, SaveFormat> = {
  json: { id: 'json', extensions: ['json'], mimeType: 'application/json' },
  yaml: { id: 'yaml', extensions: ['yaml', 'yml'], mimeType: 'application/yaml' },
  toml: { id: 'toml', extensions: ['toml'], mimeType: 'application/toml' },
  xml: { id: 'xml', extensions: ['xml'], mimeType: 'application/xml' },
  csv: { id: 'csv', extensions: ['csv'], mimeType: 'text/csv' },
  tsv: { id: 'tsv', extensions: ['tsv'], mimeType: 'text/tab-separated-values' },
  srt: { id: 'srt', extensions: ['srt'], mimeType: 'application/x-subrip' },
  vtt: { id: 'vtt', extensions: ['vtt'], mimeType: 'text/vtt' },
}

const targets: Record<string, string[]> = {
  json: ['yaml', 'toml', 'xml', 'csv', 'tsv'],
  yaml: ['json', 'toml', 'xml', 'csv', 'tsv'],
  toml: ['json', 'yaml', 'xml'],
  xml: ['json', 'yaml'],
  csv: ['json', 'yaml', 'xml', 'tsv'],
  tsv: ['json', 'yaml', 'xml', 'csv'],
  srt: ['vtt'],
  vtt: ['srt'],
}

/** The format id of a file name, for the files that convert: `yml` is YAML. */
export function convertibleFormat(name: string): string | undefined {
  const extension = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()
  const id = extension === 'yml' ? 'yaml' : extension
  return id && id in targets ? id : undefined
}

/**
 * The file's own format first (the default, under its own extension), then what it
 * converts to; undefined for a file that converts to nothing.
 */
export function codeSaveFormats(name: string): SaveFormat[] | undefined {
  const own = convertibleFormat(name)
  if (!own) return undefined
  const extension = /\.([^.]+)$/.exec(name)![1]!.toLowerCase()
  const first = formats[own]!
  return [
    { ...first, extensions: [extension, ...first.extensions.filter((e) => e !== extension)] },
    // every conversion but JSON to YAML drops something (comments, null, value types,
    // cue numbers, tags): it is written as a copy and the tab keeps its file
    // (docs/spec/conversions.md, 5; shell.md, Save as type)
    ...targets[own]!.map((id) =>
      own === 'json' && id === 'yaml' ? formats[id]! : { ...formats[id]!, export: true as const },
    ),
  ]
}
