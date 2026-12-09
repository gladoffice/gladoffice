// SPDX-License-Identifier: Apache-2.0
// The first page's title (docs/spec/shell.md, First save suggests the first page's title).
import { expect, it } from 'vitest'
import { createDocument, createText } from './factory'
import type { GroupElement } from '../types'
import { exportStem, firstPageTitle } from './first-title'

const docWith = (...elements: ReturnType<typeof createText>[]) => {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = elements
  return doc
}

it("the first page's title is its title element, else its largest text, else the top-most", () => {
  // the title role wins over a larger text
  expect(
    firstPageTitle(
      docWith(
        createText({ text: 'Huge number', fontSize: 200, y: 0 }),
        createText({ text: '  Spring launch \n plan ', fontSize: 40, y: 500, role: 'title' }),
      ),
    ),
  ).toBe('Spring launch \n plan')
  // so does a title placeholder
  expect(
    firstPageTitle(
      docWith(
        createText({ text: 'Big', fontSize: 90 }),
        createText({ text: 'Deck title', fontSize: 40, placeholder: 'title' }),
      ),
    ),
  ).toBe('Deck title')
  // the largest text
  expect(
    firstPageTitle(
      docWith(
        createText({ text: 'Small print', fontSize: 12, y: 0 }),
        createText({ text: 'Big headline', fontSize: 72, y: 600 }),
      ),
    ),
  ).toBe('Big headline')
  // equals: the top-most; a group's text counts; empty and hidden texts do not
  const doc = docWith(
    createText({ text: 'Lower', fontSize: 30, y: 400 }),
    createText({ text: 'Hidden', fontSize: 99, hidden: true }),
    createText({ text: '   ', fontSize: 99 }),
  )
  const group: GroupElement = {
    id: 'g',
    type: 'group',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    opacity: 1,
    children: [createText({ text: 'Upper', fontSize: 30, y: 10 })],
  }
  doc.pages[0]!.elements.push(group)
  expect(firstPageTitle(doc)).toBe('Upper')
  // only the first page counts
  const second = docWith()
  second.pages.push({ ...second.pages[0]!, id: 'p2', elements: [createText({ text: 'Later' })] })
  expect(firstPageTitle(second)).toBe('')
})

it('an export is named as Save As names the document', () => {
  const untitled = 'Untitled presentation'
  const doc = docWith(createText({ text: 'Smoke text one', fontSize: 60 }))
  doc.name = untitled
  // untitled: the first page's title, made fit for a file name
  expect(exportStem(doc, { untitledName: untitled })).toBe('Smoke text one')
  doc.pages[0]!.elements = [createText({ text: 'Q3: plan?', fontSize: 60 })]
  expect(exportStem(doc, { untitledName: untitled })).toBe('Q3 plan')
  // no text: the untitled name
  doc.pages[0]!.elements = []
  expect(exportStem(doc, { untitledName: untitled })).toBe(untitled)
  // a name of its own, and the file it was opened or saved as, which wins
  doc.pages[0]!.elements = [createText({ text: 'Smoke text one', fontSize: 60 })]
  doc.name = 'Board update'
  expect(exportStem(doc, { untitledName: untitled })).toBe('Board update')
  expect(exportStem(doc, { untitledName: untitled, fileStem: 'Final: v2' })).toBe('Final v2')
})
