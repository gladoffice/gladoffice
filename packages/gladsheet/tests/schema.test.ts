// SPDX-License-Identifier: Apache-2.0
// The published JSON Schema of workbook.json agrees with the reader: what it accepts opens, and
// what it rejects the reader refuses (except a field a newer minor added).
import { dec, enc } from '@gladoffice/gladformat'
import { METADATA_JSON_SCHEMA } from '@gladoffice/gladformat/metadata'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { checkGladsheet, xlsxToGladsheet, type GladsheetFiles } from '../src/index'
import { gladsheetSchema } from '../src/schema'
import { orders, xlsxOf } from './book'

const ajv = new Ajv2020({ strict: true })
const validate = ajv.compile(
  gladsheetSchema('https://gladoffice.com/schema/gladsheet.json', METADATA_JSON_SCHEMA),
)

const real = xlsxToGladsheet(xlsxOf(orders({ rows: 3 })))
const realJson = JSON.parse(dec(real.get('workbook.json')!))
const minimal = { format: 'gladsheet', schema: 1, workbookPart: 'xl/workbook.xml' }

/** the reader's verdict on a workbook.json (the real workbook's other entries around it) */
function opens(json: unknown): boolean {
  const files: GladsheetFiles = new Map(real)
  files.set('workbook.json', enc(JSON.stringify(json)))
  try {
    return !checkGladsheet(files).some((i) => i.severity === 'error')
  } catch (error) {
    // a newer major: the one newer-file error of every format
    if ((error as { code?: string }).code === 'newer_format') return false
    throw error
  }
}
const mutate = (edit: (j: any) => void) => {
  const j = structuredClone(realJson)
  edit(j)
  return j
}

describe('the .gladsheet JSON Schema', () => {
  it('accepts the envelopes the writer makes and the minimal one', () => {
    for (const json of [
      minimal,
      realJson,
      { ...realJson, name: 'Book', extensions: { 'com.x': 1 } },
      {
        ...realJson,
        minor: 0,
        info: { title: 'T', authors: [{ name: 'Ann', role: 'editor' }], language: ['fr', 'en'] },
      },
    ]) {
      expect(validate(json), ajv.errorsText(validate.errors)).toBe(true)
      expect(opens(json)).toBe(true)
    }
    expect(realJson.minor).toBe(0)
  })

  it('rejects what the reader refuses', () => {
    const bad: [string, unknown][] = [
      ['an unknown field', mutate((j) => (j.colour = 'red'))],
      ['another schema', mutate((j) => (j.schema = 2))],
      ['another format', mutate((j) => (j.format = 'gladdoc'))],
      ['no workbookPart', mutate((j) => delete j.workbookPart)],
      ['a workbookPart that leaves the package', mutate((j) => (j.workbookPart = '../x.xml'))],
      ['a default style that is not a hash', mutate((j) => (j.defaultStyle = 'plain'))],
      ['an active sheet that is not an id', mutate((j) => (j.activeSheet = 'Orders'))],
      ['a minor that is not a whole number', mutate((j) => (j.minor = 'one'))],
      ['a name that is not text', mutate((j) => (j.name = 7))],
      ['extensions that are not an object', mutate((j) => (j.extensions = []))],
      ['info that is not an object', mutate((j) => (j.info = 'T'))],
      ['an unknown field of info', mutate((j) => (j.info = { colour: 'red' }))],
      ['a language that is not a list', mutate((j) => (j.info = { language: 'en' }))],
      ['an author without a name', mutate((j) => (j.info = { authors: [{ role: 'editor' }] }))],
    ]
    for (const [what, json] of bad) {
      expect(validate(json), `the schema accepts ${what}`).toBe(false)
      expect(opens(json), `the reader opens ${what}`).toBe(false)
    }
  })

  it('a field of a newer minor is the one thing the schema rejects and the reader opens', () => {
    const newer = mutate((j) => ((j.minor = 1), (j.colour = 'red')))
    expect(validate(newer)).toBe(false)
    expect(opens(newer)).toBe(true)
  })
})
