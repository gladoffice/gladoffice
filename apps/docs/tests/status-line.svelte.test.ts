// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-cross-cutting-ui.md, Theme and language.
import { expect, it } from 'vitest'
import { flushSync } from 'svelte'
import type { Lang } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { createStatusLine } from '../src/renderer/status-line.svelte'

it('the status line set from a string key is translated again on a language change', () => {
  const live = $state({ lang: 'en' as Lang })
  const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) =>
    translate(live.lang, key, params)
  const line = createStatusLine(t)
  line.set(t('appNewDocCreated'))
  expect(line.text).toBe(translate('en', 'appNewDocCreated'))
  live.lang = 'ar'
  flushSync()
  expect(line.text).toBe(translate('ar', 'appNewDocCreated'))
  // with its values, through an update, and never for text that came from elsewhere
  line.set(() => t('appWatermarkSet', { text: 'DRAFT' }))
  live.lang = 'de'
  expect(line.text).toBe(translate('de', 'appWatermarkSet', { text: 'DRAFT' }))
  line.set('Saved to /tmp/a.docx')
  live.lang = 'fr'
  expect(line.text).toBe('Saved to /tmp/a.docx')
})
