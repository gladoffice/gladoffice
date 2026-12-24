// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, join } from 'node:path'
import { runCli } from '../cli'
import { absolutePath, hasWritten, realizedPath } from '../fs'
import { jsonError, type JsonError, type JsonOk, type Warning } from '../result'
import type { FileStore } from './files'
import type { InlineFile } from './tools'

export type McpMode = 'stdio' | 'http'

export interface McpContext {
  cwd: string
  env: NodeJS.ProcessEnv
  /** diagnostics; the MCP transport owns stdout, so these go to stderr */
  log: (message: string) => void
  /** where inline parameters land as files for the duration of one call */
  scratchDir: string
  /** stdio: the client shares this file system; http: the client is remote and files travel as URLs and result content */
  mode: McpMode
  /** http mode: uploads and the outputs handed back to the client */
  files?: FileStore
  /** http mode: the URL the client reached this server at, used to build download links */
  baseUrl?: string
  /** one call's progress, as notifications to a client that sent a progress token */
  progress?: (unit: string, done: number, total: number) => void
  /** one call's: aborted when the client gives the call up */
  signal?: AbortSignal
}

type Progress = NonNullable<McpContext['progress']>

/** A call's progress at most once a second, its last step always (docs/spec/agent-connector.md, Progress). */
export function throttled(progress: Progress, every = 1000, now = Date.now): Progress {
  let last = -Infinity
  return (unit, done, total) => {
    if (done < total && now() - last < every) return
    last = now()
    progress(unit, done, total)
  }
}

export type Outcome = { ok: JsonOk; error?: undefined } | { ok?: undefined; error: JsonError }

export function createContext(base: {
  cwd: string
  env: NodeJS.ProcessEnv
  log: (m: string) => void
  mode?: McpMode
  files?: FileStore
  baseUrl?: string
  scratchDir?: string
}): McpContext {
  const scratchDir =
    base.scratchDir ??
    join(tmpdir(), `gladoffice-mcp-${process.pid}-${randomBytes(4).toString('hex')}`)
  mkdirSync(scratchDir, { recursive: true })
  return {
    ...base,
    mode: base.mode ?? 'stdio',
    env: allowScratch(base.env, scratchDir),
    scratchDir,
  }
}

export function disposeContext(ctx: McpContext): void {
  rmSync(ctx.scratchDir, { recursive: true, force: true })
}

/** GLADOFFICE_ALLOWED_ROOTS stays in force for the caller's paths; the server's own scratch dir is added so inline ops can be read. */
function allowScratch(env: NodeJS.ProcessEnv, scratchDir: string): NodeJS.ProcessEnv {
  const roots = env.GLADOFFICE_ALLOWED_ROOTS
  if (roots === undefined || roots.trim() === '') return env
  return { ...env, GLADOFFICE_ALLOWED_ROOTS: `${roots}${delimiter}${scratchDir}` }
}

/** One command, as `gladoffice <argv> --json` would run it, with the JSON envelope parsed back. */
export async function runJson(argv: string[], ctx: McpContext): Promise<Outcome> {
  const out: string[] = []
  await runCli([...argv, '--json'], {
    mcp: true,
    cwd: ctx.cwd,
    env: ctx.env,
    io: { stdout: (t) => out.push(t), stderr: (t) => ctx.log(t) },
    onProgress: ctx.progress ?? ((unit, done, total) => ctx.log(`${unit} ${done}/${total}`)),
  })
  const text = out.join('\n')
  let parsed: JsonOk | JsonError
  try {
    parsed = JSON.parse(text) as JsonOk | JsonError
  } catch {
    return {
      error: jsonError(
        argv[0] ?? null,
        'conversion_failed',
        `gladoffice printed no JSON: ${text.slice(0, 200)}`,
      ),
    }
  }
  return parsed.status === 'error' ? { error: parsed } : { ok: parsed }
}

/** by real path: the last call that writes the file, and how many wrote it since one waits */
const queues = new Map<string, { last: Promise<unknown>; edits: number }>()

/**
 * `run` once every earlier call that writes the file at `path` has ended, so that parallel
 * edits of one file each start from what the one before wrote. The block, row and slide
 * numbers of a call that waited may be from before that edit, which only its sender can tell.
 */
