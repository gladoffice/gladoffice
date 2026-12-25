// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localPrefs, writeLocalPref } from '@gladoffice/platform/local-pref'

import { chooseDelimitedSave, DELIMITED_SAVE_NO_WARNING } from '../src/chrome/delimited-save'
import type { SheetsChrome } from '../src/chrome/store.svelte'
import { FIND_HISTORY_KEY, loadHistory, pushHistory } from '../src/renderer/find-replace-session'
import {
  DEFAULT_STATUS_BAR_FUNCS,
  readStatusBarFuncs,
  writeStatusBarFuncs,
} from '../src/renderer/status-bar-stats'

// the question's code is loaded before it is asked
vi.mock('../src/chrome/dialogs/DelimitedSaveDialog.svelte', () => ({ default: {} }))

// localStorage blocked by the browser while IndexedDB still works: the property itself throws
const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    },
  })
})
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original)
  else delete (globalThis as { localStorage?: Storage }).localStorage
})

describe('Sheets with localStorage blocked', () => {
  it('the status bar shows the default statistics and a change is kept for the visit', () => {
    expect(readStatusBarFuncs(localPrefs)).toEqual([...DEFAULT_STATUS_BAR_FUNCS])
    writeStatusBarFuncs(localPrefs, ['SUM'])
    expect(readStatusBarFuncs(localPrefs)).toEqual(['SUM'])
  })

  it('saving as CSV asks about the text format instead of failing, and Don’t ask again holds', async () => {
    const openDialog = vi.fn()
    void chooseDelimitedSave({ openDialog } as unknown as SheetsChrome, 'csv')
    await vi.waitFor(() =>
      expect(openDialog).toHaveBeenCalledWith(expect.objectContaining({ kind: 'delimited-save' })),
    )
    // what DelimitedSaveDialog stores when Keep is chosen with Don't ask again ticked
    writeLocalPref(DELIMITED_SAVE_NO_WARNING, '1')
    await expect(
      chooseDelimitedSave({ openDialog } as unknown as SheetsChrome, 'csv'),
    ).resolves.toBe('keep')
    expect(openDialog).toHaveBeenCalledTimes(1)
  })

  it('find history starts empty and every query is kept for the visit', () => {
    expect(loadHistory(localPrefs, FIND_HISTORY_KEY)).toEqual([])
    pushHistory(localPrefs, FIND_HISTORY_KEY, 'total')
    expect(pushHistory(localPrefs, FIND_HISTORY_KEY, 'sum')).toEqual(['sum', 'total'])
  })
})
