// SPDX-License-Identifier: Apache-2.0
// Save As in another format (docs/spec/conversions.md, Data and subtitle conversions):
// text → value → text for JSON, YAML, TOML, XML and CSV, and SRT ↔ WebVTT. This module
// and the YAML and TOML libraries load only when a conversion runs. The CLI's `convert`
// runs the same functions (`@gladoffice/code/convert`; XML needs a DOM there).
import { csvToValue, isObject, swapDelimiter, valueToCsv } from './csv'
import { ConvertError } from './error'
import { convertText as convertSubtitles } from '@gladoffice/subtitles-core/document'
import { valueToXml, xmlToValue } from './xml'

export { convertReason } from './strings'
export { csvToValue } from './csv'

const DELIMITERS: Partial<Record<string, ',' | '\t'>> = { csv: ',', tsv: '\t' }

/** The open file's text in another format; throws a ConvertError when it cannot be made. */
export async function convertText(text: string, from: string, to: string): Promise<string> {
  if ((from === 'srt' && to === 'vtt') || (from === 'vtt' && to === 'srt'))
    return convertSubtitles(text, from, to).text
  // CSV ↔ TSV keeps every cell as text: duplicate headers, big numbers, a header-only file
  if (DELIMITERS[from] && DELIMITERS[to])
    return swapDelimiter(text, DELIMITERS[from], DELIMITERS[to])
  return write(await read(text, from, to), to)
}

async function read(text: string, format: string, to: string): Promise<unknown> {
  try {
    switch (format) {
      case 'json':
        return JSON.parse(text.replace(/^\ufeff/, ''), to === 'yaml' ? keepInteger : undefined)
      case 'yaml':
        return (await import('yaml')).parse(text, { intAsBigInt: to === 'json' })
      case 'toml':
        return (await import('smol-toml')).parse(text)
      case 'xml':
        return xmlToValue(text)
      case 'csv':
      case 'tsv':
        return csvToValue(text, format === 'tsv' ? '\t' : ',')
    }
  } catch (error) {
    if (error instanceof ConvertError) throw error
    // the parser's own message, which names the line
    throw new ConvertError('parse', {
      reason: error instanceof Error ? error.message : String(error),
    })
  }
  throw new Error(`No conversion from ${format}`)
}

// The reviver sees the original digits even when the parsed number has already rounded.
function keepInteger(_key: string, value: unknown, context?: { source?: string }): unknown {
  return typeof value === 'number' &&
    !Number.isSafeInteger(value) &&
    context?.source &&
    /^-?\d+$/.test(context.source)
    ? BigInt(context.source)
    : value
}

// A browser without JSON.rawJSON writes the rounded number.
function jsonValue(_key: string, value: unknown): unknown {
  if (typeof value !== 'bigint') return value
  const { rawJSON } = JSON as JSON & { rawJSON?: (text: string) => unknown }
  return rawJSON ? rawJSON(String(value)) : Number(value)
}

async function write(value: unknown, format: string): Promise<string> {
  switch (format) {
    case 'json':
      return `${JSON.stringify(value, jsonValue, 2)}\n`
    case 'yaml':
      return (await import('yaml')).stringify(value)
    case 'toml': {
      if (!isObject(value)) throw new ConvertError('tomlObject')
      return (await import('smol-toml')).stringify(withoutNull(value))
    }
    case 'xml':
      return valueToXml(value)
    case 'csv':
      return valueToCsv(value)
    case 'tsv':
      return valueToCsv(value, '\t')
  }
  throw new Error(`No conversion to ${format}`)
}

/** TOML has no null: such keys and array items are left out. */
function withoutNull(value: unknown): unknown {
  if (Array.isArray(value))
    return value.filter((item) => item !== null && item !== undefined).map(withoutNull)
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== null && item !== undefined)
      .map(([key, item]) => [key, withoutNull(item)]),
  )
}
