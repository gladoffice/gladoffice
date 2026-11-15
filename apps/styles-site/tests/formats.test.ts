// SPDX-License-Identifier: Apache-2.0
// Start blank in this style (docs/spec/styles-site.md, Style page): the formats and their order.
import { expect, it } from 'vitest'
import { FORMATS, startBlankLink } from '../src/lib/formats'
import { isBlankFormat } from '@gladoffice/web/src/blank-formats'
import { formatStrings } from '../src/lib/strings'
import en from '../src/i18n/en'

it('a style page offers the same twelve formats in a fixed order, each one the app starts blank', () => {
  expect(FORMATS).toEqual([
    'presentation',
    'website',
    'mobile-app',
    'flyer',
    'resume',
    'invitation',
    'infographic',
    'poster',
    'business-card',
    'certificate',
    'social-post',
    'social-story',
  ])
  for (const id of FORMATS) expect(isBlankFormat(id), id).toBe(true)
})

it('a format links the app with the format, the style and the page language', () => {
  expect(startBlankLink('poster', 'art-deco', 'fr')).toBe(
    '/new?format=poster&style=art-deco&lang=fr',
  )
  for (const id of FORMATS) {
    const { label, named } = formatStrings(en, id)
    expect(label, id).toBeTruthy()
    expect(named, id).toMatch(/^Start a new .+ in \{style\} in GladOffice$/)
  }
})
