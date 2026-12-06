// SPDX-License-Identifier: Apache-2.0
// Home's footer links to the style site (docs/spec/shell.md, Home › Footer), the language first
// (docs/spec/styles-site.md, URLs; owner, 2026-12-01).
import { expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { STYLE_SITE_LANGS, styleSitePagePath, stylesSitePath } from '@gladoffice/web/src/site-links'
import { SITE_LANGS } from '../src/lib/types'

it('the app links the style site in the interface language or else in English', () => {
  expect(STYLE_SITE_LANGS).toEqual(SITE_LANGS)
  expect(stylesSitePath('en')).toBe('styles/')
  expect(stylesSitePath('zh-TW')).toBe('zh-TW/styles/')
  expect(stylesSitePath('pt')).toBe('pt/styles/')
  for (const lang of LANGS)
    expect(stylesSitePath(lang)).toBe(
      lang !== 'en' && (SITE_LANGS as readonly string[]).includes(lang)
        ? `${lang}/styles/`
        : 'styles/',
    )
})

it('Details opens the style page in the interface language or English in a new tab', () => {
  // the path the gallery's Details link opens (docs/spec/editors/design-styles.md, Style card)
  expect(styleSitePagePath('woodcut', 'en')).toBe('styles/woodcut')
  expect(styleSitePagePath('woodcut', 'fr')).toBe('fr/styles/woodcut')
  expect(styleSitePagePath('woodcut', 'zh-TW')).toBe('zh-TW/styles/woodcut')
  expect(styleSitePagePath('woodcut', 'ru')).toBe('ru/styles/woodcut')
})
