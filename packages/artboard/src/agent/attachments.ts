// SPDX-License-Identifier: Apache-2.0
/**
 * The user's own files in a `design_apply` batch (docs/spec/agent-editors.md, The user's
 * files): every `src` that is `attachment:<index>` is read through the shell before the
 * batch runs and put in as the CLI puts in a local file (`inlinePictureSources`): a
 * picture checked by its bytes and decoded, a video or a sound read from its container
 * (an audio element; in a video, sound goes on a lane: `attachedSound` for addAudioClip,
 * and design-ops refuses an audio element there).
 */
import type { AgentHostPort } from '@gladoffice/platform'
import {
  attachmentPicture,
  isAttachmentReference,
  PICTURE_ATTACHMENTS,
  readRunAttachment,
} from '@gladoffice/platform/agent-attachment'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import { t } from '../i18n'
import { MEDIA_TYPES } from '../media/media'
import { probeMedia } from '../media/probe'
import type { ArtboardDocument } from '../types'
import { forEachElement } from '../utils/pages'
import type { ResolvedAudio } from './op-common'

/** the run and the shell's reader the files come from */
export interface AttachedFiles {
  run: {
    readonly id: string
    readonly attachmentIds: readonly string[]
    readonly signal: AbortSignal
  }
  read: AgentHostPort['readAttachment']
}

const extension = (name: string) => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
const SOUNDS = Object.keys(MEDIA_TYPES).filter((ext) => MEDIA_TYPES[ext]!.kind === 'audio')
const MEDIA = Object.keys(MEDIA_TYPES)

/** a source with the length of the clip it holds, ms, where it has one */
interface Source {
  src: string
  duration?: number
}

/**
 * A sound or video file as a source with its length, read from its container by the
 * export's own reader (media/probe.ts): a sound must hold a sound track of known length, a
 * video a picture track; anything else is refused, never added as a silent or blank clip.
 */
async function mediaSource(
  file: { name: string; bytes: Uint8Array },
  type: { kind: 'video' | 'audio'; mime: string },
): Promise<Source> {
  const src = bytesToDataUrl(file.bytes, type.mime)
  const probe = await probeMedia(src)
  const readable =
    type.kind === 'audio' ? probe?.audio && probe.duration : probe?.width && probe.height
  if (!probe || !readable)
    throw new AgentSurfaceError(
      'invalid',
      `${JSON.stringify(file.name)} is not a ${type.kind === 'audio' ? 'sound' : 'video'} file this reads`,
    )
  return { src, ...(probe.duration ? { duration: probe.duration } : {}) }
}

/** the file `reference` names as a `src` */
async function sourceOf(files: AttachedFiles, reference: string): Promise<Source> {
  const file = await readRunAttachment(files.read, files.run, reference, [
    ...PICTURE_ATTACHMENTS,
    ...MEDIA,
  ])
  const type = MEDIA_TYPES[extension(file.name)]
  return type ? mediaSource(file, type) : { src: (await attachmentPicture(file)).src }
}

/**
 * The batch with each attached `src` put in, and the lengths of the clips it read (by
 * source); a failure naming the first op whose file could not be used, or `stopped`.
 */
export async function inlineAttachments(
  ops: readonly unknown[],
  files: AttachedFiles,
): Promise<{ ops: unknown[]; lengths: Map<string, number> } | { failure: OpFailure } | 'stopped'> {
  const read = new Map<string, Source>()
  const lengths = new Map<string, number>()
  const visit = async (value: unknown): Promise<unknown> => {
    if (Array.isArray(value)) {
      const out: unknown[] = []
      for (const item of value) out.push(await visit(item))
      return out
    }
    if (!value || typeof value !== 'object') return value
    const out: Record<string, unknown> = {}
    for (const [key, v] of Object.entries(value)) {
      if (key !== 'src' || !isAttachmentReference(v)) {
        out[key] = await visit(v)
        continue
      }
      const reference = v as string
      let source = read.get(reference)
      if (!source) {
        source = await sourceOf(files, reference)
        read.set(reference, source)
      }
      if (source.duration) lengths.set(source.src, source.duration)
      out[key] = source.src
    }
    return out
  }
  const result: unknown[] = []
  for (const [index, op] of ops.entries()) {
    try {
      // Bulk create's column names and cell values are literal text, including a column named src.
      result.push((op as { op?: unknown } | null)?.op === 'bulkCreate' ? op : await visit(op))
    } catch (error) {
      if (files.run.signal.aborted) return 'stopped'
      return {
        failure: {
          index,
          op: String((op as { op?: unknown } | null)?.op ?? '?'),
          error:
            error instanceof AgentSurfaceError
              ? error.message
              : 'the attached file could not be read',
          reason: 'op_rejected',
        },
      }
    }
    if (files.run.signal.aborted) return 'stopped'
  }
  return { ops: result, lengths }
}

/** each video or audio element the batch made from an attached file, given its file's length (in place) */
export function giveLengths(doc: ArtboardDocument, lengths: ReadonlyMap<string, number>): void {
  if (!lengths.size) return
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type === 'media' && !el.duration && lengths.has(el.src))
        el.duration = lengths.get(el.src)
    })
}

/** an attached sound for a video's addAudioClip `file` (video-host.ts) */
export async function attachedSound(
  files: AttachedFiles,
  reference: string,
): Promise<ResolvedAudio> {
  const file = await readRunAttachment(files.read, files.run, reference, SOUNDS)
  const source = await mediaSource(file, MEDIA_TYPES[extension(file.name)]!)
  return { ...source, name: file.name.replace(/\.[^.]+$/, '').slice(0, 200) || 'Audio' }
}

/** `sound_search`: the sounds' list and measures load with the first search */
export async function searchSounds(input: Record<string, unknown>) {
  const { findSounds } = await import('@gladoffice/music-core/sfx-find')
  return {
    output: await findSounds(String(input.query ?? ''), Number(input.limit) || undefined),
    summary: t('Sound library'),
  }
}
