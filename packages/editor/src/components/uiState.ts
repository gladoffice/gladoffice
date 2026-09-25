import { create } from 'zustand'

/** Which editor dialogs / modes are open. Separate from the document store:
 * none of this is undoable or saved. */
export type EditorDialog = 'export' | 'resize' | 'commands' | 'shortcuts' | 'bulk' | null

interface UiState {
  dialog: EditorDialog
  presenting: boolean
  /** bottom page strip collapsed (persisted per browser) */
  pagesCollapsed: boolean
  openDialog: (d: EditorDialog) => void
  setPresenting: (on: boolean) => void
  togglePages: () => void
}

const PAGES_KEY = 'oab:pages-collapsed'

function readPagesCollapsed(): boolean {
  try {
    const v = localStorage.getItem(PAGES_KEY)
    if (v !== null) return v === '1'
    // small screens start with the strip folded away
    return typeof window !== 'undefined' && window.innerHeight < 720
  } catch {
    return false
  }
}

export const useUi = create<UiState>((set, get) => ({
  dialog: null,
  presenting: false,
  pagesCollapsed: readPagesCollapsed(),
  openDialog: (dialog) => set({ dialog }),
  setPresenting: (presenting) => set({ presenting }),
  togglePages: () => {
    const next = !get().pagesCollapsed
    try {
      localStorage.setItem(PAGES_KEY, next ? '1' : '0')
    } catch {
      /* private mode */
    }
    set({ pagesCollapsed: next })
  },
}))
