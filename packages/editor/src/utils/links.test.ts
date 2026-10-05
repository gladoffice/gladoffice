import { describe, expect, it } from 'vitest'
import { linkTarget, normalizeLinkUrl } from './links'

describe('normalizeLinkUrl', () => {
  it('adds https:// to bare domains and keeps safe schemes', () => {
    expect(normalizeLinkUrl('example.com')).toBe('https://example.com')
    expect(normalizeLinkUrl(' https://a.b/c ')).toBe('https://a.b/c')
    expect(normalizeLinkUrl('http://a.b')).toBe('http://a.b')
    expect(normalizeLinkUrl('mailto:hi@a.b')).toBe('mailto:hi@a.b')
    expect(normalizeLinkUrl('hi@a.b')).toBe('mailto:hi@a.b')
    expect(normalizeLinkUrl('tel:+33123')).toBe('tel:+33123')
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
})
