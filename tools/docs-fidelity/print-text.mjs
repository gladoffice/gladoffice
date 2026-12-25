// SPDX-License-Identifier: Apache-2.0
/**
 * Is every word of a document on a printed page, once? (tools/docs-fidelity/README.md, Printed
 * text). Opens each .docx in the Docs editor, opens the print preview, whose sheets Print and
 * Export PDF write, and compares the words that can be seen on the sheets with the words of
 * the document: body, table cells, text boxes, footnotes.
 *
 *   node tools/docs-fidelity/print-text.mjs --out print-text --sample 300
 *   node tools/docs-fidelity/print-text.mjs --out print-text path/a.docx
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { withTimeout } from '../corpus/corpus.mjs'
import { parseRunOptions } from './options.mjs'
import { openInEditor, waitSettled } from './ours.mjs'
import { runFolder } from './paths.mjs'
import { readPrintedText } from './printed-text.mjs'
import { readResults } from './report.mjs'
import { docxRows, parseManifest, stratifiedSample } from './select.mjs'

const { args, positionals, launchOptions } = parseRunOptions()
const OUT = runFolder(args.out)
const TIMEOUT_MS = Number(args.timeout) * 1000
process.env.TMPDIR ??= join(homedir(), '.cache/gladoffice-e2e-tmp')
mkdirSync(OUT, { recursive: true })
const RESULTS = join(OUT, 'results.jsonl')

function selectFiles() {
  if (positionals.length) return positionals.map((path) => ({ path, abs: resolve(path) }))
  const manifest = resolve(args.manifest)
  let rows = docxRows(parseManifest(readFileSync(manifest, 'utf8')), {
    confidence: args.confidence,
    flags: args.flag ?? [],
  })
  if (args['max-bytes']) rows = rows.filter((row) => Number(row.size) <= Number(args['max-bytes']))
  if (args.sample) rows = stratifiedSample(rows, Number(args.sample), Number(args.seed))
  if (args.limit) rows = rows.slice(0, Number(args.limit))
  return rows.map((row) => ({ ...row, abs: join(dirname(manifest), row.path) }))
}

async function check(browser, row) {
  const abort = new AbortController()
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const work = async () => {
      const { page, frame } = await openInEditor(context, row.abs, {
        url: args.url,
        signal: abort.signal,
        timeout: TIMEOUT_MS / 2,
      })
      await waitSettled(frame, { timeout: TIMEOUT_MS / 3, signal: abort.signal })
      const readOnly = frame.getByRole('button', { name: 'Open Read-Only' })
      if (await readOnly.isVisible()) await readOnly.click()
      await page.keyboard.press('ControlOrMeta+p')
      await frame.waitForSelector('.pv-page', { timeout: TIMEOUT_MS / 2, state: 'attached' })
      await frame.evaluate(() => document.fonts.ready.then(() => undefined))
      // the preview fills its sheets, then takes a late style or picture: two equal readings
      let last = ''
      for (;;) {
        const read = await frame.evaluate(readPrintedText)
        const now = JSON.stringify(read)
        if (now === last || abort.signal.aborted) return read
        last = now
        await page.waitForTimeout(700)
      }
    }
    return await withTimeout(work(), TIMEOUT_MS)
  } finally {
    abort.abort()
    await context.close().catch(() => {})
  }
}

const done = existsSync(RESULTS) ? new Set(readResults(OUT).map((r) => r.path)) : new Set()
const queue = selectFiles().filter((row) => !done.has(row.path))
const lane = async () => {
  let browser = await chromium.launch(launchOptions)
  for (let row = queue.shift(); row; row = queue.shift()) {
    const result = { path: row.path, flags: row.flags }
    try {
      Object.assign(result, await check(browser, row))
    } catch (error) {
      result.error = String(error?.message ?? error)
        .split('\n')[0]
        .slice(0, 300)
      if (!browser.isConnected()) browser = await chromium.launch(launchOptions)
    }
    appendFileSync(RESULTS, `${JSON.stringify(result)}\n`)
    const count = (list) => (list ?? []).reduce((sum, m) => sum + m.words, 0)
    console.log(
      result.error
        ? `error ${row.path}: ${result.error}`
        : `${row.path}: ${result.pages} pages, ${result.words} words, missing ${count(result.missing)}, cut ${count(result.cut)}, doubled ${count(result.doubled)}, notes ${result.notesPrinted}/${result.notes}`,
    )
  }
  await browser.close()
}
await Promise.all(Array.from({ length: Number(args.workers) }, lane))

const results = readResults(OUT)
const having = (name) => results.filter((r) => r[name]?.length)
const summary = {
  files: results.length,
  errors: results.filter((r) => r.error).length,
  missing: having('missing').map((r) => r.path),
  cut: having('cut').map((r) => r.path),
  doubled: having('doubled').map((r) => r.path),
  notes: results.filter((r) => r.notes !== r.notesPrinted).map((r) => r.path),
}
writeFileSync(join(OUT, 'summary.json'), JSON.stringify(summary, null, 2))
console.log(
  `${summary.files} files, ${summary.errors} errors; with missing words ${summary.missing.length}, cut ${summary.cut.length}, doubled ${summary.doubled.length}, other notes ${summary.notes.length}`,
)
