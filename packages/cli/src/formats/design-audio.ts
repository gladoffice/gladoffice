// SPDX-License-Identifier: Apache-2.0
/**
 * The audio a video's addAudioClip ops name (docs/spec/video.md, 6), read before the batch
 * runs: a local audio file (its length measured for WAV; other formats take the op's
 * duration), or a music library piece rendered to MP3 by the CLI's synthesizer
 * (`music render`), with its score (video.md, 1, Score snapshot). Built-in sounds need nothing.
 */
import { readFileSync, statSync } from 'node:fs'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { isWav, readWav } from '@gladoffice/audio-core/wav'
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
 * every file and piece the batch's addAudioClip ops name, by `file:<path>` or `piece:<id>`;
 * a piece `doc` already stores renders its stored score
 */
export async function readAudioSources(
  ops: readonly unknown[],
  ctx: PathContext,
  doc?: Pick<ArtboardDocument, 'audio' | 'pages'>,
): Promise<Map<string, ResolvedAudio>> {
  const out = new Map<string, ResolvedAudio>()
  for (const request of audioRequests(ops)) {
    if (out.has(request.key)) continue
    try {
      out.set(
        request.key,
        request.piece !== undefined
          ? await readPiece(request.piece, ctx.env, doc && storedScore(doc, request.piece))
          : readFile(request.file!, ctx),
      )
    } catch (err) {
      throw new AudioSourceError(request.index, err instanceof Error ? err.message : String(err))
    }
  }
  return out
}

/** where a template's sound file is: its library's pictures folder (`LoadedTemplate`) */
type SoundFiles = { assetDir: string; checkAsset?: (path: string) => void }

/** a template's sound file, `asset:<file>.mp3` (template-semantics.md, Sound file), as a data URL */
async function readSoundFile(src: string, { assetDir, checkAsset }: SoundFiles): Promise<string> {
  const name = src.slice('asset:'.length)
  if (!src.startsWith('asset:') || !/^[a-z0-9][a-z0-9-]*\.mp3$/.test(name))
    throw new Error(`not a template sound file: ${src}`)
  const path = join(assetDir, name)
  checkAsset?.(path)
  return `data:audio/mpeg;base64,${readFileSync(path).toString('base64')}`
}

/**
 * A video template's library music (docs/spec/video.md, 1, Templates with sound and
 * captions) rendered as `addAudioClip` renders a piece, and its sound file read from
 * `files`, added to `doc`'s audio; the pieces and files that could not be had are named.
 */
export async function addTemplateMusic(
  doc: ArtboardDocument,
  music: readonly AudioClip[],
  env: NodeJS.ProcessEnv,
  files: SoundFiles,
): Promise<string[]> {
  if (!music.length) return []
  const { clips } = await renderTemplateMusic(
    music,
    (id, score) => readPiece(id, env, score),
    (src) => readSoundFile(src, files),
  )
  if (clips.length) doc.audio = [...(doc.audio ?? []), ...clips]
  const rendered = new Set(clips.map((c) => c.id))
  return music
    .filter((c) => !rendered.has(c.id))
    .map((c) => c.piece || c.src.replace(/^asset:/, ''))
}
