// SPDX-License-Identifier: Apache-2.0
/**
 * Insert > Header, Footer and Page Number act on the page of the caret, and a page number joins
 * what a header holds (docs-insert-ui.md, Headers and footers).
 */
import { PAGE_MARK, parseDocx, readSections } from '@gladoffice/docx-engine'
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { fixture } from './helpers/agent-controller-fixture'

type Controller = Awaited<ReturnType<typeof fixture>>['controller']

/** six sections, each with a header of its own and no footer, a page each; the caret in `at` */
async function sections(at: number) {
  const opened = await fixture('09-sections-orientation.docx')
  const { controller: c } = opened
  const infos = readSections(c.doc!.parsed)
  expect(infos).toHaveLength(6)
  const first = infos[at]!.firstBlockIndex
  c.editor.state.doc.forEach((node, pos) => {
    if (node.attrs.docxIndex === first) c.editor.commands.setTextSelection(pos + 1)
  })
  c.pageLayoutRef.current = {
    blocks: (Array.from(c.editor.view.dom.children) as HTMLElement[]).flatMap((el) => {
      const docxIndex = Number(el.dataset.idx)
      const section = infos.findIndex((info) => docxIndex <= info.lastBlockIndex)
      return el.dataset.idx ? [{ el, docxIndex, top: section * 1000, height: 10 }] : []
    }),
    slices: infos.map((_, section) => ({
      start: section * 1000,
      end: section * 1000 + 900,
      section,
    })),
    sections: infos,
  }
  flushSync()
  return opened
}
const act = (c: Controller, action: Parameters<Controller['ribbonActions']['onHfAction']>[0]) => {
  c.ribbonActions.onHfAction(action)
  flushSync()
}
const texts = (c: Controller, kind: 'header' | 'footer', variant: 'default' | 'even' = 'default') =>
  [0, 1, 2, 3, 4, 5].map((si) => {
    const { value } = c.hfResolveAt(si, kind, variant)
    return value?.paras?.map((p) => p.runs.map((r) => r.text).join('')) ?? []
  })

it("a page number goes above what the header of the caret's section holds, in its section only", async () => {
  const { controller: c, serialize } = await sections(2)
  const before = texts(c, 'header')
  expect(before[2]!.join('')).not.toBe('')
  act(c, { type: 'pageNumber', kind: 'header', align: 'center' })
  const numbered = before.map((paras, i) => (i === 2 ? [PAGE_MARK, ...paras] : paras))
  expect(texts(c, 'header')).toEqual(numbered)
  // another place takes the number along, not a second one
  act(c, { type: 'pageNumber', kind: 'header', align: 'right' })
  expect(texts(c, 'header')).toEqual(numbered)
  expect(c.hfResolveAt(2, 'header', 'default').value!.paras![0]!.align).toBe('right')

  const saved = await parseDocx((await serialize()).bytes)
  const parts = readSections(saved).map((s) => saved.hfParts![s.headerRefs.default!]!)
  expect(parts.map((p) => p.hasPageNumber)).toEqual([false, false, true, false, false, false])
  expect(parts[2]!.paras.map((p) => p.runs.map((r) => r.text).join(''))).toEqual(numbered[2])

  act(c, { type: 'removePageNumbers' })
  expect(texts(c, 'header')).toEqual(before)
})

it('Remove Header empties the header of the section of the caret', async () => {
  const { controller: c } = await sections(4)
  const before = texts(c, 'header')
  act(c, { type: 'remove', kind: 'header' })
  expect(texts(c, 'header')).toEqual(before.map((paras, i) => (i === 4 ? [] : paras)))
})

it('sections linked to the previous one share a new footer, as in Word', async () => {
  const { controller: c } = await sections(3)
  act(c, { type: 'pageNumber', kind: 'footer', align: 'center' })
  expect(texts(c, 'footer')).toEqual(Array(6).fill([PAGE_MARK]))
})

it('the header kind is that of the page of the caret', async () => {
  const { controller: c } = await sections(1)
  act(c, { type: 'evenOddHf', on: true })
  const before = texts(c, 'header')
  act(c, { type: 'pageNumber', kind: 'header', align: 'center' })
  expect(texts(c, 'header')).toEqual(before)
  expect(texts(c, 'header', 'even')[1]).toEqual([PAGE_MARK])
})

it('Edit Header opens the header of the page of the caret', async () => {
  const { controller: c } = await sections(2)
  const strip = c.editor.view.dom.parentElement!.appendChild(document.createElement('div'))
  strip.className = 'page-gap-hf page-hf-header'
  Object.assign(strip.dataset, { hfKind: 'header', hfSection: '2', hfPageIdx: '2' })
  act(c, { type: 'edit', kind: 'header' })
  expect(c.hfEditing).toMatchObject({ kind: 'header', section: 2, pageIdx: 2 })
  act(c, { type: 'close' })
})
