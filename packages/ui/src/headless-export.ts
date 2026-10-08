// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
// Modified by GladOffice: moved from electron-utils; kept only the renderer half.
/**
 * Renderer-side helpers for a headless export: an editor waits for its
 * document, runs the same export the File menu runs, and reports the result.
 * Every editor module reports the same way through these helpers.
 */

/** Conversion targets a headless export can produce. */
export type HeadlessExportFormat = 'pdf' | 'docx' | 'html'

/** What a hidden renderer window is asked to produce. */
export interface HeadlessExportTarget {
  outPath: string
  format: HeadlessExportFormat
}

/** What a hidden renderer sends back when its export settles. */
export interface HeadlessExportReport {
  ok: boolean
  error?: string
}

export interface HeadlessWaitOptions {
  /** overall budget before the wait gives up */
  timeoutMs?: number
  pollMs?: number
}

export const headlessSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Polls `ready` until it returns true. There is no user to notice a document
 * that never opens, so a stalled export must fail rather than hang forever;
 * `stallMessage` says what was still missing (a function is evaluated at
 * give-up time, so it can describe the state the wait actually died in).
 */
export async function pollUntilReady(
  ready: () => boolean,
  stallMessage: string | (() => string),
  { timeoutMs = 180_000, pollMs = 250 }: HeadlessWaitOptions = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!ready()) {
    if (Date.now() > deadline) {
      throw new Error(typeof stallMessage === 'function' ? stallMessage() : stallMessage)
    }
    await headlessSleep(pollMs)
  }
}

/**
 * Resolves when the document's @font-face loads have settled (they change
 * line-break points, so measuring before that is worthless), giving up after
 * `timeoutMs` rather than stranding the export. A DOM without FontFaceSet
 * (jsdom in unit tests) resolves immediately.
 */
export function documentFontsSettled(timeoutMs = 30_000): Promise<unknown> {
  if (typeof document === 'undefined' || !('fonts' in document)) return Promise.resolve()
  return Promise.race([document.fonts.ready, headlessSleep(timeoutMs)])
}

/**
 * The renderer half of a headless export: wait for the document, run the very
 * same export the File menu runs, and turn any failure into a report. Never
 * throws — the main process owns the process exit code.
 */
export async function runHeadlessRendererExport(
  outPath: string,
  waitUntilReady: () => Promise<void>,
  exportFile: (outPath: string) => Promise<boolean>,
): Promise<HeadlessExportReport> {
  try {
    await waitUntilReady()
    const ok = await exportFile(outPath)
    return ok ? { ok: true } : { ok: false, error: 'export did not produce a file' }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
