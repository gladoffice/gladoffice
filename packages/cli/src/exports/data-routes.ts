// SPDX-License-Identifier: Apache-2.0
// The data area's headless export routes (exports/types.ts): data only, loaded at startup.
// Code & Text's Save As between JSON, YAML, TOML, XML, CSV and TSV (docs/spec/conversions.md,
// 5), its own table (`codeSaveFormats`); SRT and WebVTT are convert's own routes.
import { codeSaveFormats } from '@gladoffice/code/save-formats'
import type { ExportArea } from './types'

const SOURCES = ['json', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv']

export const DATA_EXPORTS: ExportArea = {
  name: 'data',
  routes: Object.fromEntries(
    SOURCES.map((from) => [
      from,
      codeSaveFormats(`data.${from}`)!
        .slice(1)
        .flatMap((format) => format.extensions),
    ]),
  ),
  notes: [
    "json,yaml,yml,toml,xml,csv,tsv → each other as Code & Text's Save As offers (json,yaml→each other, toml, xml, csv, tsv; toml→json,yaml,xml; xml→json,yaml; csv,tsv→json,yaml,xml and each other), the same functions; a source that does not parse or data the target cannot hold writes nothing",
  ],
  brief: "json/yaml/toml/xml/csv/tsv→each other (Code & Text's Save As)",
  load: () => import('./data'),
}
