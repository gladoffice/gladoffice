// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The toolbar's Link popover (docs/spec/editors.md, Links): an element's link, a selected
// text's link (blue and underlined, as Office's), a typed address made safe, and removal.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { rangeStyle } from '../../text/runs'
import type { TextElement } from '../../types'
import { createDocument, createShape, createText } from '../../utils/factory'
import ContextToolbar from './ContextToolbar.svelte'
import { loadSelect } from '@gladoffice/ui/svelte/LazySelect.svelte'
import { pick } from '../../../tests/select'

// the Link popover's LazySelect fields, as after the idle load
beforeAll(async () => void (await loadSelect()))

let bar: ReturnType<typeof render> | undefined

beforeEach(() => {
  const doc = createDocument({ width: 800, height: 600 })
  editor.loadDoc(doc)
  editor.addPage()
  editor.setPageIndex(0)
})
afterEach(() => {
  bar?.unmount()
  bar = undefined
  document.body.replaceChildren()
})

const el = (id: string) => editor.page.elements.find((e) => e.id === id)!
/** the controls with this coverage id (docs/testing/coverage.md), of one element type */
const commands = <T extends HTMLElement>(id: string, tag: string) =>
  [...document.querySelectorAll<T>(`${tag}[data-command]`)].filter(
    (e) => e.getAttribute('data-command') === `toolbar.link.${id}`,
  )
const command = <T extends HTMLElement>(id: string, tag: string) => {
  const found = commands<T>(id, tag)
  if (found.length !== 1) throw new Error(`${found.length} ${tag} toolbar.link.${id}`)
  return found[0]!
}
const urlInput = () => command<HTMLInputElement>('Apply', 'input')
const press = async (id: string) => {
  await fireEvent.click(command<HTMLButtonElement>(id, 'button'))
  flushSync()
}
/** the message under the address, when it is not a link */
const refused = () => document.body.textContent?.includes('Not a valid link')

function select(element: ReturnType<typeof createShape> | TextElement) {
  editor.addElements([element])
  editor.select([element.id])
  bar = render(ContextToolbar)
  flushSync()
  return element.id
}

async function openLink() {
  await press('Link')
}

async function typeAndApply(value: string, via: 'button' | 'enter' = 'button') {
  const input = urlInput()
  input.value = value
  await fireEvent.input(input)
  if (via === 'enter') await fireEvent.keyDown(input, { key: 'Enter' })
  else await press('Apply')
  flushSync()
}

describe('an element’s link', () => {
  it('Apply links the element to the typed address, made a full https address', async () => {
    const id = select(createShape())
    await openLink()
    await typeAndApply('example.com/page')
    expect(el(id).link).toEqual({ url: 'https://example.com/page' })
    expect(urlInput().value).toBe('https://example.com/page')
    editor.undo()
    expect(el(id).link).toBeUndefined()
  })

  it('Enter applies too, and an e-mail address becomes a mailto link', async () => {
    const id = select(createShape())
    await openLink()
    await typeAndApply('someone@example.com', 'enter')
    expect(el(id).link).toEqual({ url: 'mailto:someone@example.com' })
  })

  it('an unsafe address is refused with a message and sets no link', async () => {
    const id = select(createShape())
    await openLink()
    await typeAndApply('javascript:alert(1)')
    expect(el(id).link).toBeUndefined()
    expect(refused()).toBe(true)
    // typing again clears the message
    await fireEvent.input(urlInput())
    flushSync()
    expect(refused()).toBe(false)
  })

  it('Go to page links the element to another page', async () => {
    const id = select(createShape())
    await openLink()
    pick(command('Link', '[role="combobox"]'), editor.doc.pages[1]!.id)
    expect(el(id).link).toEqual({ page: editor.doc.pages[1]!.id })
  })

  it('Remove link deletes the link and empties the address', async () => {
    const id = select(createShape({ link: { url: 'https://example.com' } }))
    await openLink()
    expect(urlInput().value).toBe('https://example.com')
    await press('Remove link')
    expect(el(id).link).toBeUndefined()
    expect('link' in el(id)).toBe(false)
    expect(urlInput().value).toBe('')
    expect(commands('Remove link', 'button')).toHaveLength(0)
  })
})

describe('a selected text’s link', () => {
  it('Apply links only the selected characters, blue and underlined; Remove link unlinks them', async () => {
    const id = select(createText({ text: 'Visit our site' }))
    editor.startTextEdit(id)
    editor.textSelection = { id, start: 10, end: 14 }
    flushSync()
    await openLink()
    await typeAndApply('example.org')
    const text = el(id) as TextElement
    expect(rangeStyle(text, 10, 14)).toMatchObject({
      href: 'https://example.org',
      underline: true,
      color: '#0563c1',
    })
    // the rest of the text and the box itself are not linked
    expect(rangeStyle(text, 0, 9).href ?? '').toBe('')
    expect(text.link).toBeUndefined()
    await press('Remove link')
    expect(rangeStyle(el(id) as TextElement, 10, 14).href ?? '').toBe('')
  })
})
