// SPDX-License-Identifier: Apache-2.0
// The loaders of parts the editor opens on use (Smart Upscale & Enhance, Smart Denoise and
// Colorize, the shortcuts list, the command search, the size dialogs, Save As' options card), and
// what its tab does on use: Export frames, Batch convert and the notices. They live in the long-actions chunk,
// which the editor fetches while idle (docs/spec/image-editor.md, Budgets): a dynamic import
// carries the list of every file its part needs, and in the editor's own chunk those lists
// were the first open's (apps/web/config/shared-helpers.ts, imageOnUse).
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { EditorContext } from '@gladoffice/platform'
import type { Params } from '@gladoffice/i18n'
import type { Decoded } from '../codec'
import type { PictureDoc } from '../doc'
import type { Loss } from '../formats/losses'
import { stringsFor, text, uiLang, type Key } from '../i18n'
import type { OpenDialog, ToolContext } from '../tools/context'

export const upscaleCommand = () => import('../size/upscale-command')
export const colorizeCommand = () => import('../size/colorize-command')
export const shortcutsDialog = () => import('../ShortcutsDialog.svelte')
export const commandSearch = () => import('./command-search')
export const imageSize = () => import('../size/ImageSize.svelte')
export const canvasSize = () => import('../size/CanvasSize.svelte')
export const askOptions = () => import('../formats/ask-options').then((m) => m.askOptions)
export const libraryActions = () => import('../library/actions')

type Dialogs = { openDialog: OpenDialog } | undefined

/**
 * Export frames… (docs/spec/image-editor.md, Full image editor → Formats): the layers
 * as PNGs in one ZIP, through the shell's export; the ZIP's module and fflate load on use.
 * A long job: its notice paints before the work starts and stays until the ZIP is out
 */
export async function exportFrames(
  ctx: ToolContext | undefined,
  doc: PictureDoc,
  name: string,
  exportFile: EditorContext['exportFile'],
) {
  if (ctx?.busy) return
  if (ctx) {
    ctx.hold('export-frames')
    ctx.notice(ctx.t('exportingFrames'))
  }
  let failure = ''
  try {
    await nextPaint()
    const { framesZip } = await import('../formats/frames')
    const bytes = await framesZip(
      doc.layers,
      async (p) => new Uint8Array(await (await (await import('../codec')).encode(p)).arrayBuffer()),
    )
    await exportFile({
      id: crypto.randomUUID(),
      name: `${name.replace(/\.[^.]+$/, '')}-frames.zip`,
      bytes,
      mimeType: 'application/zip',
      lastModified: Date.now(),
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    failure = ctx?.t('batchFailed', { error: reason }) ?? ''
  } finally {
    if (ctx) {
      ctx.release('export-frames')
      ctx.notice(failure)
    }
  }
}

/** Batch convert… (docs/spec/conversions.md, 4): the dialog, its module and fflate load on use */
export async function batchConvert(editor: Dialogs, exportFile: EditorContext['exportFile']) {
  const { default: BatchDialog } = await import('../batch/BatchDialog.svelte')
  editor?.openDialog(BatchDialog, { exportFile })
}

/** a notice of the tab in one dialog: `notes`, what a save loses and a recovery copy's flat layers */
export async function sayOnce(
  tab: { lang: string; editor: Dialogs },
  notes: [Key, Params?][],
  loses: readonly Loss[],
  { flattened = [], undrawn = [] }: Partial<Decoded>,
  asks: boolean,
) {
  await new Promise((resolve) => setTimeout(resolve, 0))
  const code = uiLang(tab.lang)
  const strings = await stringsFor(code)
  const parts = notes.map(([key, params]) => text(strings, code, key, params))
  if (loses.length || undrawn.length || flattened.length) {
    const { flattenedText, lossText } = await import('../formats/loss-text')
    if (loses.length || undrawn.length) parts.push(await lossText(loses, undrawn, code, asks))
    if (flattened.length) parts.push(await flattenedText(flattened, code))
  }
  const { default: Notice } = await import('../formats/Notice.svelte')
  tab.editor?.openDialog(Notice, { message: parts.join(' ') })
}
