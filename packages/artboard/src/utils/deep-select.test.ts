// SPDX-License-Identifier: Apache-2.0
// Selecting inside groups (docs/spec/editors.md, Selecting inside groups).
import { describe, expect, it } from 'vitest'
import { createShape, createText } from './factory'
import type { CanvasElement, GroupElement, Page } from '../types'
import {
  clickTarget,
  doubleClick,
  enteredGroup,
  escapeTarget,
  firstChild,
} from './deep-select'

const group = (id: string, children: CanvasElement[], extra: Partial<GroupElement> = {}): GroupElement => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 1,
  children,
  ...extra,
})

// section > wrap > row > card > title (text), card > pic (shape); other > note (text)
const page: Page = {
  id: 'p',
  elements: [
    group('section', [
      group('wrap', [
        group('row', [
          group('card', [createText({ id: 'title', text: 'Hi' }), createShape({ id: 'pic' })]),
        ]),
        createShape({ id: 'rule' }),
      ]),
    ]),
    group('other', [createText({ id: 'note', text: 'n' })]),
    createShape({ id: 'loose' }),
  ],
} as unknown as Page

describe('selecting inside groups', () => {
  it('a click selects the top-level element when no group is entered', () => {
    expect(clickTarget(page, 'title', null)).toBe('section')
    expect(clickTarget(page, 'loose', null)).toBe('loose')
  })

  it('a click inside the entered group selects its child under the pointer', () => {
    expect(clickTarget(page, 'title', 'wrap')).toBe('row')
    expect(clickTarget(page, 'rule', 'wrap')).toBe('rule')
    expect(clickTarget(page, 'pic', 'card')).toBe('pic')
  })

  it('a click outside the entered group selects at the shared level', () => {
    expect(clickTarget(page, 'rule', 'card')).toBe('rule')
    expect(clickTarget(page, 'note', 'card')).toBe('other')
    expect(clickTarget(page, 'loose', 'row')).toBe('loose')
  })

  it("a click on the entered group's own box selects nothing", () => {
    expect(clickTarget(page, 'wrap', 'wrap')).toBeNull()
    expect(clickTarget(page, 'section', 'card')).toBeNull()
  })

  it('double-click enters one level per double-click', () => {
    // the first click selected the section; it was not selected before the gesture
    expect(doubleClick(page, 'pic', null, [])).toEqual({ kind: 'select', id: 'wrap' })
    expect(doubleClick(page, 'pic', 'section', ['wrap'])).toEqual({ kind: 'select', id: 'row' })
    expect(doubleClick(page, 'pic', 'wrap', ['row'])).toEqual({ kind: 'select', id: 'card' })
    expect(doubleClick(page, 'pic', 'row', ['card'])).toEqual({ kind: 'select', id: 'pic' })
    // a text not under a selected group is selected, then opened (edited)
    expect(doubleClick(page, 'title', null, [])).toEqual({ kind: 'select', id: 'wrap' })
    expect(doubleClick(page, 'title', 'card', ['title'])).toEqual({ kind: 'open', id: 'title' })
    expect(doubleClick(page, 'loose', null, [])).toEqual({ kind: 'open', id: 'loose' })
  })

  it('double-click on a text inside a group selected before edits it', () => {
    expect(doubleClick(page, 'title', null, ['section'])).toEqual({ kind: 'edit', id: 'title' })
    expect(doubleClick(page, 'title', 'section', ['wrap'])).toEqual({ kind: 'edit', id: 'title' })
    // a group selected elsewhere does not count
    expect(doubleClick(page, 'title', null, ['other'])).toEqual({ kind: 'select', id: 'wrap' })
  })

  it('ctrl-click selects the deepest element', () => {
    expect(clickTarget(page, 'title', null, true)).toBe('title')
    expect(clickTarget(page, 'title', 'other', true)).toBe('title')
    expect(doubleClick(page, 'title', null, [], true)).toEqual({ kind: 'open', id: 'title' })
  })

  it('esc goes up one level at a time', () => {
    const climb: string[][] = []
    let sel = ['title']
    while (sel.length) {
      sel = escapeTarget(page, sel)
      climb.push(sel)
    }
    expect(climb).toEqual([['card'], ['row'], ['wrap'], ['section'], []])
  })

  it('enter selects the first child and shift-enter the parent', () => {
    expect(firstChild(page, ['section'])).toBe('wrap')
    expect(firstChild(page, ['card'])).toBe('title')
    expect(firstChild(page, ['title'])).toBeNull()
    expect(firstChild(page, ['section', 'other'])).toBeNull()
    expect(escapeTarget(page, ['wrap'])).toEqual(['section'])
  })

  it('a selection across groups enters none', () => {
    expect(enteredGroup(page, ['title', 'pic'])?.id).toBe('card')
    expect(enteredGroup(page, ['title', 'note'])).toBeNull()
    expect(enteredGroup(page, ['section'])).toBeNull()
    expect(enteredGroup(page, [])).toBeNull()
  })
})
