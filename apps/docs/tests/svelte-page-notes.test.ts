// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import Notes from '../src/web-svelte/PageNotes.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import type { PageNotesProps } from '../src/renderer/header-footer-ui'
vi.mock('react', () => {
  throw new Error('Svelte notes must not import React')
})
const disposers: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
})
function setup(extra: Partial<PageNotesProps> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const onEdit = vi.fn(),
    onDelete = vi.fn()
  const props = createComponentProps<PageNotesProps>({
    lang: 'en',
    kind: 'footnote',
    notes: [
      { id: 'a', text: 'First' },
      { id: 'b', text: 'Second' },
    ],
    skipIds: new Set(),
    top: null,
    canEdit: true,
    onEdit,
    onDelete,
    ...extra,
  })
  const component = flushSync(() => mount(Notes, { target, props }))
  disposers.push(() => unmount(component))
  return { target, props, onEdit, onDelete }
}
it('keeps footnote numbering in full-list order and honors supplied numbering', () => {
  const { target, props, onEdit, onDelete } = setup({ skipIds: new Set(['a']) })
  expect(target.querySelector('sup')?.textContent).toBe('2')
  const buttons = target.querySelectorAll<HTMLButtonElement>('button')
  buttons[0].click()
  buttons[1].click()
  expect(onEdit).toHaveBeenCalledExactlyOnceWith('b')
  expect(onDelete).toHaveBeenCalledExactlyOnceWith('b')
  flushSync(() => {
    props.numberOf = (_, index) => index + 10
  })
  expect(target.querySelector('sup')?.textContent).toBe('11')
  flushSync(() => {
    props.skipIds = new Set(['a', 'b'])
  })
  expect(target.querySelector('.page-notes')).toBeNull()
})
it('retains endnote anchors, roman marks and unmarked empty notes', () => {
  const { target, props } = setup({
    kind: 'endnote',
    top: 421.5,
    notes: [
      { id: 'a', text: '', noRefMark: true },
      { id: 'b', text: 'Second' },
    ],
  })
  expect(target.querySelectorAll('.page-note')).toHaveLength(2)
  expect(target.querySelector('sup')?.textContent).toBe('ii')
  expect(target.querySelector<HTMLElement>('.page-endnotes-anchored')?.style.top).toBe('421.5px')
  flushSync(() => {
    props.top = null
    props.numberOf = () => 12
  })
  expect(target.querySelector('.page-endnotes-anchored')).toBeNull()
  expect(target.querySelector('sup')?.textContent).toBe('xii')
})
it('preserves keyed note focus and text across all 21 live languages', async () => {
  const { target, props } = setup()
  const button = target.querySelector<HTMLButtonElement>('button')!
  button.focus()
  for (const code of LANGS) {
    flushSync(() => {
      props.lang = code
    })
    expect(target.querySelector('button')).toBe(button)
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-label')).toBe(translate(code, 'appEditFootnote'))
    expect([...target.querySelectorAll('.page-note-text')].map((n) => n.textContent)).toEqual([
      'First',
      'Second',
    ])
  }
  flushSync(() => {
    props.notes = [...props.notes].reverse()
  })
  await tick()
  expect(target.querySelectorAll('button')[2]).toBe(button)
  expect(document.activeElement).toBe(button)
})
it('guards note edits and deletion after permission loss or note removal', () => {
  const { target, props, onEdit, onDelete } = setup()
  const [edit, remove] = target.querySelectorAll<HTMLButtonElement>('button')
  flushSync(() => {
    props.canEdit = false
  })
  expect(edit.disabled).toBe(true)
  expect(remove.disabled).toBe(true)
  edit.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  remove.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  flushSync(() => {
    props.canEdit = true
    props.notes = []
  })
  edit.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  remove.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  expect(onEdit).not.toHaveBeenCalled()
  expect(onDelete).not.toHaveBeenCalled()
})
