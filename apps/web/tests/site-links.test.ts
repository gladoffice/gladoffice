// SPDX-License-Identifier: Apache-2.0
// Home's footer links to the style site (docs/spec/shell.md, Home › Footer).
import { expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { SITE_LANGS } from '../../styles-site/src/lib/types'
import { STYLE_SITE_LANGS, stylesSitePath } from '../src/site-links'

it('the app links the style site in the interface language or else in English', () => {
  expect(STYLE_SITE_LANGS).toEqual(SITE_LANGS)
  expect(stylesSitePath('en')).toBe('styles/')
  expect(stylesSitePath('zh-TW')).toBe('styles/zh-TW/')
  expect(stylesSitePath('pt')).toBe('styles/pt/')
  for (const lang of LANGS)
    expect(stylesSitePath(lang)).toBe(
      lang !== 'en' && (SITE_LANGS as readonly string[]).includes(lang)
        ? `styles/${lang}/`
        : 'styles/',
    )
})
