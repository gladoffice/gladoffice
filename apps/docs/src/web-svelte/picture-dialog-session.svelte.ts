// SPDX-License-Identifier: Apache-2.0
import { onDestroy, untrack } from 'svelte'
import type { PictureDialogProps } from './picture-dialog-model'

/** Keep async canvas work bound to the picture that opened this modal. */
export function createPictureDialogSession(props: () => PictureDialogProps) {
  const original = untrack(props)
  const source = original.dataUrl
  const documentKey = original.documentKey
  let closed = $state(false)
  let submitted = $state(false)
  function valid() {
    const current = props()
    return (
      !closed &&
      current.canEdit !== false &&
      current.dataUrl === source &&
      current.documentKey === documentKey &&
      (current.canApply?.() ?? true)
    )
  }
  const writable = $derived(!submitted && valid())
  onDestroy(() => {
    closed = true
  })
  return {
    valid,
    cancel() {
      if (closed) return
      closed = true
      props().onCancel()
    },
    async apply(dataUrl: string) {
      if (submitted || !valid()) return
      submitted = true
      try {
        await props().onApply(dataUrl)
        closed = true
      } finally {
        submitted = false
      }
    },
    get writable() {
      return writable
    },
  }
}
