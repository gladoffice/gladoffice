// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localStore } from '@gladoffice/platform/local-pref'

import { chooseDelimitedSave } from '../src/chrome/delimited-save'
import type { SheetsChrome } from '../src/chrome/store.svelte'
import { FIND_HISTORY_KEY, loadHistory, pushHistory } from '../src/renderer/find-replace-session'
import {
  DEFAULT_STATUS_BAR_FUNCS,
  readStatusBarFuncs,
  writeStatusBarFuncs,
} from '../src/renderer/status-bar-stats'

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
    expect(readStatusBarFuncs(localStore())).toEqual([...DEFAULT_STATUS_BAR_FUNCS])
    expect(() => writeStatusBarFuncs(localStore(), ['SUM'])).not.toThrow()
  })

  it('saving as CSV asks about the text format instead of failing', () => {
    const openDialog = vi.fn()
    void chooseDelimitedSave({ openDialog } as unknown as SheetsChrome, 'csv')
    expect(openDialog).toHaveBeenCalledWith(expect.objectContaining({ kind: 'delimited-save' }))
  })

  it('find history starts empty and a query is kept for the visit', () => {
    expect(loadHistory(localStore(), FIND_HISTORY_KEY)).toEqual([])
    expect(pushHistory(localStore(), FIND_HISTORY_KEY, 'total')).toEqual(['total'])
  })
})
