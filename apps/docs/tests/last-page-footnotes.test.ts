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
