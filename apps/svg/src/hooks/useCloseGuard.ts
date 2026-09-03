import { useCallback, useEffect, useRef, useState } from 'react'
import { platform } from '../platform'
import { useDocumentStore } from '../store/document'
import { saveProject } from '../utils/file-operations'

export interface CloseGuard {
  /** True while the desktop window is waiting for an answer. */
  prompting: boolean
  save(): void
  discard(): void
  cancel(): void
}

/**
 * Intercepts a close request while the document is dirty: the desktop shell
 * waits for the in-app dialog, the browser shows its own `beforeunload` prompt.
 */
export function useCloseGuard(): CloseGuard {
  const dirty = useDocumentStore((state) => state.isDirty())
  const resolver = useRef<((allow: boolean) => void) | null>(null)
  const [prompting, setPrompting] = useState(false)

  useEffect(() => {
    // The browser prompt is not answerable from JavaScript, so on the web the
    // listener only exists while there is unsaved work to warn about.
    if (!platform.isDesktop && !dirty) return
    return platform.onCloseRequested(async () => {
      if (!useDocumentStore.getState().isDirty()) return true
      resolver.current?.(false)
      return new Promise<boolean>((resolve) => {
        resolver.current = resolve
        setPrompting(true)
      })
    })
  }, [dirty])

  const answer = useCallback((allow: boolean) => {
    const resolve = resolver.current
    resolver.current = null
    setPrompting(false)
    resolve?.(allow)
  }, [])

  const save = useCallback(() => {
    void saveProject().then((saved) => answer(saved))
  }, [answer])

  const discard = useCallback(() => answer(true), [answer])
  const cancel = useCallback(() => answer(false), [answer])

  return { prompting, save, discard, cancel }
}
