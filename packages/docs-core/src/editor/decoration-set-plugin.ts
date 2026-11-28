// SPDX-License-Identifier: Apache-2.0
import { Plugin, type PluginKey } from '@tiptap/pm/state'
import { DecorationSet } from '@tiptap/pm/view'

export function decorationSetPlugin(key: PluginKey<DecorationSet>): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        const next = tr.getMeta(key) as DecorationSet | undefined
        if (next) return next
        return set.map(tr.mapping, tr.doc)
      },
    },
    props: {
      decorations(state) {
        return key.getState(state)
      },
    },
  })
}
