// SPDX-License-Identifier: Apache-2.0

/**
 * The latest copy of one kind (docs/spec/editors/design-editing.md, Copied elements and the
 * clipboard): kept in this frame and shared with the app's other editor frames and tabs (same
 * origin only). A frame opened later asks for it, and the one that made it answers; the tab's
 * session keeps a small one after that frame closed.
 */
export function sharedCopy<T extends object>(name: string) {
  let copy: T | null = null
  let mine = false
  let unmarked = false
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(name) : null
  const send = () => {
    try {
      channel?.postMessage(copy)
    } catch {
      // too large to share: it still pastes in this frame
    }
  }
  const forget = () => {
    copy = null
    mine = unmarked = false
    try {
      sessionStorage.removeItem(name)
    } catch {
      // no session store here
    }
  }
  channel?.addEventListener('message', ({ data }: MessageEvent<T | 'ask' | null>) => {
    if (data === 'ask') return void (mine && send())
    if (!data) return forget()
    copy = data
    mine = unmarked = false
  })
  try {
    copy = JSON.parse(sessionStorage.getItem(name) ?? 'null') as T | null
  } catch {
    // no session store here
  }
  channel?.postMessage('ask')
  return {
    get: () => copy,
    /** the copy just made here, while the system clipboard is still to be marked with it */
    unmarked: () => (unmarked ? copy : null),
    marked: () => void (unmarked = false),
    /** something of another kind was copied after it: gone in every frame and tab */
    clear() {
      if (!copy) return
      forget()
      send()
    },
    set(next: T) {
      const json = JSON.stringify(next)
      copy = JSON.parse(json) as T
      mine = unmarked = true
      send()
      try {
        sessionStorage.removeItem(name)
        if (json.length < 1_000_000) sessionStorage.setItem(name, json)
      } catch {
        // no session store here, or it is full
      }
    },
  }
}
