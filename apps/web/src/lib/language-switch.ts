// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'
import { setLanguage, t } from '../i18n/runtime.svelte'
import { storeLanguage } from '../language'
import { notify } from './notices.svelte'

/** Switch live (no reload) and remember the choice; the shell broadcasts it to editors. */
export async function changeLanguage(lang: Lang): Promise<void> {
  const shown = await setLanguage(lang)
  if (shown !== lang) notify(() => t('languageLoadFailed'), true)
  else if (!storeLanguage(lang)) notify(() => t('languageSaveFailed'), true)
}
