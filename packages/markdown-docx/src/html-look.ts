// SPDX-License-Identifier: Apache-2.0
// The look of an HTML page on its way to Word, which Markdown has no form for
// (docs/spec/docs-alt-chunks.md): the caller notes it on the elements as `data-text-color` and
// `data-fill` (six hex digits) and `data-align`; nothing else of the page's look is read.
import type { Extension, Extensions, Mark } from '@tiptap/core'

const COLOR = /^[0-9A-F]{6}$/
const ALIGN = /^(?:left|center|right|justify)$/

const noted = (name: string, valid: RegExp) => ({
  default: null,
  parseHTML: (element: HTMLElement) => valid.exec(element.getAttribute(name) ?? '')?.[0] ?? null,
})

export function lookExtensions(core: {
  Extension: typeof Extension
  Mark: typeof Mark
}): Extensions {
  const mark = (name: string, attribute: string, tag: string) =>
    core.Mark.create({
      name,
      addAttributes: () => ({ color: noted(attribute, COLOR) }),
      // the element is read by its own rule too
      parseHTML: () => [{ tag, consuming: false }],
      renderHTML: () => ['span', 0],
    })
  return [
    mark('textColor', 'data-text-color', '[data-text-color]'),
    mark('textFill', 'data-fill', '[data-fill]:not(p,h1,h2,h3,h4,h5,h6,td,th)'),
    core.Extension.create({
      name: 'blockLook',
      addGlobalAttributes: () => [
        {
          types: ['paragraph', 'heading'],
          attributes: { align: noted('data-align', ALIGN), fill: noted('data-fill', COLOR) },
        },
        { types: ['tableCell', 'tableHeader'], attributes: { fill: noted('data-fill', COLOR) } },
      ],
    }),
  ]
}
