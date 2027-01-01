// SPDX-License-Identifier: Apache-2.0
/**
 * The audio a video's addAudioClip and addPhotos ops name (docs/spec/video.md, 6), read before the batch
 * runs: a local audio file (its length measured for WAV; other formats take the op's
 * duration), a `.gladsound` rendered to WAV, or a music library piece rendered to MP3 by the CLI's synthesizer
 * (`music render`), with its score (video.md, 1, Score snapshot). Built-in sounds need nothing.
 */
import { readFileSync, statSync } from 'node:fs'
import { basename, extname, isAbsolute, resolve } from 'node:path'
import { isWav, readWav } from '@gladoffice/audio-core/wav'
import { soundFileWav } from '@gladoffice/music-core/sound-file'
import { audioRequests } from '@gladoffice/artboard/agent/video-ops'
import type { ResolvedAudio } from '@gladoffice/artboard/agent/op-common'
import type { ArtboardDocument, AudioClip } from '@gladoffice/artboard/types'
import { tempoOf } from '@gladoffice/artboard/video/beats'
import { renderTemplateMusic } from '@gladoffice/artboard/video/template-music'
import { CLIP_MAX_BYTES } from '@gladoffice/artboard/video/model'
import { assertAllowed, type PathContext } from '../fs'
import { storedScore } from '@gladoffice/artboard/video/clips'
import { scoreDataUrl } from '@gladoffice/artboard/media/backgroundMusic'
import { libraryPiece, parseMusic, renderMusic } from './music'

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
  gladsound: 'audio/wav',
}

/** an op whose sound could not be read: the batch is refused naming it */
export class AudioSourceError extends Error {
  constructor(
    readonly index: number,
    readonly op: string,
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
  const file = new Uint8Array(readFileSync(local))
  const bytes = ext === 'gladsound' ? soundFileWav(file) : file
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

/**
 * piece `id` rendered to MP3 with the score it rendered: `score` (the document's stored one,
 * docs/spec/video.md, 1, Score snapshot) when given, else the library's piece as it is now
 */
async function readPiece(
  id: string,
  env: NodeJS.ProcessEnv,
  score?: string,
): Promise<ResolvedAudio> {
  const stored = score && Buffer.from(score.slice(score.indexOf(',') + 1), 'base64').toString()
  const { text, doc, entry } = stored
    ? {
        text: stored,
        doc: parseMusic(stored, `the stored score of ${id}`),
        // the tempo from the catalogue while the library still has the piece
        entry: await libraryPiece(env, id).then(
          (p) => p.entry,
          () => undefined,
        ),
      }
    : await libraryPiece(env, id)
  const { bytes, detail } = await renderMusic(doc, 'mp3', {})
  return {
    src: `data:audio/mpeg;base64,${Buffer.from(bytes).toString('base64')}`,
    name: doc.meta.title || id,
    duration: Math.round(Number(detail.seconds) * 1000),
    // the beat grid's tempo (docs/spec/video.md, 3)
    ...(entry ? tempoOf(entry) : {}),
    score: score ?? scoreDataUrl(text),
  }
}

/**
 * every file and piece the batch's addAudioClip and addPhotos ops name, by `file:<path>` or `piece:<id>`;
 * a piece `doc` already stores renders its stored score
 */
export async function readAudioSources(
  ops: readonly unknown[],
  ctx: PathContext,
  doc?: Pick<ArtboardDocument, 'audio' | 'pages'>,
): Promise<Map<string, ResolvedAudio>> {
  const out = new Map<string, ResolvedAudio>()
  for (const request of audioRequests(ops, doc)) {
    if (out.has(request.key) && !request.heard) continue
    try {
      const sound =
        request.clip ??
        (request.piece !== undefined
          ? await readPiece(request.piece, ctx.env, doc && storedScore(doc, request.piece))
          : readFile(request.file!, ctx))
      const heard =
        request.heard &&
        (await (
          await import('./design-photos')
        ).heardMusic(sound.src, request.file ?? sound.name, ctx.env))
      out.set(request.key, { ...sound, ...heard })
    } catch (err) {
      throw new AudioSourceError(
        request.index,
        request.op,
        err instanceof Error ? err.message : String(err),
      )
    }
  }
  return out
}

/**
 * A video template's library music (docs/spec/video.md, 1, Templates with sound and
 * captions) rendered as `addAudioClip` renders a piece, added to `doc`'s audio; the pieces
 * that could not be rendered are named.
 */
export async function addTemplateMusic(
  doc: ArtboardDocument,
  music: readonly AudioClip[],
  env: NodeJS.ProcessEnv,
): Promise<string[]> {
  if (!music.length) return []
  const { clips } = await renderTemplateMusic(music, (id, score) => readPiece(id, env, score))
  if (clips.length) doc.audio = [...(doc.audio ?? []), ...clips]
  const rendered = new Set(clips.map((c) => c.id))
  return music.filter((c) => !rendered.has(c.id)).map((c) => c.piece ?? c.name)
}