export async function inTurn(
  path: string,
  ctx: McpContext,
  run: () => Promise<Outcome>,
): Promise<Outcome> {
  const key = realizedPath(absolutePath(path, ctx))
  const queue = queues.get(key) ?? { last: Promise.resolve(), edits: 0 }
  queues.set(key, queue)
  const { edits } = queue
  const take = async () => {
    // the client may send a call it gave up again: run here too, it would edit twice
    ctx.signal?.throwIfAborted()
    const edited = queue.edits !== edits
    const outcome = await run()
    if (hasWritten()) queue.edits++
    if (edited && outcome.ok) (outcome.ok.warnings ??= []).push(editedMeanwhile(basename(key)))
    return outcome
  }
  const turn = queue.last.then(take, take)
  queue.last = turn
  try {
    return await turn
  } finally {
    if (queue.last === turn) queues.delete(key)
  }
}

const editedMeanwhile = (name: string): Warning => ({
  code: 'edited_meanwhile',
  message: `another call edited ${name} while this one waited: block, row, column, slide or page numbers read before that edit may name something else now`,
  suggestion:
    'read the file again and check that this edit is where it was meant; send edits that go by number in one batch, or one call after the other',
})

/** The warning codes of the server itself (docs/spec/agent-connector.md, Op names and compatibility). */
export const MCP_WARNING_CODES = ['edited_meanwhile'] as const

/** Runs `argv` with every inline file written to the scratch dir and passed as `--<option> <path>`; the files are removed afterwards. */
export async function runWithInline(
  argv: string[],
  inline: InlineFile[],
  ctx: McpContext,
): Promise<Outcome> {
  const paths: string[] = []
  const full = [...argv]
  for (const f of inline) {
    const id = randomBytes(4).toString('hex')
    // a named file sits in its own folder so its name stays what the command sees
    const dir = f.stem ? join(ctx.scratchDir, id) : ctx.scratchDir
    if (f.stem) mkdirSync(dir, { recursive: true })
    const path = join(dir, f.stem ? `${f.stem}${f.ext}` : `${f.option}-${id}${f.ext}`)
    writeFileSync(path, f.text)
    paths.push(f.stem ? dir : path)
    full.push(`--${f.option}`, path)
  }
  try {
    return await runJson(full, ctx)
  } finally {
    for (const p of paths) rmSync(p, { force: true, recursive: true })
  }
}

interface ImageBlock {
  type: 'image'
  data: string
  mimeType: 'image/png' | 'image/webp' | 'image/jpeg' | 'image/gif'
}

const MAX_IMAGES = 12
const MAX_IMAGE_BYTES = 6 * 1024 * 1024

/** The type of a WebP, JPEG or GIF file; undefined for a PNG and anything else. */
function otherImageType(bytes: Buffer): Exclude<ImageBlock['mimeType'], 'image/png'> | undefined {
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (bytes.toString('latin1', 0, 3) === 'GIF') return 'image/gif'
  return undefined
}

/**
 * The rendered PNGs (and picture previews) a result lists (`detail.files[].path` and
 * `detail.previews[].path`), as image content within a size budget.
 * `detail.files` also carries plain page-file names for deck-spec directory
 * builds, so only object entries with a path count.
 */
export async function imageBlocks(
  ok: JsonOk,
): Promise<{ images: ImageBlock[]; omitted: number; scaled: number }> {
  // a contact sheet stands for its pages: they stay on disk (detail.files)
  const grid = ok.detail?.grid as { path?: unknown } | undefined
  const files = (
    typeof grid?.path === 'string'
      ? [grid]
      : [
          ...((ok.detail?.files as unknown[] | undefined) ?? []),
          ...((ok.detail?.previews as unknown[] | undefined) ?? []),
        ]
  ).filter((f): f is { path: string } => {
    return !!f && typeof f === 'object' && typeof (f as { path?: unknown }).path === 'string'
  })
  const images: ImageBlock[] = []
  if (!files.length) return { images, omitted: 0, scaled: 0 }
  // pictures go inline at most as large as the app's own render tool sends them
  const { compactPng } = await import('../formats/png')
  let bytes = 0
  let omitted = 0
  let scaled = 0
  for (const f of files) {
    if (!f.path) continue
    if (images.length >= MAX_IMAGES) {
      omitted++
      continue
    }
    const file = readFileSync(f.path)
    // a library picture's preview is WebP or JPEG: sent as it is (they are small)
    const other = otherImageType(file)
    const compact = other ? { png: file, scaled: false } : compactPng(file)
    if (bytes + compact.png.byteLength > MAX_IMAGE_BYTES) {
      omitted++
      continue
    }
    if (compact.scaled) scaled++
    bytes += compact.png.byteLength
    images.push({
      type: 'image',
      data: compact.png.toString('base64'),
      mimeType: other ?? 'image/png',
    })
  }
  return { images, omitted, scaled }
}
