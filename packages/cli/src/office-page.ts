// SPDX-License-Identifier: Apache-2.0
// The page side of Word and Excel to PDF (exports/office.ts; docs/spec/conversions.md, Word
// and Excel to PDF): the file opens in its own editor (Docs or Sheets, the mount
// office-page.mjs bundles with this module) and that editor's Export PDF makes the bytes, as
// the app's hidden editor does for Batch convert. The file comes from the CLI at /input;
// the PDF goes back through the headless export's chunks (design-page-export.ts).
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import type { PdfMarkup } from '@gladoffice/platform/export-settings'
import type { FrontSignal } from '@gladoffice/platform/front'
import { quietPlatform } from '@gladoffice/platform/quiet-platform'
import { exportProgress, keepExport, startExport } from './design-page-export'
import { hostedScriptFaces } from './office-script-faces'

type Mount = (container: HTMLElement, context: EditorContext) => Promise<EditorHandle>

/** what the CLI asks for: the file's name (its type picks the editor's reader) */
interface OfficePdfArgs {
  name: string
  /** how long to keep asking an editor that is still opening the file (ms) */
  waitMs: number
  /** a workbook's sheets to print, in order, one PDF each; absent, the active sheet */
  sheets?: string[]
  /** a document's comments and revisions in the PDF (docs-pdf-export.md, Markup) */
  markup?: PdfMarkup
}

/** the editor's answer: the PDF's size (kept for the chunks) and what it said on the way */
export interface OfficePdfMade {
  bytes: number
  notes: string[]
  /** the texts that are in the page pictures only (conversions.md, Export front door) */
  pictureTexts: string[]
  /** with `sheets`: the size of each sheet's PDF, which follow each other in the bytes */
  parts?: number[]
  /** with `sheets`: the sheets those PDFs show, in order */
  printed?: string[]
}

/** The editor's size in the app's hidden host (shell.md, Office files to PDF). */
const WIDTH = 1280
const HEIGHT = 900
/** No editor event says the file is open, and an ask that finds it still opening costs next to nothing. */
const STALE_RETRY_MS = 50
const BUSY_RETRY_MS = 500
/** an export the editor answers `busy` this many times in a row has failed */
const BUSY_LIMIT = 3
/**
 * Behind, as a background tab (shell.md, Background tabs rest): Sheets' grid then draws
 * nothing, and the PDF comes from the print layout, never from the grid's canvas.
 */
const BEHIND: FrontSignal = { front: false, watch: () => () => {} }

async function officePdf(mount: Mount, args: OfficePdfArgs): Promise<OfficePdfMade> {
  startExport()
  await hostedScriptFaces()
  const response = await fetch('/input')
  if (!response.ok) throw new Error('the file could not be read')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const notes: string[] = []
  const pictureTexts: string[] = []
  let openFailed: string | undefined
  const container = document.createElement('div')
  container.style.cssText = `position:fixed;left:0;top:0;width:${WIDTH}px;height:${HEIGHT}px`
  document.body.append(container)
  const handle = await mount(container, {
    file: { id: crypto.randomUUID(), name: args.name, bytes, mimeType: '', lastModified: 0 },
    platform: quietPlatform(notes, { storedSettings: false }),
    lang: 'en',
    agentSessionId: crypto.randomUUID(),
    front: BEHIND,
    onDirty() {},
    onTitle() {},
    onOpenFailed(message: string) {
      openFailed = message
    },
    exportFile: async () => true,
  } as EditorContext)
  const exportAs = handle.exportAs?.bind(handle)
  if (!exportAs) throw new Error('this editor has no PDF export')
  const deadline = Date.now() + args.waitMs
  const pdf = async (sheet?: string): Promise<Uint8Array> => {
    let busy = 0
    for (;;) {
      if (openFailed) throw new Error(openFailed)
      try {
        const file = await exportAs('pdf', {
          onProgress: ({ done, total }) => exportProgress(done ?? 0, total ?? 0),
          ...(sheet === undefined && !args.markup
            ? {}
            : {
                settings: {
                  ...(sheet === undefined ? {} : { sheet }),
                  ...(args.markup ? { markup: args.markup } : {}),
                },
              }),
        })
        notes.push(...(file.notices ?? []))
        pictureTexts.push(...(file.pictureTexts ?? []))
        return file.bytes
      } catch (error) {
        // still opening: ask again, as the app's hidden editor does (shell.md, Office files to PDF)
        const code = error instanceof AgentSurfaceError ? error.code : undefined
        const again = code === 'stale' || (code === 'busy' && ++busy < BUSY_LIMIT)
        if (!again || Date.now() > deadline) throw error
        const wait = code === 'stale' ? STALE_RETRY_MS : BUSY_RETRY_MS
        await new Promise((resolve) => setTimeout(resolve, wait))
      }
    }
  }
  if (!args.sheets) return { bytes: keepExport(await pdf()), notes, pictureTexts }
  const parts: Uint8Array[] = []
  const printed: string[] = []
  for (const sheet of args.sheets) {
    try {
      parts.push(await pdf(sheet))
      printed.push(sheet)
    } catch (error) {
      // of several sheets, one the editor cannot lay out (an empty one, one it does not
      // have) is left out with a note, as Excel skips an empty sheet; one sheet alone fails
      const invalid = error instanceof AgentSurfaceError && error.code === 'invalid'
      if (!invalid || args.sheets.length === 1) throw error
      notes.push(`The sheet "${sheet}" is not in the PDF: ${error.message}`)
    }
  }
  if (!parts.length)
    throw new Error(`no sheet of the workbook could be laid out as pages (${notes.join(' ')})`)
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    joined.set(part, at)
    at += part.length
  }
  return {
    bytes: keepExport(joined),
    notes,
    pictureTexts,
    parts: parts.map((part) => part.length),
    printed,
  }
}

/** Installs `gladofficeOfficePdf(args)` for the CLI, with the editor's mount. */
export function installOfficeExport(mount: Mount): void {
  Object.assign(globalThis, {
    gladofficeOfficePdf: (args: OfficePdfArgs) => officePdf(mount, args),
  })
}
