// SPDX-License-Identifier: Apache-2.0
/**
 * Checks the tags of our PDFs against PDF/UA-1 with veraPDF (docs/spec/document-accessibility.md,
 * Part B). Run by hand, never in CI: veraPDF (GPL/MPL, needs Java) is installed outside the
 * repository, from https://software.verapdf.org/releases/verapdf-installer.zip.
 *
 *   node tools/pdf-ua-check.mjs --verapdf <folder>/verapdf --url http://127.0.0.1:4174/
 *   node tools/pdf-ua-check.mjs --verapdf <folder>/verapdf a.pdf b.docx
 *
 * It exports the Word files, or without any file the documents below, from the Docs editor of a running build. The PDFs,
 * veraPDF's own report and summary.md go to ../tmp/pdf-ua/<out>. It fails when a document cannot be exported or
 * checked, and when one that carries the PDF/UA mark breaks a rule; not when another breaks one.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { chromium } from 'playwright'
import { withTimeout } from './corpus/corpus.mjs'
import { openInEditor, waitSettled } from './docs-fidelity/ours.mjs'
import { runFolder } from './docs-fidelity/paths.mjs'

/** One for each kind of tag, and for languages that change how a line is read. */
const DOCUMENTS = [
  '01-styles-headings',
  '02-lists',
  '04-tables-long-header',
  '05-tables-nested-floating',
  '06-images-inline',
  '08-textboxes-shapes',
  '11-headers-footers',
  '12-footnotes-endnotes',
  '15-hyperlinks-bookmarks',
  '16-equations',
  '22-chinese-typesetting',
  '25-rtl-arabic-hebrew',
  '26-mixed-scripts',
  '28-fields-captions',
  '29-content-controls-forms',
  '30-charts',
]
/** Only a file that carries the mark meets it: ours do when they keep the rules we can check. */
const MARK_CLAUSE = '5'
const TIMEOUT_MS = 240_000

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    verapdf: { type: 'string' },
    url: { type: 'string', default: 'http://127.0.0.1:4174/' },
    out: { type: 'string', default: 'run' },
  },
})
const { verapdf } = args
if (!verapdf) throw new Error('--verapdf <path of the verapdf command> is needed')
const out = runFolder(args.out, 'pdf-ua')
mkdirSync(out, { recursive: true })

async function exportPdf(browser, file) {
  const abort = new AbortController()
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const work = async () => {
      const open = { url: args.url, signal: abort.signal, timeout: TIMEOUT_MS / 4 }
      const { page, frame } = await openInEditor(context, file, open)
      await waitSettled(frame, { signal: abort.signal })
      const download = page.waitForEvent('download', { timeout: TIMEOUT_MS / 2 })
      download.catch(() => {})
      await frame.locator('.gladoffice-file-menu-trigger').click()
      await frame.getByRole('menuitem', { name: 'Export PDF', exact: true }).click()
      // a document with replaced fonts asks first
      const go = page.getByRole('button', { name: 'Continue', exact: true })
      go.click({ timeout: TIMEOUT_MS / 2 }).catch(() => {})
      const path = join(out, `${basename(file, '.docx')}.pdf`)
      await (await download).saveAs(path)
      return path
    }
    return await withTimeout(work(), TIMEOUT_MS)
  } finally {
    abort.abort()
    await context.close().catch(() => {})
  }
}

const problems = []
const fixture = (name) => fileURLToPath(new URL(`../fixtures/docs/${name}.docx`, import.meta.url))
const given = positionals.length ? positionals.map((path) => resolve(path)) : DOCUMENTS.map(fixture)
const files = given.filter((path) => !path.endsWith('.docx'))
const word = given.filter((path) => path.endsWith('.docx'))
if (word.length) {
  const browser = await chromium.launch()
  for (const file of word)
    try {
      files.push(await exportPdf(browser, file))
      console.log(`exported ${basename(file)}`)
    } catch (error) {
      problems.push(
        `${basename(file)}: ${String(/** @type {Error} */ (error).message).split('\n')[0]}`,
      )
    }
  await browser.close()
}

/** veraPDF ends with 1 when a file breaks a rule, and has its report on stdout all the same. */
const validate = (paths) =>
  promisify(execFile)(resolve(verapdf), ['--flavour', 'ua1', '--format', 'json', ...paths], {
    maxBuffer: 1 << 30,
  }).then(
    ({ stdout }) => stdout,
    (error) => {
      if (!error.stdout) throw error
      return error.stdout
    },
  )

const rules = new Map()
const rows = []
if (files.length) {
  const text = await validate(files)
  writeFileSync(join(out, 'verapdf.json'), text)
  for (const job of JSON.parse(text).report.jobs) {
    const name = basename(job.itemDetails.name)
    const [result] = job.validationResult ?? []
    if (!result?.details) {
      problems.push(`${name}: ${job.taskException?.exceptionMessage ?? 'not checked'}`)
      continue
    }
    const failed = result.details.ruleSummaries.filter((rule) => rule.ruleStatus === 'FAILED')
    const broken = failed.filter((rule) => rule.clause !== MARK_CLAUSE)
    // without XMP metadata (7.1-8) there is no place for the mark, and veraPDF does not ask for it
    const marked =
      broken.length === failed.length &&
      !broken.some((rule) => rule.clause === '7.1' && rule.testNumber === 8)
    rows.push(`| ${name} | ${broken.length} | ${marked ? 'yes' : 'no'} |`)
    if (marked && broken.length) problems.push(`${name}: carries the mark and breaks a rule`)
    for (const rule of broken) {
      const key = `${rule.clause}-${rule.testNumber}`
      const known = rules.get(key) ?? { rule, files: [] }
      known.files.push(`${name} (${rule.failedChecks})`)
      rules.set(key, known)
    }
  }
}
const summary = [
  '# PDF/UA-1, checked with veraPDF',
  '',
  `Not counted: clause ${MARK_CLAUSE}, the mark itself.`,
  '',
  '| File | Rules broken | PDF/UA mark |',
  '| --- | --- | --- |',
  ...rows,
  ...[...rules].flatMap(([key, { rule, files: names }]) => [
    '',
    `## ${key}`,
    '',
    rule.description,
    '',
    `- First: ${rule.checks[0]?.errorMessage ?? ''} (${rule.checks[0]?.context ?? ''})`,
    `- In: ${names.join(', ')}`,
  ]),
  ...(problems.length ? ['', '## Problems', '', ...problems.map((line) => `- ${line}`)] : []),
  '',
].join('\n')
writeFileSync(join(out, 'summary.md'), summary)
console.log(`${summary}\n${out}`)
if (problems.length) process.exitCode = 1
