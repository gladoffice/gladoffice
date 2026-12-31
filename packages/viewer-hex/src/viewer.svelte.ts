// SPDX-License-Identifier: Apache-2.0
/** The hex viewer (docs/spec/conversions.md, Unknown files) on the shared viewer frame. */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { sniffMagic } from '@gladoffice/platform/magic'
import type { Viewer } from '@gladoffice/viewer-kit'
import { HexEdits } from './edits'
import HexView from './HexView.svelte'
import { stringsFor, uiLang } from './i18n'

export async function openHex(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  const lang = uiLang(context.lang)
  const edits = new HexEdits(file.bytes)
  const format = sniffMagic(file.bytes)?.label
  const props = $state({ lang, strings: await stringsFor(lang), readOnly: false, rev: 0 })
  let focus: (() => void) | undefined
  let show: ((offset: number) => void) | undefined
  const changed = () => {
    props.rev = edits.rev
    context.onEdit?.(edits.rev)
  }
  const step = (offset: number | undefined) => {
    if (offset === undefined) return false
    changed()
    show?.(offset)
    return true
  }
  const undo = () => !props.readOnly && step(edits.undo())
  const redo = () => !props.readOnly && step(edits.redo())
  return {
    mount(target) {
      const view = mount(HexView, {
        target,
        props: {
          edits,
          format,
          chosen: !!context.chosen,
          get lang() {
            return props.lang
          },
          get strings() {
            return props.strings
          },
          get readOnly() {
            return props.readOnly
          },
          get rev() {
            return props.rev
          },
          changed,
          undo,
          redo,
          ready: (focuses: () => void, shows: (offset: number) => void) => {
            focus = focuses
            show = shows
          },
        },
      })
      return () => void unmount(view)
    },
    // no format to convert to: Save As writes the same bytes elsewhere
    converters: [],
    edits: {
      capture: () => ({ bytes: edits.bytes(), rev: edits.rev }),
      undo,
      redo,
      setReadOnly: (readOnly) => (props.readOnly = readOnly),
    },
    async setLang(code) {
      const next = uiLang(code)
      const strings = await stringsFor(next)
      props.lang = next
      props.strings = strings
    },
    focus: () => focus?.(),
    reader: () => import('./reader').then((m) => m.hexReader(file.bytes, edits)),
  }
}
