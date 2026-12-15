// SPDX-License-Identifier: MIT
/**
 * A template drawn at chosen moments (AUTHORING.md, Frames at a moment): through the CLI's
 * own path, so the frames are the video export's (element times, motion, burned-in
 * captions) and nothing is drawn twice: `gladoffice design create --template` makes the
 * document, `gladoffice render --time` draws each frame. `tools/render.mjs --time` runs it.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
/** the CLI's launcher in this checkout (it builds the CLI when its sources changed) */
export const CLI = join(here, '..', '..', '..', 'cli', 'bin', 'gladoffice')

/** `--time`'s moments: whole ms, 0 or more, comma-separated, each once, in order */
export function parseTimes(raw) {
  const times = String(raw)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map(Number)
  if (!times.length || times.some((t) => !Number.isInteger(t) || t < 0))
    throw new Error(`--time takes whole ms, 0 or more, comma-separated, not "${raw}"`)
  return [...new Set(times)].sort((a, b) => a - b)
}

/** the frame's file name: `t<ms>.png`, or `p<n>-t<ms>.png` on scene `n`'s clock */
export const frameName = (time, page) => `${page ? `p${page}-` : ''}t${time}.png`

/**
 * The CLI calls that draw `template` (a library id or a template .json path) at `times`:
 * the document into `work`, then a frame a moment into it (`page`: 1-based, on that
 * scene's clock; absent: on the video's).
 */
export function renderCalls({ template, work, times, page }) {
  const glad = join(work, 'frame.glad')
  return [
    ['design', 'create', '--template', template, '--out', glad, '--force', '--json'],
    ...times.map((time) => [
      'render',
      glad,
      '--time',
      String(time),
      // the CLI counts a .glad's pages from 0
      ...(page === undefined ? [] : ['--page', String(page - 1)]),
      '--out',
      work,
      '--json',
    ]),
  ]
}

/**
 * Draws `template` at `times` into `out` (made when missing); returns the files written.
 * `env` reaches the CLI (`CHROME_PATH` names the browser it draws in).
 */
export function renderAtTime({ template, out, times, page, env = process.env }) {
  const work = mkdtempSync(join(tmpdir(), 'gladoffice-render-at-'))
  try {
    mkdirSync(out, { recursive: true })
    const files = []
    for (const args of renderCalls({ template, work, times, page })) {
      const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })
      if (r.status !== 0) {
        let message = (r.stderr || r.stdout || '').trim()
        try {
          const reply = JSON.parse(r.stdout)
          message = [reply.message, reply.suggestion].filter(Boolean).join(': ') || message
        } catch {
          // not JSON: the output as it is
        }
        throw new Error(`gladoffice ${args.slice(0, 2).join(' ')}: ${message}`)
      }
      if (args[0] !== 'render') continue
      const time = Number(args[args.indexOf('--time') + 1])
      const drawn = join(work, `frame-t${time}.png`)
      if (!existsSync(drawn)) throw new Error(`gladoffice render wrote no frame at ${time} ms`)
      const file = join(out, frameName(time, page))
      // copied: the work folder may be on another file system
      copyFileSync(drawn, file)
      files.push(file)
    }
    return files
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
