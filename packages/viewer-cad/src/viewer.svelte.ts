// SPDX-License-Identifier: Apache-2.0
/**
 * The CAD drawing viewer (docs/spec/viewers.md, CAD drawing). The file is read in a worker;
 * the PNG and PDF writers load on their Save As, the agent's reader on its first call.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import type { Converter, Viewer } from '@gladoffice/viewer-kit'
import CadActions from './CadActions.svelte'
import CadView from './CadView.svelte'
import { CadController } from './controller.svelte'
import { stringsFor, text, uiLang, type Key, type Strings } from './i18n'
import { loadDrawing } from './load'
import { drawingToSvg, type SvgOptions } from './svg'

export interface CadUi {
  strings: Strings
  lang: ReturnType<typeof uiLang>
}

export async function openCad(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  const lang = uiLang(context.lang)
  const ui: CadUi = $state({ strings: await stringsFor(lang), lang })
  const t = (key: Key) => text(ui.strings, ui.lang, key)

  const loaded = await loadDrawing(file.bytes)
  if ('error' in loaded)
    throw new Error(t(loaded.error === 'too-large' ? 'errorTooLarge' : 'errorUnreadable'))
  const drawing = loaded.drawing
  const view = new CadController(drawing)
  /** what Save As writes: the visible layers on the chosen ground */
  const shown = (): SvgOptions => ({ ground: view.ground, visible: [...view.visible] })

  const converter = (
    id: string,
    mimeType: string,
    write: () => Promise<Uint8Array | { bytes: Uint8Array; notices?: string[] }>,
  ): Converter => ({
    id,
    extensions: [id],
    mimeType,
    async convert() {
      try {
        return await write()
      } catch (error) {
        throw new Error(t('saveFailed'), { cause: error })
      }
    },
  })
  const converters: Converter[] = [
    converter('svg', 'image/svg+xml', async () =>
      new TextEncoder().encode(drawingToSvg(drawing, shown())),
    ),
    converter('png', 'image/png', async () =>
      (await import('./png')).drawingToPng(drawing, shown()),
    ),
    converter('pdf', 'application/pdf', async () => {
      const { bytes, textLeftOut } = await (await import('./pdf')).drawingToPdf(drawing, shown())
      return textLeftOut ? { bytes, notices: [t('pdfTextLeftOut')] } : bytes
    }),
  ]

  let host: HTMLElement | undefined
  return {
    converters,
    mount(target) {
      const app = mount(CadView, { target, props: { ui, view } })
      host = target.querySelector<HTMLElement>('[data-cad-view]') ?? undefined
      return () => void unmount(app)
    },
    mountActions(target) {
      const app = mount(CadActions, { target, props: { ui, view } })
      return () => void unmount(app)
    },
    async setLang(code) {
      const next = uiLang(code)
      ui.strings = await stringsFor(next)
      ui.lang = next
    },
    focus: () => host?.focus(),
    reader: () => import('./reader').then((m) => m.cadReader(drawing, file.name)),
  }
}
