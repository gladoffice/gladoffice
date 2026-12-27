// SPDX-License-Identifier: Apache-2.0
/**
 * The subtitle files a video's setCaptions ops name (docs/spec/video.md, 10), read before
 * the batch runs: each `file` (.srt or .vtt) becomes the op's `cues`.
 */
import { readDataText } from '../exports/data'
import { readFileSync } from 'node:fs'
import { extname, isAbsolute, resolve } from 'node:path'
import { subtitleRequests } from '@gladoffice/artboard/agent/video-captions'
import { readSubtitles } from '@gladoffice/platform/subtitles'
import { assertAllowed, type PathContext } from '../fs'

/** the largest subtitle file read, bytes */
const MAX_BYTES = 5 * 1024 * 1024

/** a setCaptions op whose file could not be read: the batch is refused naming it */
export class SubtitleSourceError extends Error {
  constructor(
    readonly index: number,
    message: string,
  ) {
    super(message)
  }
}

function readCues(path: string, ctx: PathContext) {
  const local = isAbsolute(path) ? path : resolve(ctx.cwd, path)
  const ext = extname(local).toLowerCase()
  if (ext !== '.srt' && ext !== '.vtt')
    throw new Error(`"${path}" is not a subtitle file (.srt, .vtt)`)
  assertAllowed(local, ctx.env, 'read')
  let bytes: Buffer
  try {
    bytes = readFileSync(local)
  } catch {
    throw new Error(`no subtitle file "${path}"`)
  }
  if (bytes.length > MAX_BYTES) throw new Error(`"${path}" is over 5 MB`)
  const cues = readSubtitles(readDataText(local, bytes))
  if (!cues.length) throw new Error(`no captions found in "${path}"`)
  return cues
}

/** the batch with each setCaptions file read into its cues */
export function readSubtitleFiles(ops: readonly unknown[], ctx: PathContext): unknown[] {
  const out = ops.slice()
  for (const { index, file } of subtitleRequests(ops)) {
    try {
      const { file: _file, ...op } = ops[index] as Record<string, unknown>
      out[index] = { ...op, cues: readCues(file, ctx) }
    } catch (err) {
      throw new SubtitleSourceError(index, err instanceof Error ? err.message : String(err))
    }
  }
  return out
}
