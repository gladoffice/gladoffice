// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved from popover-dismiss.ts, which stays React-free.
import { useEffect, useRef } from 'react'
import { installPopoverDismiss, type PopoverDismissOptions } from './popover-dismiss'

/** React binding: listeners live only while `open` is true. */
export function useDismissablePopover(
  open: boolean,
  close: () => void,
  options?: PopoverDismissOptions,
): void {
  const closeRef = useRef(close)
  closeRef.current = close
  const insideRef = useRef(options?.inside)
  insideRef.current = options?.inside
  const guarded = options?.inside != null
  useEffect(() => {
    if (!open) return
    return installPopoverDismiss(
      () => closeRef.current(),
      guarded ? { inside: () => insideRef.current?.() ?? [] } : undefined,
    )
  }, [open, guarded])
}
