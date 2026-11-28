// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Persisted "check spelling as you type" toggle (Review → Spelling).
 * Drives the native Chromium checker's red squiggle on the document body and
 * the header/footer edit surfaces; on by default, matching Word. */
import { readLocalPref } from '@gladoffice/platform/local-pref'

export const SPELLCHECK_KEY = 'gladoffice.docs.spellcheck'

export function spellcheckEnabled(): boolean {
  return readLocalPref(SPELLCHECK_KEY) !== '0'
}
