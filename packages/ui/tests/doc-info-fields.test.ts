// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// Document properties › Info's rows (docs/spec/document-info.md, Editors).
import { afterEach, describe, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { readMetadata } from '@gladoffice/gladformat/metadata'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import DocInfoFields from '../src/svelte/DocInfoFields.svelte'

const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

const LABELS = {
  title: 'Title',
  keywords: 'Keywords',
  subject: 'Subject',
  category: 'Category',
  company: 'Company',
}

function render(values: DocInfo, office = false) {
  const target = document.body.appendChild(document.createElement('div'))
  let last: DocInfo | undefined
  const component = mount(DocInfoFields, {
    target,
    props: {
      lang: 'en',
      labels: LABELS,
      office,
      values,
      onChange: (info: DocInfo) => (last = info),
    },
  })
  dispose.push(() => void unmount(component))
  flushSync()
  const field = (id: string) =>
    target.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${id}"]`)
  const fields = () =>
    [...target.querySelectorAll('[data-field]')].map((f) => f.getAttribute('data-field'))
  return { target, field, fields, last: () => last }
}

function type(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
const change = (field: Element) => {
  field.dispatchEvent(new Event('change', { bubbles: true }))
  flushSync()
}
const click = (el: Element) => {
  ;(el as HTMLElement).click()
  flushSync()
}

describe('DocInfoFields', () => {
  it('a license of spaces is none, and no field takes more than its limit', () => {
    const view = render({ license: 'MIT' })
    type(view.field('license')!, '   ')
    expect(view.last()!.license).toBe('')
    expect(view.field('source')!.maxLength).toBe(4096)
    expect(view.field('licenseText')!.maxLength).toBe(65536)
  })

  it('a title or author name of spaces only is none', () => {
    const view = render({ title: 'T', authors: [{ name: 'Ann' }] })
    type(view.field('title')!, '   ')
    type(view.target.querySelector<HTMLInputElement>('[data-author-name]')!, '  ')
    expect(view.last()!.title).toBe('')
    expect(view.last()!.authors).toEqual([])
    type(view.field('title')!, ' A ')
    expect(view.last()!.title).toBe(' A ')
  })

  it('shows the common fields, and Office’s three only for Office kinds', () => {
    const common = [
      'title',
      'authors',
      'description',
      'keywords',
      'language',
      'license',
      'licenseText',
      'source',
    ]
    expect(render({}).fields()).toEqual(common)
    const office = render({ title: 'T', company: 'Acme' }, true)
    expect(office.fields()).toEqual([...common, 'subject', 'category', 'company'])
    expect(office.field('company')!.value).toBe('Acme')
    expect(office.target.textContent).toContain('Description')
  })

  it('authors are added, given a role and removed', () => {
    const view = render({ authors: [{ name: 'Ann' }, { name: 'Kim', role: 'voice' }] })
    const rows = () => [...view.target.querySelectorAll('[data-author-name]')] as HTMLInputElement[]
    expect(rows().map((r) => r.value)).toEqual(['Ann', 'Kim'])
    // a role this version does not name is listed and kept
    // (each role is the shared Select: its trigger's value is the role)
    const roles = () =>
      [...view.target.querySelectorAll('[data-author-role]')] as HTMLButtonElement[]
    expect(roles()[1]!.value).toBe('voice')
    click(roles()[1]!)
    const listed = [...view.target.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(listed.map((row) => row.dataset.value)).toContain('voice')
    click(roles()[1]!)
    click(view.target.querySelector('[data-author-add]')!)
    type(rows()[2]!, 'Bo')
    click(roles()[2]!)
    click(view.target.querySelector('[role="option"][data-value="illustrator"]')!)
    expect(view.last()!.authors).toEqual([
      { name: 'Ann' },
      { name: 'Kim', role: 'voice' },
      { name: 'Bo', role: 'illustrator' },
    ])
    click(view.target.querySelectorAll('[data-author-remove]')[0]!)
    expect(view.last()!.authors).toEqual([
      { name: 'Kim', role: 'voice' },
      { name: 'Bo', role: 'illustrator' },
    ])
    // an empty row is not stored
    click(view.target.querySelector('[data-author-add]')!)
    expect(view.last()!.authors).toHaveLength(2)
  })

  it('keywords split at ; or , and language at commas or spaces', () => {
    const view = render({ keywords: ['menu', 'spring, summer'], language: ['en', 'fr'] })
    const keywords = view.field('keywords')!
    expect(keywords.value).toBe('menu; spring, summer')
    // an untouched field keeps a keyword with a comma
    type(view.field('title')!, 'T')
    expect(view.last()!.keywords).toEqual(['menu', 'spring, summer'])
    type(keywords, 'a, b;c ;')
    expect(view.last()!.keywords).toEqual(['a', 'b', 'c'])
    change(keywords)
    expect(keywords.value).toBe('a; b; c')
    type(keywords, '报告，预算；計画、予算')
    expect(view.last()!.keywords).toEqual(['报告', '预算', '計画', '予算'])
    const language = view.field('language')!
    expect(language.value).toBe('en, fr')
    type(language, 'zh-Hans en,de')
    expect(view.last()!.language).toEqual(['zh-Hans', 'en', 'de'])
    change(language)
    expect(language.value).toBe('zh-Hans, en, de')
  })

  it('characters XML cannot hold are dropped from every text it gives back', () => {
    const view = render({}, true)
    const bad = 'a\u0002b\u000bc\ud800'
    for (const id of ['title', 'description', 'keywords', 'licenseText', 'source'])
      type(view.field(id)!, bad)
    for (const id of ['subject', 'category', 'company']) type(view.field(id)!, bad)
    click(view.target.querySelector('[data-author-add]')!)
    type(view.target.querySelector<HTMLInputElement>('[data-author-name]')!, bad)
    const info = view.last()!
    for (const id of ['title', 'description', 'licenseText', 'source'] as const)
      expect(info[id]).toBe('abc')
    for (const id of ['subject', 'category', 'company'] as const) expect(info[id]).toBe('abc')
    expect(info.keywords).toEqual(['abc'])
    expect(info.authors).toEqual([{ name: 'abc' }])
    // a name of nothing but such characters is no author
    type(view.target.querySelector<HTMLInputElement>('[data-author-name]')!, '\u0003')
    expect(view.last()!.authors).toEqual([])
  })

  it('a malformed language or license shows an error and keeps the value it opened with', () => {
    const view = render({ language: ['en'], license: 'MIT' })
    expect(view.target.querySelector('[role="alert"]')).toBeNull()
    type(view.field('language')!, 'en, not_a tag!')
    type(view.field('license')!, 'MIT OR')
    const alerts = [...view.target.querySelectorAll('[role="alert"]')].map((a) => a.textContent)
    expect(alerts).toHaveLength(2)
    expect(view.field('license')!.getAttribute('aria-invalid')).toBe('true')
    expect(view.last()).toMatchObject({ language: ['en'], license: 'MIT' })
    type(view.field('license')!, 'MIT OR Apache-2.0')
    expect(view.last()!.license).toBe('MIT OR Apache-2.0')
    expect(view.target.querySelectorAll('[role="alert"]')).toHaveLength(1)
  })

  it('values over the metadata limits show an error and keep the value they opened with', () => {
    const view = render({ keywords: ['menu'], language: ['en'], license: 'MIT' })
    const long = 'x'.repeat(4097)
    const many = (s: string) => Array.from({ length: 101 }, (_, i) => `${s}${i}`)
    type(view.field('keywords')!, `${long}; b`)
    type(view.field('language')!, many('x-a').join(', '))
    type(view.field('license')!, `MIT OR LicenseRef-${long}`)
    expect(view.target.querySelectorAll('[role="alert"]')).toHaveLength(3)
    expect(view.field('license')!.maxLength).toBe(4096)
    expect(view.last()).toMatchObject({ keywords: ['menu'], language: ['en'], license: 'MIT' })
    type(view.field('keywords')!, many('k').join('; '))
    expect(view.last()!.keywords).toEqual(['menu'])
    // Add author stops at the limit
    const add = view.target.querySelector<HTMLButtonElement>('[data-author-add]')!
    for (let i = 0; i < 101; i++) {
      click(add)
      const rows = view.target.querySelectorAll<HTMLInputElement>('[data-author-name]')
      if (rows.length > i) type(rows[i]!, `A${i}`)
    }
    expect(view.last()!.authors).toHaveLength(100)
    expect(add.disabled).toBe(true)
    const reports: string[] = []
    readMetadata(view.last(), (path) => reports.push(path))
    expect(reports).toEqual([])
    // within the limits, the values are taken
    type(view.field('keywords')!, many('k').slice(0, 100).join('; '))
    expect(view.last()!.keywords).toHaveLength(100)
    expect(view.target.querySelectorAll('[role="alert"]')).toHaveLength(2)
  })
})
