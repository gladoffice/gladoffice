// SPDX-License-Identifier: Apache-2.0
/**
 * The audio a video's addAudioClip ops name (docs/spec/video.md, 6), read before the batch
 * runs: a local audio file (its length measured for WAV; other formats take the op's
 * duration), or a music library piece rendered to MP3 by the CLI's synthesizer
 * (`music render`). Built-in sounds need nothing.
 */
import { readFileSync, statSync } from 'node:fs'
import { basename, extname, isAbsolute, resolve } from 'node:path'
import { isWav, readWav } from '../../../audio-core/src/wav'
import { audioRequests } from '../../../artboard/src/agent/video-ops'
import type { ResolvedAudio } from '../../../artboard/src/agent/op-common'
import type { ArtboardDocument, AudioClip } from '../../../artboard/src/types'
import { tempoOf } from '../../../artboard/src/video/beats'
import { renderTemplateMusic } from '../../../artboard/src/video/template-music'
import { CLIP_MAX_BYTES } from '../../../artboard/src/video/model'
import { assertAllowed, type PathContext } from '../fs'
import { libraryPiece, renderMusic } from './music'

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  webm: 'audio/webm',
}

/** an addAudioClip op whose source could not be read: the batch is refused naming it */
export class AudioSourceError extends Error {
  constructor(
    readonly index: number,
    message: string,
  ) {
    super(message)
  }
}

function readFile(path: string, ctx: PathContext): ResolvedAudio {
  const local = isAbsolute(path) ? path : resolve(ctx.cwd, path)
  const ext = extname(local).slice(1).toLowerCase()
  const mime = MIME[ext]
  if (!mime) throw new Error(`"${path}" is not an audio file (${Object.keys(MIME).join(', ')})`)
  assertAllowed(local, ctx.env, 'read')
  let size: number
  try {
    size = statSync(local).size
  } catch {
    throw new Error(`no audio file "${path}"`)
  }
  if (size > CLIP_MAX_BYTES) throw new Error(`"${path}" is over 50 MB`)
  const bytes = new Uint8Array(readFileSync(local))
  let duration: number | undefined
  if (isWav(bytes)) {
    const wav = readWav(bytes)
    duration = Math.round(((wav.channels[0]?.length ?? 0) / wav.sampleRate) * 1000)
  }
  return {
    src: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`,
    name: basename(local, extname(local)),
    ...(duration !== undefined ? { duration } : {}),
  }
}

async function readPiece(id: string, env: NodeJS.ProcessEnv): Promise<ResolvedAudio> {
  const { doc, entry } = await libraryPiece(env, id)
  const { bytes, detail } = await renderMusic(doc, 'mp3', {})
  return {
    src: `data:audio/mpeg;base64,${Buffer.from(bytes).toString('base64')}`,
    name: doc.meta.title || id,
    duration: Math.round(Number(detail.seconds) * 1000),
    // the beat grid's tempo (docs/spec/video.md, 3)
    ...tempoOf(entry),
  }
}

/** every file and piece the batch's addAudioClip ops name, by `file:<path>` or `piece:<id>` */
export async function readAudioSources(
  ops: readonly unknown[],
  ctx: PathContext,
): Promise<Map<string, ResolvedAudio>> {
  const out = new Map<string, ResolvedAudio>()
  for (const request of audioRequests(ops)) {
    if (out.has(request.key)) continue
    try {
      out.set(
        request.key,
        request.piece !== undefined
          ? await readPiece(request.piece, ctx.env)
          : readFile(request.file!, ctx),
      )
    } catch (err) {
      throw new AudioSourceError(request.index, err instanceof Error ? err.message : String(err))
    }
  }
  return out
}

/**
 * A video template's library music (docs/spec/video.md, 1, Templates with sound and
 * captions) rendered as `addAudioClip` renders a piece and added to `doc`'s audio; the
 * pieces that could not be rendered are named.
 */
export async function addTemplateMusic(
  doc: ArtboardDocument,
  music: readonly AudioClip[],
  env: NodeJS.ProcessEnv,
): Promise<string[]> {
  if (!music.length) return []
  const { clips } = await renderTemplateMusic(music, (id) => readPiece(id, env))
  if (clips.length) doc.audio = [...(doc.audio ?? []), ...clips]
  const rendered = new Set(clips.map((c) => c.id))
  return music.filter((c) => !rendered.has(c.id)).map((c) => c.piece!)
}
