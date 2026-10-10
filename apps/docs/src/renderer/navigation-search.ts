// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share the navigation and Find search lifecycle without React.
import type { Editor } from '@tiptap/core'
import { searchPluginKey } from '@gladoffice/docs-core/editor/extensions'
import {
  HIGHLIGHT_CAP,
  SCAN_THRESHOLD,
  compileFind,
  findInDoc,
  findInDocAsync,
  type FindOptions,
  type FindMatch,
} from '@gladoffice/docs-core/editor/find'

export interface SearchState {
  matches: FindMatch[]
  index: number
  scanning: boolean
  error: string | null
}
const highlightOwners = new WeakMap<Editor, object>()

/** Debounced scans and decorations are scoped to the editor and cancelled on disposal. */
export function createNavigationSearch(editor: Editor, changed: (state: SearchState) => void) {
  let state: SearchState = { matches: [], index: 0, scanning: false, error: null }
  let query = ''
  let options: FindOptions = { matchCase: false, wholeWord: false, mode: 'literal' }
  let timer: ReturnType<typeof setTimeout> | undefined
  let token: { aborted: boolean } | undefined
  let keep: 'reset' | 'current' = 'reset'
  let disposed = false
  const owner = {}
  const publish = (next: Partial<SearchState>) => {
    state = { ...state, ...next }
    changed(state)
  }
  function highlight(matches: FindMatch[], index: number) {
    if (editor.isDestroyed || disposed) return
    if (!matches.length && highlightOwners.get(editor) !== owner) return
    highlightOwners.set(editor, owner)
    const shown =
      matches.length > HIGHLIGHT_CAP && matches[index]
        ? { ranges: [matches[index]], activeIndex: 0 }
        : { ranges: matches, activeIndex: index }
    editor.view.dispatch(editor.state.tr.setMeta(searchPluginKey, shown))
  }
  function cancel() {
    clearTimeout(timer)
    timer = undefined
    if (token) token.aborted = true
    token = undefined
  }
  function commit(matches: FindMatch[], index: number) {
    index = matches.length ? Math.min(index, matches.length - 1) : 0
    publish({ matches, index, scanning: false })
    highlight(matches, index)
    return matches
  }
  function refresh(keepIndex = 0): FindMatch[] | null {
    cancel()
    if (disposed || editor.isDestroyed) return null
    const compiled = query ? compileFind(query, options) : null
    publish({
      matches: [],
      scanning: false,
      error: compiled && !compiled.ok ? compiled.error : null,
    })
    if (!compiled || !compiled.ok) return commit([], 0)
    const doc = editor.state.doc
    if (doc.nodeSize <= SCAN_THRESHOLD.nodeSize)
      return commit(findInDoc(doc, compiled.query, options), keepIndex)
    const scan = { aborted: false }
    token = scan
    publish({ scanning: true })
    // Do not leave the superseded query's highlights visible during a long scan.
    highlight([], 0)
    void findInDocAsync(doc, compiled.query, options, scan).then((matches) => {
      if (!matches || token !== scan || disposed || editor.isDestroyed) return
      token = undefined
      commit(matches, keepIndex)
    })
    return null
  }
  function schedule(next: string, preserve: 'reset' | 'current' = 'reset') {
    query = next
    keep = preserve
    cancel()
    timer = setTimeout(() => {
      timer = undefined
      refresh(preserve === 'current' ? state.index : 0)
    }, 150)
  }
  function flush() {
    if (timer === undefined) return null
    const queryChanged = keep === 'reset'
    const matches = refresh(queryChanged ? 0 : state.index)
    return matches ? { matches, queryChanged } : null
  }
  function go(index: number) {
    flush()
    if (state.scanning || !state.matches[index] || disposed || editor.isDestroyed) return null
    publish({ index })
    highlight(state.matches, index)
    return state.matches[index]
  }
  const update = () => {
    if (query) schedule(query, 'current')
  }
  editor.on('update', update)
  return {
    schedule,
    refresh,
    flush,
    go,
    get state() {
      return state
    },
    setOptions(next: FindOptions) {
      options = next
      return refresh(state.index)
    },
    step(dir: 1 | -1) {
      const fresh = flush()
      if (state.scanning || !state.matches.length) return null
      return go(
        fresh?.queryChanged
          ? state.index
          : (state.index + dir + state.matches.length) % state.matches.length,
      )
    },
    dispose() {
      cancel()
      editor.off('update', update)
      highlight([], 0)
      if (highlightOwners.get(editor) === owner) highlightOwners.delete(editor)
      disposed = true
    },
  }
}
