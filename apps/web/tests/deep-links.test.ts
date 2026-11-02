// SPDX-License-Identifier: Apache-2.0
// Deep links (docs/spec/shell.md, Deep links): ?lang= and ?template= on any app address.
import { expect, it } from 'vitest'
import { addressWithoutDeepLink, readDeepLink } from '../src/deep-links'

it('a lang parameter names a supported interface language in any case', () => {
  expect(readDeepLink('?lang=fr')).toEqual({ lang: 'fr' })
  expect(readDeepLink('?lang=zh-tw')).toEqual({ lang: 'zh-TW' })
  expect(readDeepLink('?x=1&lang=JA')).toEqual({ lang: 'ja' })
})

it('an unsupported or malformed lang is ignored', () => {
  for (const search of ['?lang=xx', '?lang=', '?lang=fr-FR', '?lang=%E0%A4', '?lang=en%00', ''])
    expect(readDeepLink(search), search).toEqual({})
})

it('a template parameter names the template to create', () => {
  expect(readDeepLink('?template=poster-a-g1&lang=ko')).toEqual({
    template: 'poster-a-g1',
    lang: 'ko',
  })
  expect(readDeepLink('?template=')).toEqual({})
  expect(readDeepLink('?template=%20poster-a%20')).toEqual({ template: 'poster-a' })
})

it('the address loses lang and template and keeps its route and other parameters', () => {
  expect(addressWithoutDeepLink('https://gladoffice.com/?lang=fr#/templates/a')).toBe(
    '/#/templates/a',
  )
  expect(
    addressWithoutDeepLink('https://gladoffice.com/app/?a=1&template=t&lang=de&b=2#/home'),
  ).toBe('/app/?a=1&b=2#/home')
  expect(addressWithoutDeepLink('https://gladoffice.com/?lang=xx&a=1')).toBe('/?a=1')
  // nothing to remove: undefined, so the address is left as it is
  expect(addressWithoutDeepLink('https://gladoffice.com/?a=1')).toBeUndefined()
  expect(addressWithoutDeepLink('https://gladoffice.com/#/home')).toBeUndefined()
})

it('a format parameter names a blank format, and a style the style it starts in', () => {
  expect(readDeepLink('?format=poster&style=art-deco&lang=fr')).toEqual({
    format: 'poster',
    style: 'art-deco',
    lang: 'fr',
  })
  expect(readDeepLink('?format=Social-Post')).toEqual({ format: 'social-post' })
  for (const format of ['resume', 'infographic', 'business-card', 'certificate'])
    expect(readDeepLink(`?format=${format}&style=art-deco`), format).toEqual({
      format,
      style: 'art-deco',
    })
  // an unknown format is ignored, and so is a style without a format
  expect(readDeepLink('?format=sculpture&style=art-deco')).toEqual({})
  expect(readDeepLink('?style=art-deco')).toEqual({})
  // a style that is not a style id is left out; the blank stays
  for (const style of ['', 'Art Deco', '../x', 'a--b', '-a'])
    expect(readDeepLink(`?format=doc&style=${encodeURIComponent(style)}`), style).toEqual({
      format: 'doc',
    })
  expect(readDeepLink('?format=toString')).toEqual({})
})

it('the address loses format and style too', () => {
  expect(
    addressWithoutDeepLink('https://gladoffice.com/?format=poster&style=art-deco&a=1#/home'),
  ).toBe('/?a=1#/home')
})
