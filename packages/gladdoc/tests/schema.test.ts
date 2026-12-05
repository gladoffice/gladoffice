// SPDX-License-Identifier: Apache-2.0
// The published JSON Schema of document.json agrees with the reader: what it accepts opens, and
// what it rejects the reader refuses (except a field a newer minor added).
import { readFileSync } from 'node:fs'
import { METADATA_JSON_SCHEMA } from '@gladoffice/gladformat/metadata'
import Ajv2020 from 'ajv/dist/2020'
import { strFromU8, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { checkGladdoc, docxToGladdoc, type GladdocFiles } from '../src/index'
import { MIMETYPE } from '../src/known'
import { gladdocSchema } from '../src/schema'

const ajv = new Ajv2020({ strict: true })
const validate = ajv.compile(
  gladdocSchema('https://gladoffice.com/schema/gladdoc.json', METADATA_JSON_SCHEMA),
)

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/docs/${name}`, import.meta.url)))
const real = docxToGladdoc(fixture('13-comments.docx'))
const realJson = JSON.parse(strFromU8(real.get('document.json')!))
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const minimal = {
  format: 'gladdoc',
  schema: 1,
  parts: [
    {
      part: 'word/document.xml',
      kind: 'text',
      file: 'text/document.gdt',
      root: { name: 'w:document', attrs: [['xmlns:w', W]] },
    },
  ],
}

/** the reader's verdict on a document.json (the rest of a minimal file around it) */
function opens(json: unknown): boolean {
  const files: GladdocFiles = new Map(
    Object.entries({
      mimetype: MIMETYPE,
      'document.json': JSON.stringify(json),
      'text/document.gdt': '#gdt 1\n#part word/document.xml\n#body\n00000001 p | Hi\n',
      'comments/x.gdt': '',
    }).map(([k, v]) => [k, strToU8(v)]),
  )
  try {
    return !checkGladdoc(files).some((i) => i.severity === 'error')
  } catch (error) {
    // a newer major: the one newer-file error of every format
    if ((error as { code?: string }).code === 'newer_format') return false
    throw error
  }
}
const mutate = (edit: (j: any) => void) => {
  const j = structuredClone(minimal)
  edit(j)
  return j
}

describe('the .gladdoc JSON Schema', () => {
  it('accepts the envelopes the writer makes and the minimal one', () => {
    const info = {
      title: 'T',
      keywords: ['a'],
      authors: [{ name: 'Ann', role: 'editor' }],
      license: 'MIT',
      language: ['fr', 'en'],
    }
    for (const json of [
      minimal,
      { ...minimal, minor: 0, name: 'A', wrap: true },
      { ...minimal, minor: 0, info },
      realJson,
    ]) {
      expect(validate(json), ajv.errorsText(validate.errors)).toBe(true)
      // the real envelope names parts the minimal file around it does not have
      if (json !== realJson) expect(opens(json)).toBe(true)
    }
    expect(realJson.minor).toBe(0)
    expect(realJson.info.title).toBe('Comments')
  })

  it('rejects what the reader refuses', () => {
    const bad: [string, unknown][] = [
      ['an unknown field', mutate((j) => (j.colour = 'red'))],
      ['an unknown field of a part', mutate((j) => (j.parts[0].shade = 1))],
      ['another schema', mutate((j) => (j.schema = 2))],
      ['another format', mutate((j) => (j.format = 'gladsheet'))],
      ['no parts', mutate((j) => delete j.parts)],
      ['a minor that is not a whole number', mutate((j) => (j.minor = -1))],
      ['a name that is not text', mutate((j) => (j.name = 7))],
      ['a part of an unknown kind', mutate((j) => (j.parts[0].kind = 'blob'))],
      ['a text part without its file', mutate((j) => delete j.parts[0].file)],
      ['a text part without its root', mutate((j) => delete j.parts[0].root)],
      [
        'a set part without its dir',
        mutate((j) => ((j.parts[0].kind = 'set'), delete j.parts[0].file)),
      ],
      ['an entry path that leaves the package', mutate((j) => (j.parts[0].file = '../x.gdt'))],
      ['an absolute entry path', mutate((j) => (j.parts[0].file = '/x.gdt'))],
      [
        'a root attribute that is not a pair',
        mutate((j) => (j.parts[0].root.attrs = [['xmlns:w']])),
      ],
      [
        'a rule that is not known',
        mutate((j) => ((j.parts[0].kind = 'derived'), (j.parts[0].rule = 'x'))),
      ],
      ['relTypes that are not text', mutate((j) => (j.relTypes = { a: 1 }))],
      ['info that is not an object', mutate((j) => (j.info = 'T'))],
      ['an unknown field of info', mutate((j) => (j.info = { colour: 'red' }))],
      ['a language that is not a list', mutate((j) => (j.info = { language: 'en' }))],
      ['an author without a name', mutate((j) => (j.info = { authors: [{ role: 'editor' }] }))],
      [
        'an unknown field of an author',
        mutate((j) => (j.info = { authors: [{ name: 'A', x: 1 }] })),
      ],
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
