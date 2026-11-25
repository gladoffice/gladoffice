// SPDX-License-Identifier: Apache-2.0
/**
 * The reference side of the Docs fidelity harness (tools/docs-fidelity/README.md): LibreOffice
 * converts the .docx to a PDF, poppler turns its pages into PNGs and lists its words.
 * Every child runs in its own process group, so a timeout or an abort kills soffice.bin
 * with it, and soffice runs without network (`unshare -rn`) when the box allows it:
 * the corpus files are untrusted and may link pictures on other servers. It also runs with the
 * harness's fontconfig file (fonts.mjs), so that Calibri, Aptos and Cambria are drawn in the
 * faces the editor draws them in.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fontEnv, pdfFontNames } from './fonts.mjs'
import { parseBbox } from './score.mjs'

/**
 * Runs a command and collects its output. `signal` and `timeout` (ms) kill the whole
 * process group; the result says so in `killed`.
 */
export function run(command, args, { timeout = 0, signal, encoding = 'utf8', env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: env ?? process.env,
    })
    const out = []
    const err = []
    let killed = false
    const kill = () => {
      killed = true
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        // gone already
      }
    }
    const timer = timeout > 0 ? setTimeout(kill, timeout) : null
    if (signal?.aborted) kill()
    signal?.addEventListener('abort', kill, { once: true })
    child.stdout.on('data', (chunk) => out.push(chunk))
    child.stderr.on('data', (chunk) => err.push(chunk))
    const done = (code, error) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', kill)
      const stdout = Buffer.concat(out)
      resolve({
        code: error ? -1 : code,
        killed,
        stdout: encoding === 'buffer' ? stdout : stdout.toString(encoding),
        stderr: Buffer.concat(err).toString('utf8').slice(0, 4000),
        error,
      })
    }
    child.on('error', (error) => done(-1, error))
    child.on('close', (code) => done(code))
  })
}

let noNetwork
/** `unshare -rn` when it works here, else nothing (soffice then runs with the network). */
export function networkLessPrefix() {
  noNetwork ??= spawnSync('unshare', ['-rn', 'true'], { stdio: 'ignore' }).status === 0
  return noNetwork ? ['unshare', '-rn'] : []
}

/** Pages of a PDF, and the first page's size in points, from `pdfinfo`. */
export async function pdfPages(pdf, signal) {
  const r = await run('pdfinfo', [pdf], { timeout: 30_000, signal })
  const pages = /^Pages:\s+(\d+)/m.exec(r.stdout)
  if (!pages) throw new Error(`pdfinfo: ${r.stderr.trim().split('\n')[0] || 'no page count'}`)
  return Number(pages[1])
}

/**
 * A file converted with LibreOffice into `outDir`, using the profile folder `profile` (kept
 * between files of one worker: a cold profile costs a few seconds) and, for `fontconfig`, the
 * fontconfig file that gives soffice the editor's fonts (fonts.mjs). `target` is soffice's
 * `--convert-to` value (`pdf`, or `csv:Text - txt - csv (StarCalc):…`), `extension` what it
 * writes. Resolves with the files written (a CSV export writes one per sheet) and soffice's
 * own output, which names them.
 */
export async function convertTo(
  input,
  outDir,
  { target, extension, profile, timeout, signal, fontconfig },
) {
  mkdirSync(outDir, { recursive: true })
  const prefix = networkLessPrefix()
  const args = [
    ...prefix.slice(1),
    ...(prefix.length ? ['soffice'] : []),
    '--headless',
    '--norestore',
    '--nolockcheck',
    '--nologo',
    `-env:UserInstallation=${pathToFileURL(profile).href}`,
    '--convert-to',
    target,
    '--outdir',
    outDir,
    input,
  ]
  const r = await run(prefix[0] ?? 'soffice', args, {
    timeout,
    signal,
    env: fontconfig ? fontEnv(fontconfig) : undefined,
  })
  const names = readdirSync(outDir).filter((name) => name.toLowerCase().endsWith(`.${extension}`))
  if (r.killed) throw new Error(`soffice killed after ${timeout} ms`)
  if (!names.length)
    throw new Error(
      `soffice made no ${extension.toUpperCase()} (exit ${r.code}): ${r.stderr.trim().split('\n').pop() ?? ''}`,
    )
  return { files: names.map((name) => join(outDir, name)), output: `${r.stdout}\n${r.stderr}` }
}

/** docx → PDF with LibreOffice into `outDir` (options as `convertTo`'s); resolves with the PDF's path. */
export async function convertToPdf(docx, outDir, options) {
  const { files } = await convertTo(docx, outDir, { ...options, target: 'pdf', extension: 'pdf' })
  return files[0]
}

/** The fonts a PDF embeds (`pdffonts`), each once: what the reference was really drawn in. */
export async function pdfFonts(pdf, signal) {
  const r = await run('pdffonts', [pdf], { timeout: 30_000, signal })
  if (r.code !== 0) throw new Error(`pdffonts failed: ${r.stderr.trim().split('\n')[0]}`)
  return pdfFontNames(r.stdout)
}

/** PNGs of the first `last` pages at `dpi`, in page order. */
export async function renderPages(pdf, outDir, { dpi, last, signal }) {
  mkdirSync(outDir, { recursive: true })
  const r = await run(
    'pdftoppm',
    ['-png', '-r', String(dpi), '-f', '1', '-l', String(last), pdf, join(outDir, 'lo')],
    {
      timeout: 120_000,
      signal,
    },
  )
  if (r.code !== 0) throw new Error(`pdftoppm failed: ${r.stderr.trim().split('\n')[0]}`)
  return readdirSync(outDir)
    .filter((name) => /^lo-\d+\.png$/.test(name))
    .sort((a, b) => Number(/\d+/.exec(a)[0]) - Number(/\d+/.exec(b)[0]))
    .map((name) => join(outDir, name))
}

/** The words of the first `last` pages: `[{ width, height, words: [{ t, x, y }] }]` in pixels at `dpi`. */
export async function pdfWords(pdf, { dpi, last, signal }) {
  const r = await run(
    'pdftotext',
    ['-bbox', '-f', '1', '-l', String(last), '-enc', 'UTF-8', pdf, '-'],
    {
      timeout: 120_000,
      signal,
    },
  )
  if (r.code !== 0) throw new Error(`pdftotext failed: ${r.stderr.trim().split('\n')[0]}`)
  return parseBbox(r.stdout, dpi)
}
