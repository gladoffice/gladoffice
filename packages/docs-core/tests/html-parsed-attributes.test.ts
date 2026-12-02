// SPDX-License-Identifier: Apache-2.0
// Pasted HTML fills no node or mark attribute from a same-named HTML attribute
// (docs/spec/docs-native-clipboard.md): every attribute of every editor list is
// HTML-inert unless HTML_PARSED_ATTRIBUTES names it, and those validate their input.
import { expect, it } from 'vitest'
import { getAttributesFromExtensions, resolveExtensions, type Extensions } from '@tiptap/core'
import { editorExtensions, textboxSubExtensions } from '../src/editor/extensions'
import { hfSubExtensions } from '../src/editor/hf-editor'
import { HTML_PARSED_ATTRIBUTES } from '../src/editor/html-inert'

const RAW_XML = '<w:r><w:t>INJECTED</w:t></w:r>'

function parseableAttributes(extensions: Extensions): string[] {
  const readable: string[] = []
  for (const { type, name, attribute } of getAttributesFromExtensions(
    resolveExtensions(extensions),
  )) {
    if (HTML_PARSED_ATTRIBUTES[type]?.includes(name)) continue
    const el = document.createElement('span')
    el.setAttribute(name, RAW_XML)
    const value = attribute.parseHTML ? attribute.parseHTML(el) : RAW_XML
    if (value != null && value !== '') readable.push(`${type}.${name}`)
  }
  return readable
}

it('Docs paste fills no attribute from a same-named HTML attribute', () => {
  expect(parseableAttributes(editorExtensions)).toEqual([])
  expect(parseableAttributes(textboxSubExtensions)).toEqual([])
  expect(parseableAttributes(hfSubExtensions)).toEqual([])
})

it('Docs paste reads table cell spans only as whole numbers', () => {
  const spans = getAttributesFromExtensions(resolveExtensions(editorExtensions)).filter(
    (a) => a.type === 'docTableCell' && (a.name === 'colspan' || a.name === 'rowspan'),
  )
  expect(spans).toHaveLength(2)
  const td = document.createElement('td')
  for (const { name, attribute } of spans) {
    td.setAttribute(name, '3')
    expect(attribute.parseHTML?.(td)).toBe(3)
    for (const bad of ['0', '-1', '2.5', '1e3', RAW_XML, '99999']) {
      td.setAttribute(name, bad)
      expect(attribute.parseHTML?.(td)).toBeNull()
    }
  }
})

it('Docs renders model attributes without merging them into HTML attributes', () => {
  const attributes = getAttributesFromExtensions(resolveExtensions(editorExtensions))
  expect(
    attributes
      .filter((a) => a.type === 'docParagraph' || a.type === 'docTextStyle')
      .filter((a) => a.attribute.rendered)
      .map((a) => a.name),
  ).toEqual([])
})
