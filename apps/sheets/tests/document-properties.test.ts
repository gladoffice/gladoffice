// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// File › Document properties… in Sheets (docs/spec/document-info.md, Editors): the Info
// section only; OK stores a change through the bridge, Cancel stores nothing.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import Chrome from '../src/chrome/Chrome.svelte'
import { click, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | null = null
afterEach(() => {
  mounted?.destroy()
  mounted = null
  document.body.innerHTML = ''
})

const field = (id: string) =>
  document.querySelector<HTMLInputElement>(`[data-section="info"] [data-field="${id}"]`)
const type = (id: string, value: string) => {
  const input = field(id)!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}

async function open(info: DocInfo) {
  mounted = mountChromePart(Chrome, {})
  const choose = vi.fn()
  mounted.chrome.docInfo = { read: async () => info, choose }
  click(document.querySelector('.gladoffice-file-menu-trigger')!)
  const item = document.querySelector<HTMLElement>('[data-command="file.document-properties"]')!
  expect(item.textContent).toContain('Document properties…')
  click(item)
  await vi.waitFor(
    () => expect(document.querySelector('[data-document-properties]')).not.toBeNull(),
    15_000,
  )
  await vi.waitFor(() => expect(field('title')).not.toBeNull())
  return { choose }
}

describe('Document properties', () => {
  it('File lists Document properties and opens the Info dialog', async () => {
    await open({ title: 'Budget', company: 'Acme' })
    expect(document.querySelector('.gladoffice-dialog-title')!.textContent).toBe(
      'Document properties',
    )
    const sections = [...document.querySelectorAll('[data-section]')].map((s) =>
      s.getAttribute('data-section'),
    )
    expect(sections).toEqual(['info'])
    expect(document.querySelector('[data-section="info"] h3')!.textContent).toBe('Info')
    expect(
      [...document.querySelectorAll('[data-section="info"] [data-field]')].map((el) =>
        el.getAttribute('data-field'),
      ),
    ).toEqual([
      'title',
      'authors',
      'description',
      'keywords',
      'language',
      'license',
      'licenseText',
      'source',
      'subject',
      'category',
      'company',
    ])
    expect(field('title')!.value).toBe('Budget')
    expect(field('company')!.value).toBe('Acme')
  })

  it('OK stores a changed Info and marks the document unsaved; Cancel stores nothing', async () => {
    let { choose } = await open({ title: 'Budget' })
    type('title', 'Other')
    click(document.querySelector('[data-document-properties-cancel]')!)
    expect(mounted!.chrome.dialog).toBeNull()
    expect(choose).not.toHaveBeenCalled()
    mounted!.destroy()
    mounted = null

    ;({ choose } = await open({ title: 'Budget' }))
    click(document.querySelector('[data-document-properties-ok]')!)
    expect(choose).not.toHaveBeenCalled()
    mounted!.destroy()
    mounted = null

    ;({ choose } = await open({ title: 'Budget' }))
    click(document.querySelector('[data-author-add]')!)
    const name = document.querySelector<HTMLInputElement>('[data-author-name]')!
    name.value = 'Ann'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    type('description', 'Q3')
    click(document.querySelector('[data-document-properties-ok]')!)
    expect(choose).toHaveBeenCalledExactlyOnceWith({
      title: 'Budget',
      description: 'Q3',
      authors: [{ name: 'Ann' }],
    })
    expect(mounted!.chrome.dialog).toBeNull()
  })
})
