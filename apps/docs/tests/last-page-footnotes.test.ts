// SPDX-License-Identifier: Apache-2.0
/**
 * The last page's footnotes sit at the bottom of its text area, like every other page's
 * (docs/spec/docs-word-fidelity.md, section 5; corpus footnote_spacing_hanging_para).
 */
import { expect, it, vi } from 'vitest'
import PageNotes from '../src/web-svelte/PageNotes.svelte'
import { renderNative } from './helpers/native-component'
import { lastPageFootnoteArea } from '../src/renderer/last-page-footnotes'
import { FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'

vi.mock('react', () => {
  throw new Error('Native page notes must not import React')
})

const item = (id: string, height: number, extra: object = {}) => ({
  id,
  no: Number(id),
  text: `note ${id}`,
  height,
  ...extra,
})

it("the last page's footnote area ends at the bottom margin line", () => {
  const area = lastPageFootnoteArea({
    items: [item('1', 32), item('2', 16)],
    paperTop: 2200,
    pageHeightPx: 1056,
    marginBottomPx: 75.6,
    left: 113.4,
    width: 646.9,
  })!
  expect(area.top + 32 + 16 + FOOTNOTE_SEPARATOR_H).toBeCloseTo(2200 + 1056 - 75.6)
  expect(area).toMatchObject({ left: 113.4, width: 646.9 })
  expect(area.items.map((i) => i.id)).toEqual(['1', '2'])
  expect(
    lastPageFootnoteArea({
      items: [],
      paperTop: 0,
      pageHeightPx: 1056,
      marginBottomPx: 96,
      left: 96,
      width: 624,
    }),
  ).toBeNull()
})

it('the anchored footnote area draws each entry in its own style', async () => {
  const area = {
    top: 900,
    left: 113,
    width: 647,
    items: [
      item('1', 32, {
        fontSizePt: 10,
        lineHeightPx: 15,
        fontFamily: 'Arial',
        indentLeftPx: 48,
        indentFirstLinePx: -48,
      }),
    ],
  }
  const { container, unmount } = renderNative(PageNotes, {
    lang: 'en',
    canEdit: true,
    kind: 'footnote',
    notes: [{ id: '1', text: 'note 1' }],
    area,
    onEdit: () => {},
    onDelete: () => {},
  })
  const root = container.querySelector<HTMLElement>('.page-notes')!
  expect(root.classList.contains('page-footnotes-anchored')).toBe(true)
  expect(root.style.top).toBe('900px')
  expect(root.style.left).toBe('113px')
  expect(root.style.width).toBe('647px')
  const row = root.querySelector<HTMLElement>('.page-note')!
  expect(row.style.fontSize).toBe('10pt')
  expect(row.style.lineHeight).toBe('15px')
  expect(row.style.minHeight).toBe('32px')
  const text = row.querySelector<HTMLElement>('.page-note-text')!
  expect(text.style.paddingLeft).toBe('48px')
  expect(text.style.textIndent).toBe('-48px')
  // one number, drawn inside the indented text
  expect(row.querySelectorAll('sup')).toHaveLength(1)
  expect(text.querySelector('sup')?.textContent).toBe('1')
  expect(text.textContent).toContain('note 1')
  expect(row.querySelector('button')).not.toBeNull()
  await unmount()
})

it('a vertical note that began on an earlier page shows its end on the last page', async () => {
  const flow = { mode: 'btLr' as const, linePx: 900 }
  const { container, unmount } = renderNative(PageNotes, {
    lang: 'en',
    canEdit: true,
    kind: 'footnote',
    notes: [
      { id: '1', text: 'note 1' },
      { id: '2', text: 'note 2' },
    ],
    // both have been drawn in a page gap
    skipIds: new Set(['1', '2']),
    area: {
      top: 90,
      left: 96,
      width: 66,
      height: 900,
      items: [item('2', 50, { flow, fromPx: 300 })],
    },
    onEdit: () => {},
    onDelete: () => {},
  })
  const root = container.querySelector<HTMLElement>('.page-notes')!
  expect(root.className).toContain('doc-vert-notes doc-notes-go-on')
  expect(root.style.height).toBe('900px')
  const texts = [...root.querySelectorAll<HTMLElement>('.page-note-text')]
  expect(texts.map((el) => el.textContent)).toEqual(['2note 2'])
  // its own lines only: the ones above are cut off
  expect(texts[0].style.overflow).toBe('hidden')
  expect(texts[0].firstElementChild!.getAttribute('style')).toContain('-300px')
  await unmount()
})

it('a vertical canvas endnote shows only its page fragment with the endnote mark', async () => {
  const flow = { mode: 'tbRl' as const, linePx: 624 }
  const { container, unmount } = renderNative(PageNotes, {
    lang: 'en',
    kind: 'endnote',
    notes: [
      { id: '1', text: 'note 1' },
      { id: '2', text: 'note 2' },
    ],
    area: {
      left: 120,
      top: 96,
      width: 600,
      height: 624,
      separator: false,
      items: [item('2', 600, { flow, fromPx: 100 })],
    },
    onEdit: () => {},
    onDelete: () => {},
  })
  const root = container.querySelector<HTMLElement>('.page-endnotes')!
  expect(root.style.writingMode).toBe('vertical-rl')
  expect(root.classList.contains('no-separator')).toBe(true)
  expect(root.querySelectorAll('.page-note')).toHaveLength(1)
  const text = root.querySelector<HTMLElement>('.page-note-text')!
  expect(text.textContent).toBe('iinote 2')
  expect(text.style.blockSize).toBe('600px')
  expect(text.firstElementChild!.getAttribute('style')).toContain('-100px')
  await unmount()
})
