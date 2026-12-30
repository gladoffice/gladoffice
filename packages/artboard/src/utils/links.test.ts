// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import {
  hrefLink,
  linkHref,
  linkTarget,
  normalizeLinkUrl,
  readableLink,
  safeLinkUrl,
} from './links'

describe('normalizeLinkUrl', () => {
  it('adds https:// to bare domains and keeps safe schemes', () => {
    expect(normalizeLinkUrl('example.com')).toBe('https://example.com')
    expect(normalizeLinkUrl(' https://a.b/c ')).toBe('https://a.b/c')
    expect(normalizeLinkUrl('http://a.b')).toBe('http://a.b')
    expect(normalizeLinkUrl('mailto:hi@a.b')).toBe('mailto:hi@a.b')
    expect(normalizeLinkUrl('hi@a.b')).toBe('mailto:hi@a.b')
    expect(normalizeLinkUrl('tel:+33123')).toBe('tel:+33123')
  })
  it('refuses two addresses in one', () => {
    expect(normalizeLinkUrl('https://a.b/c https://d.e/f')).toBeNull()
    expect(normalizeLinkUrl('https://a.b https://d.e')).toBeNull()
    expect(normalizeLinkUrl('https://a.b and more')).toBeNull()
  })
  it('writes a space after the host as a browser does', () => {
    expect(normalizeLinkUrl('https://a.com/my file.pdf')).toBe('https://a.com/my%20file.pdf')
    expect(normalizeLinkUrl('a.com/my file.pdf')).toBe('https://a.com/my%20file.pdf')
    expect(normalizeLinkUrl('http://a.com:80?q=a b c')).toBe('http://a.com:80?q=a%20b%20c')
    expect(normalizeLinkUrl('see a/b x.com')).toBeNull()
    expect(normalizeLinkUrl('https://exa mple.com/x')).toBeNull()
  })
  it('rejects scripts, data and junk', () => {
    expect(normalizeLinkUrl('javascript:alert(1)')).toBeNull()
    expect(normalizeLinkUrl('data:text/html,x')).toBeNull()
    expect(normalizeLinkUrl('')).toBeNull()
    expect(normalizeLinkUrl('not a url')).toBeNull()
  })
})

describe('linkTarget', () => {
  const doc = { pages: [{ id: 'a' }, { id: 'b' }] } as never
  it('resolves pages by id and reports missing ones', () => {
    expect(linkTarget(doc, { page: 'b' })).toEqual({ kind: 'page', index: 1 })
    expect(linkTarget(doc, { page: 'zz' })).toEqual({ kind: 'missing' })
    expect(linkTarget(doc, { url: 'https://x.y' })).toEqual({ kind: 'url', url: 'https://x.y' })
    expect(linkTarget(doc, undefined)).toBeNull()
  })

  it('a link can go to the first, last, next or previous slide', () => {
    for (const step of ['first', 'last', 'next', 'previous', 'last-viewed', 'end'] as const) {
      expect(linkTarget(doc, { show: step })).toEqual({ kind: 'show', step })
      // a run keeps it as show:<step>
      expect(hrefLink(linkHref({ show: step }))).toEqual({ show: step })
    }
    expect(hrefLink('show:sideways')).toBeUndefined()
    expect(hrefLink('page:b')).toEqual({ page: 'b' })
    expect(hrefLink('https://x.y')).toEqual({ url: 'https://x.y' })
    expect(hrefLink('')).toBeUndefined()
    // read from a file: a slide step keeps its step alone; an unknown step is no link
    const read = { show: 'next', page: 'x' } as Record<string, unknown>
    expect(readableLink(read)).toBe(true)
    expect(read).toEqual({ show: 'next' })
    expect(readableLink({ show: 'up' })).toBe(false)
    expect(readableLink({ page: 'a' })).toBe(true)
    expect(readableLink({ url: 'javascript:x' })).toBe(false)
  })
})

describe('safeLinkUrl (links read from files)', () => {
  it('passes web, mail and phone links', () => {
    for (const u of [
      'https://example.com/a?b=1',
      'http://example.com',
      'mailto:a@b.co',
      'tel:+33123',
    ])
      expect(safeLinkUrl(u)).toBe(u)
  })
  it('refuses scripts, data and anything odd', () => {
    for (const u of [
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'data:text/html,x',
      'vbscript:x',
      'https://a b',
      '//evil.com',
      'about:blank',
      42,
    ])
      expect(safeLinkUrl(u as string)).toBeNull()
  })
})
