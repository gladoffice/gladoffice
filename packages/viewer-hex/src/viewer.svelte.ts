// SPDX-License-Identifier: Apache-2.0
/** The hex viewer (docs/spec/conversions.md, Unknown files) on the shared viewer frame. */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { sniffMagic } from '@gladoffice/platform/magic'
import type { Viewer } from '@gladoffice/viewer-kit'
import HexView from './HexView.svelte'
import { stringsFor, uiLang } from './i18n'

export async function openHex(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  const lang = uiLang(context.lang)
  // the bytes never change and are never proxied (they may be 64 MiB)
  const bytes = $state.raw(file.bytes)
  const format = sniffMagic(file.bytes)?.label
  const props = $state({ lang, strings: await stringsFor(lang) })
  let focus: (() => void) | undefined
  return {
    mount(target) {
      const view = mount(HexView, {
        target,
        props: {
          bytes,
          format,
          chosen: !!context.chosen,
          get lang() {
            return props.lang
          },
          get strings() {
            return props.strings
          },
          ready: (callback: () => void) => (focus = callback),
        },
      })
      return () => void unmount(view)
    },
    // read-only, and no format to convert to: Save As offers nothing
    converters: [],
    async setLang(code) {
      const next = uiLang(code)
      const strings = await stringsFor(next)
      props.lang = next
      props.strings = strings
    },
    focus: () => focus?.(),
    reader: () => import('./reader').then((m) => m.hexReader(file.bytes)),
  }
}
