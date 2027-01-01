// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { fieldsOf } from '../commands/everyday'
import { jsonError, type JsonOk } from '../result'
import { fetchToFile, isHttpUrl, mimeOf, safeName } from './files'
import type { McpContext, Outcome } from './run'
import { PATH_KEYS, takesPath, type ResolvedTool } from './tools'

/**
 * What changes when the client is on another machine (http mode): URL inputs
 * are fetched onto this side first, a missing `out` lands in the session
 * scratch directory, and every file a tool wrote is handed back as a download
 * URL plus, when small, the bytes themselves.
 */

const INLINE_MAX_BYTES = 2 * 1024 * 1024

export async function materializeInputs(
  tool: ResolvedTool,
  args: Record<string, unknown>,
  ctx: McpContext,
): Promise<void> {
  const keys = [
    ...(tool.positionals ?? []).filter((p) => PATH_KEYS.has(p.key)).map((p) => p.key),
    ...tool.params.filter(takesPath).map((p) => p.key),
  ]
  const local = async (value: unknown): Promise<unknown> =>
    isHttpUrl(value)
      ? (ctx.files?.resolveOwnUrl(value) ?? (await fetchToFile(value, ctx.scratchDir)))
      : value
  for (const key of keys) {
    const value = args[key]
    if (value === undefined) continue
    // convert's files: each URL of the list
    args[key] = Array.isArray(value) ? await Promise.all(value.map(local)) : await local(value)
  }
  // qr_read's picture is a field of `input`; nothing is fetched for a call that will be refused
  const input = args.input as { file?: unknown } | undefined
  const fields = tool.name === 'everyday' && fieldsOf(args.name)
  if (
    fields &&
    input?.file !== undefined &&
    Object.keys(input).every((key) => fields.includes(key))
  )
    args.input = { ...input, file: await local(input.file) }
}

/** A remote client has no useful path to give; outputs go to the scratch dir and come back in the result. */
export function defaultOut(
  tool: ResolvedTool,
  args: Record<string, unknown>,
  ctx: McpContext,
): void {
  if (!tool.params.some((p) => p.key === 'out')) return
  if (args.out !== undefined && args.out !== null && args.out !== '') return
  const id = randomBytes(4).toString('hex')
  if (tool.command === 'render') {
    args.out = join(ctx.scratchDir, `render-${id}`)
    return
  }
  // music_render, audio_render: the format comes from out's extension
  if (tool.verb === 'render') {
    args.out = join(
      ctx.scratchDir,
      `render-${id}.${typeof args.format === 'string' ? args.format : 'wav'}`,
    )
    return
  }
  const name = CREATED[tool.name]?.(args)
  if (name !== undefined) {
    args.out = join(ctx.scratchDir, `out-${id}`, safeName(name, 'document'))
    return
  }
  if (tool.command !== 'create') return
  const type = tool.fixed?.[tool.fixed.indexOf('--type') + 1] ?? 'docx'
  const from = typeof args.from === 'string' ? basename(args.from, extname(args.from)) : ''
  args.out = join(ctx.scratchDir, `out-${id}`, `${from || 'document'}.${type}`)
}

/** the file name a creating tool writes when a remote client gives no out */
const CREATED: Record<string, (args: Record<string, unknown>) => string | undefined> = {
  everyday: (args) => (args.name === 'qr_make' ? 'qr.svg' : undefined),
  design_create: () => 'design.glad',
  svg_create: () => 'drawing.svg',
  music_create: () => 'song.gladmusic',
  music_library_open: (args) => `${String(args.id ?? 'piece')}.gladmusic`,
  model3d_create: () => 'scene.glb',
  tts: () => 'speech.wav',
  audio_pack: (args) => `${basename(String(args.folder ?? 'project'), '.gladaudio')}.gladaudio`,
  // the merged copy keeps the template's name and type
  merge: (args) => basename(String(args.file ?? 'merged.docx')),
}

export function urlErrorOutcome(tool: ResolvedTool, err: unknown): Outcome {
  return {
    error: jsonError(
      tool.name,
      'file_not_found',
      err instanceof Error ? err.message : String(err),
      {
        suggestion: 'upload the file with POST /files and pass the URL it returns',
      },
    ),
  }
}

/**
 * Adds `output_url` (and a `url` per `detail.files` / `detail.previews` / `detail.outputs`
 * entry, or `detail.file_urls` for a list of bare paths)
 * to the envelope and returns the content blocks that carry the output file:
 * the bytes as an embedded resource when small, a resource_link otherwise. Only a file
 * the request wrote (`written`, fs.ts withWrites) gets a link: a planned path, an input
 * or a file that merely exists at a listed name never does.
 */
export function attachOutputs(
  ok: JsonOk,
  ctx: McpContext,
  written: ReadonlySet<string>,
): CallToolResult['content'] {
  const files = ctx.files
  const base = ctx.baseUrl
  if (!files || !base) return []
  const content: CallToolResult['content'] = []
  const isWritten = (path: unknown): path is string =>
    typeof path === 'string' && written.has(path) && isFile(path)
  const urlOf = (path: unknown) =>
    isWritten(path) ? files.urlFor(files.expose(path), base) : undefined
  // every file a tool wrote beside its output: `{path}` entries get their `url`; a list of
  // bare paths (convert's page pictures) gets `file_urls` in the same order
  // `files` is a count in some results (an archive's listing): only a list names files
  const list = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : [])
  const fileList = list(ok.detail?.files)
  if (fileList.length && fileList.every((f) => typeof f === 'string'))
    ok.detail!.file_urls = fileList.map(urlOf)
  const listed = [...fileList, ...list(ok.detail?.previews), ...list(ok.detail?.outputs)].filter(
    (f): f is { path?: string; url?: string } => !!f && typeof f === 'object',
  )
  for (const f of listed) {
    const url = urlOf(f.path)
    if (url) f.url = url
  }
  // the captions beside a video (convert --srt)
  const srt = urlOf(ok.detail?.srt)
  if (srt) ok.detail!.srt_url = srt
  const out = ok.output_path
  if (!isWritten(out)) return content
  const stored = files.expose(out)
  const url = files.urlFor(stored, base)
  ;(ok as JsonOk & { output_url: string }).output_url = url
  const size = statSync(out).size
  const mimeType = mimeOf(out)
  if (size <= INLINE_MAX_BYTES) {
    content.push({
      type: 'resource',
      resource: { uri: url, mimeType, blob: readFileSync(out).toString('base64') },
    })
  } else {
    content.push({ type: 'resource_link', uri: url, name: stored.name, mimeType })
  }
  return content
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile()
}
