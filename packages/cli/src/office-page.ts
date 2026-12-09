// SPDX-License-Identifier: Apache-2.0
// The page side of Word and Excel to PDF (exports/office.ts; docs/spec/conversions.md, Word
// and Excel to PDF): the file opens in its own editor (Docs or Sheets, the mount
// office-page.mjs bundles with this module) and that editor's Export PDF makes the bytes, as
// the app's hidden editor does for Batch convert. The file comes from the CLI at /input;
// the PDF goes back through the headless export's chunks (design-page-export.ts).
import {
  platform,
  type EditorContext,
  type EditorHandle,
  type Platform,
} from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { exportProgress, keepExport, startExport } from './design-page-export'

type Mount = (container: HTMLElement, context: EditorContext) => Promise<EditorHandle>

/** what the CLI asks for: the file's name (its type picks the editor's reader) */
interface OfficePdfArgs {
  name: string
  /** how long to keep asking an editor that is still opening the file (ms) */
  waitMs: number
}

/** the editor's answer: the PDF's size (kept for the chunks) and what it said on the way */
interface OfficePdfMade {
  bytes: number
  notes: string[]
}

/** The editor's size in the app's hidden host (shell.md, Office files to PDF). */
const WIDTH = 1280
const HEIGHT = 900
const RETRY_MS = 500
/** an export the editor answers `busy` this many times in a row has failed */
const BUSY_LIMIT = 3

/** The real platform, writing nothing; an alert is kept as a note, a confirm answers OK. */
function quietPlatform(notes: string[]): Platform {
  return {
    ...platform,
    files: {
      ...platform.files,
      open: async () => [],
      save: async (file) => file,
      export: async () => 'download',
      forget: async () => {},
      rename: async () => 'none',
    },
    settings: { get: async (_key, fallback) => fallback, set: async () => {} },
    autosave: {
      put: async () => {},
      get: async () => undefined,
      list: async () => [],
      remove: async () => {},
    },
    dialogs: {
      alert: async (message, title) => void notes.push(title ? `${title}\n\n${message}` : message),
      confirm: async () => true,
    },
  }
}

async function officePdf(mount: Mount, args: OfficePdfArgs): Promise<OfficePdfMade> {
  startExport()
  const response = await fetch('/input')
  if (!response.ok) throw new Error('the file could not be read')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const notes: string[] = []
  let openFailed: string | undefined
  const container = document.createElement('div')
  container.style.cssText = `position:fixed;left:0;top:0;width:${WIDTH}px;height:${HEIGHT}px`
  document.body.append(container)
  const handle = await mount(container, {
    file: { id: crypto.randomUUID(), name: args.name, bytes, mimeType: '', lastModified: 0 },
    platform: quietPlatform(notes),
    lang: 'en',
    agentSessionId: crypto.randomUUID(),
    onDirty() {},
    onTitle() {},
    onOpenFailed(message: string) {
      openFailed = message
    },
    exportFile: async () => true,
  } as EditorContext)
  if (!handle.exportAs) throw new Error('this editor has no PDF export')
  const deadline = Date.now() + args.waitMs
  let busy = 0
  for (;;) {
    if (openFailed) throw new Error(openFailed)
    try {
      const file = await handle.exportAs('pdf', {
        onProgress: ({ done, total }) => exportProgress(done ?? 0, total ?? 0),
      })
      return { bytes: keepExport(file.bytes), notes }
    } catch (error) {
      // still opening: ask again, as the app's hidden editor does (shell.md, Office files to PDF)
      const code = error instanceof AgentSurfaceError ? error.code : undefined
      const again = code === 'stale' || (code === 'busy' && ++busy < BUSY_LIMIT)
      if (!again || Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    }
  }
}

/** Installs `gladofficeOfficePdf(args)` for the CLI, with the editor's mount. */
export function installOfficeExport(mount: Mount): void {
  Object.assign(globalThis, {
    gladofficeOfficePdf: (args: OfficePdfArgs) => officePdf(mount, args),
  })
}
