// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Dispatch, SetStateAction } from 'react'
import { t } from '../i18n/locale'

export interface SaveCompleteDeps {
  readonly setNeedsSave: Dispatch<SetStateAction<boolean>>
  readonly setMessage: Dispatch<SetStateAction<string>>
}

/// A clean save clears the Save offer and says Saved.
export function listenSaveComplete(deps: SaveCompleteDeps): () => void {
  const { setNeedsSave, setMessage } = deps
  const saved = (event: Event): void => {
    if ((event as CustomEvent<{ clean?: boolean }>).detail?.clean) {
      setNeedsSave(false)
      setMessage(t('appSaved'))
    }
  }
  window.addEventListener('gladoffice-save-complete', saved)
  return () => window.removeEventListener('gladoffice-save-complete', saved)
}

export interface SavingDeps {
  readonly setMessage: Dispatch<SetStateAction<string>>
}

/// a save past 1 s: "Saving…" as the status message until it ends (docs/spec/shell.md,
/// Saving shows on the tab); "Saved" or a message set meanwhile stays
export function listenSaving(deps: SavingDeps): () => void {
  const { setMessage } = deps
  let shown = ''
  const saving = (event: Event): void => {
    const status = (event as CustomEvent<{ status?: string }>).detail?.status ?? ''
    const previous = shown
    shown = status
    setMessage(status || ((current) => (current === previous ? '' : current)))
  }
  window.addEventListener('gladoffice-saving', saving)
  return () => window.removeEventListener('gladoffice-saving', saving)
}
