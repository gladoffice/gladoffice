// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'
import { setLanguage, t } from '../i18n/runtime.svelte'
import { storeLanguage } from '../language'
import { notify } from './notices.svelte'

let chosen: Lang | undefined

/** Switch live (no reload) and remember the choice; the shell broadcasts it to editors. */
export async function changeLanguage(lang: Lang): Promise<void> {
  chosen = lang
  const shown = await setLanguage(lang, () => chosen === lang)
  if (chosen !== lang) return
  if (shown !== lang) notify(() => t('languageLoadFailed'), true)
  else if (!storeLanguage(lang)) notify(() => t('languageSaveFailed'), true)
}
