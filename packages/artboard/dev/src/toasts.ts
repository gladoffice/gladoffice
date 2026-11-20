// SPDX-License-Identifier: Apache-2.0
// The toast the artboard last sent to the editors' shared toast (docs/spec/shell.md, One
// editor toast), for the tests (a setup file, vitest.config.ts); a mounted ToastHost still
// shows it.
import { vi } from 'vitest'
import type { ToastData } from '@gladoffice/ui/toast-bus'

const sent = vi.hoisted(() => ({ last: null as ToastData | null }))

vi.mock('@gladoffice/ui/toast-bus', async (importOriginal) => {
  const bus = await importOriginal<typeof import('@gladoffice/ui/toast-bus')>()
  return {
    ...bus,
    showToast(...args: Parameters<typeof bus.showToast>) {
      const [text, kind = 'success', error, more] = args
      sent.last = { text, kind, ...(error === undefined ? {} : { error }), ...more }
      bus.showToast(...args)
    },
  }
})

/** The last toast sent since `clearToast`, or null. */
export const lastToast = (): ToastData | null => sent.last

export function clearToast(): void {
  sent.last = null
}
