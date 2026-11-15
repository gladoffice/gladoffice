// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Brand wordmark: the Knowledge intro line's string (moved from
// apps/web/tests/wordmark.test.ts, so the app's tests need no style-site package).
import { expect, it } from 'vitest'
import { BRAND_TOKEN } from '@gladoffice/web/src/wordmark'
import { knowledgeStrings } from '../src/knowledge/i18n/strings'
import { LANGS } from '../src/knowledge/lib/content'

it('the Knowledge intro keeps the {brand} placeholder in every language', () => {
  for (const lang of LANGS) {
    const text = knowledgeStrings(lang).introLead
    expect(text.split(BRAND_TOKEN).length - 1, lang).toBe(1)
    expect(text, lang).not.toContain('GladOffice')
  }
})
