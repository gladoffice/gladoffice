import { platform } from '../platform'
import { useDocumentStore } from '../store/document'
import { documentState } from '../store/reactive.svelte'
import { saveProject } from '../utils/file-operations'

export interface CloseGuard {
  /** True while the desktop window is waiting for an answer. */
  readonly prompting: boolean
  save(): void
  discard(): void
  cancel(): void
}

/**
 * Intercepts a close request while the document is dirty: the desktop shell
 * waits for the in-app dialog, the browser shows its own `beforeunload` prompt.
 */
export function useCloseGuard(): CloseGuard {
  const dirty = $derived(documentState.current.isDirty())
  let resolver: ((allow: boolean) => void) | null = null
  let prompting = $state(false)

  $effect(() => {
    // The browser prompt is not answerable from JavaScript, so on the web the
    // listener only exists while there is unsaved work to warn about.
    if (!platform.isDesktop && !dirty) return
    return platform.onCloseRequested(async () => {
      if (!useDocumentStore.getState().isDirty()) return true
      resolver?.(false)
      return new Promise<boolean>((resolve) => {
        resolver = resolve
        prompting = true
      })
    })
  })

  function answer(allow: boolean) {
    const resolve = resolver
    resolver = null
    prompting = false
    resolve?.(allow)
  }

  return {
    get prompting() {
      return prompting
    },
    save: () => void saveProject().then(answer),
    discard: () => answer(true),
    cancel: () => answer(false),
  }
}
