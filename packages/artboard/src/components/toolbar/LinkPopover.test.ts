// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { loadSelect } from '@gladoffice/ui/svelte/lazy-select'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import LinkPopover from './LinkPopover.svelte'
import { pick, rows } from '../../../tests/select'

// the popover's LazySelect fields, as after the idle load
beforeAll(async () => void (await loadSelect()))

const a = createText({ id: 'a', link: { url: 'https://a.example' } })
const b = createText({ id: 'b', link: { url: 'https://b.example' } })

beforeEach(() => {
  const doc = createDocument({ width: 400, height: 300 })
  doc.pages[0].elements = [a, b]
  editor.loadDoc(doc)
})

const urlInput = () =>
  Array.from(document.querySelectorAll<HTMLInputElement>('input')).find(
    (i) => i.type !== 'checkbox',
  )

describe('LinkPopover', () => {
  it('shows the address of the element that is selected now', async () => {
    const { rerender } = render(LinkPopover, { els: [a], ids: ['a'] })
    await fireEvent.click(
      document.querySelector(
        'button[aria-label="Link"], button[title="Link"]',
      ) as HTMLButtonElement,
    )
    expect(urlInput()?.value).toBe('https://a.example')
    await rerender({ els: [b], ids: ['b'] })
    expect(urlInput()?.value).toBe('https://b.example')
  })

  it('the Link popover offers the first, last, next and previous slide in a deck', async () => {
    const doc = { ...createDocument({ width: 400, height: 300 }), kind: 'deck' as const }
    const c = createText({ id: 'c' })
    doc.pages[0].elements = [c]
    editor.loadDoc(doc)
    render(LinkPopover, { els: [c], ids: ['c'] })
    await fireEvent.click(document.querySelector('button[aria-label="Link"]') as HTMLButtonElement)
    const select = document.querySelector('[role="combobox"]')!
    const steps = rows(select)
      .map((o) => o.value)
      .filter((v) => v.startsWith('show:'))
    expect(steps).toEqual(['show:first', 'show:last', 'show:next', 'show:previous'])
    pick(select, 'show:next')
    expect(editor.doc.pages[0].elements[0]!.link).toEqual({ show: 'next' })
  })

  it('the Link popover names an End Show link a PowerPoint file brought', async () => {
    const doc = { ...createDocument({ width: 400, height: 300 }), kind: 'deck' as const }
    const c = createText({ id: 'c', link: { show: 'end' } })
    doc.pages[0].elements = [c]
    editor.loadDoc(doc)
    render(LinkPopover, { els: [c], ids: ['c'] })
    await fireEvent.click(document.querySelector('button[aria-label="Link"]') as HTMLButtonElement)
    expect(document.querySelector('[role="combobox"]')!.textContent).toContain('End Show')
  })

  it('keys of an input method neither apply the address nor close the popover', async () => {
    render(LinkPopover, { els: [a], ids: ['a'] })
    await fireEvent.click(document.querySelector('button[aria-label="Link"]') as HTMLButtonElement)
    const address = urlInput()!
    await fireEvent.input(address, { target: { value: 'https://new.example' } })
    const url = () => (editor.doc.pages[0].elements[0]!.link as { url: string }).url
    await fireEvent.keyDown(address, { key: 'Enter', keyCode: 229 })
    await fireEvent.keyDown(address, { key: 'Escape', keyCode: 229 })
    expect(url()).toBe('https://a.example')
    expect(document.querySelector('.artboard-pop')).not.toBeNull()
    await fireEvent.keyDown(address, { key: 'Enter' })
    expect(url()).toBe('https://new.example')
  })

  it('a design offers no slide steps', async () => {
    render(LinkPopover, { els: [a], ids: ['a'] })
    await fireEvent.click(document.querySelector('button[aria-label="Link"]') as HTMLButtonElement)
    const offered = rows(document.querySelector('[role="combobox"]')!).map((o) => o.value)
    expect(offered.filter((v) => v.startsWith('show:'))).toEqual([])
  })

  it('Escape in the open Go to page list closes the list, the next one the popover', async () => {
    render(LinkPopover, { els: [a], ids: ['a'] })
    await fireEvent.click(document.querySelector('button[aria-label="Link"]') as HTMLButtonElement)
    const select = document.querySelector<HTMLElement>('[role="combobox"]')!
    await fireEvent.click(select)
    const row = document.querySelector<HTMLElement>('[role="option"]')!
    await fireEvent.keyDown(row, { key: 'Escape' })
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(document.querySelector('.artboard-pop')).not.toBeNull()
    await fireEvent.keyDown(select, { key: 'Escape' })
    expect(document.querySelector('.artboard-pop')).toBeNull()
  })

  it('Escape after a click from the address field (WebKit leaves the focus there) closes the open list first', async () => {
    render(LinkPopover, { els: [a], ids: ['a'] })
    await fireEvent.click(document.querySelector('button[aria-label="Link"]') as HTMLButtonElement)
    const address = urlInput()!
    address.focus()
    // WebKit does not focus a clicked button: the Select takes the focus as its list opens
    const trigger = document.querySelector<HTMLElement>('[role="combobox"]')!
    await fireEvent.click(trigger)
    expect(document.activeElement).toBe(trigger)
    expect(document.querySelector('[role="listbox"]')).not.toBeNull()
    await fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    expect(document.querySelector('.artboard-pop')).not.toBeNull()
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.querySelector('.artboard-pop')).toBeNull()
  })
})
