// SPDX-License-Identifier: Apache-2.0
// The Info op every domain's catalog shares (docs/spec/document-info.md, Agents).
import { describe, expect, it } from 'vitest'
import {
  INFO_OP,
  cleanInfo,
  infoOpEntry,
  infoOpError,
  infoOpPatch,
  infoOpSchema,
  patchInfo,
} from '../src/metadata-op'

const OFFICE = { extra: ['subject', 'category', 'company'] } as const

describe('the Info op', () => {
  it('one entry names every field the domain takes, typed', () => {
    const entry = infoOpEntry('document', "the file's Info", OFFICE)
    expect(entry.op).toBe(INFO_OP)
    expect(entry.signature).toBe(
      '{title?, description?, keywords?: [string], authors?: [{name, role?}], license?, licenseText?, source?, language?: [string], subject?, category?, company?}',
    )
    expect(Object.keys(entry.schema!.properties!)).toEqual([
      'op',
      ...entry.signature.replace('{name, role?}', '').match(/\w+(?=\?)/g)!,
    ])
    // "" removes a field, so the schema takes it
    expect(entry.schema!.properties!.title).not.toHaveProperty('minLength')
  })

  it('a domain takes a subset of the fields under a name of its own', () => {
    const options = {
      name: 'pdf_metadata_set',
      fields: ['title', 'authors'] as const,
      extra: ['creator'],
    }
    expect(Object.keys(infoOpSchema(options).properties!)).toEqual([
      'op',
      'title',
      'authors',
      'creator',
    ])
    expect(infoOpError({ op: 'pdf_metadata_set', title: 'A', creator: 'B' }, options)).toBeNull()
    expect(
      infoOpError(
        { op: 'pdf_metadata_set', license: 'MIT' },
        { ...options, elsewhere: () => "a PDF's Info cannot hold it" },
      ),
    ).toBe(
      `pdf_metadata_set: unknown field "license" (a PDF's Info cannot hold it); fields: title, authors, creator`,
    )
  })

  it('older names and misspellings are refused with the field to use', () => {
    expect(infoOpError({ op: INFO_OP, author: 'Ada', titel: 'x' })).toBe(
      'setDocumentInfo: unknown fields "author" (use authors: [{name, role?}]), "titel" (did you mean "title"?); fields: title, description, keywords, authors, license, licenseText, source, language',
    )
    expect(infoOpError({ op: INFO_OP, comments: 'x' })).toMatch(/"comments" \(use description\)/)
  })

  it('malformed values are refused by their path', () => {
    expect(infoOpError({ op: INFO_OP, language: ['not a tag'], license: 'MIT OR' })).toMatch(
      /license, language\[0\] are not valid/,
    )
    expect(infoOpError({ op: INFO_OP, subject: 3 }, OFFICE)).toBe(
      'setDocumentInfo: subject must be a string ("" removes it)',
    )
    expect(infoOpError({ op: INFO_OP, title: '', keywords: [] })).toBeNull()
  })

  it("a domain's own string with a character XML cannot hold is refused", () => {
    expect(infoOpError({ op: INFO_OP, company: 'Acme\u0001' }, OFFICE)).toBe(
      'setDocumentInfo: company holds a character a file cannot store (a control character or half a surrogate pair)',
    )
    expect(infoOpError({ op: INFO_OP, company: 'Acme\tLtd' }, OFFICE)).toBeNull()
  })

  it('a patch sets the fields given, removes the emptied ones and keeps the others', () => {
    const info = { title: 'Old', keywords: ['a'], subject: 'S', company: 'C' }
    const patch = infoOpPatch({ op: INFO_OP, title: 'New', keywords: [], company: '' })
    expect(patchInfo(info, patch, OFFICE.extra)).toEqual({ title: 'New', subject: 'S' })
    expect(
      cleanInfo({ authors: [{ name: 'Ada', role: 'author' }], company: '' }, OFFICE.extra),
    ).toEqual({ authors: [{ name: 'Ada' }] })
  })
})
