// SPDX-License-Identifier: Apache-2.0
// The one destination of every audio and music write (docs/format/gladaudio.md, One save
// rule): apply, render, each `render --labels` part and music render.
import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { soundKind } from '@gladoffice/audio-core/sound-write'
import {
  absolutePath,
  insideRoots,
  MISSING,
  outsideRoots,
  realizedPath,
  resolveOutput,
  type OutputOptions,
  type PathContext,
} from './fs'
import { head, packageForm } from './sniff'
import { CliError, EXIT } from './result'

/**
 * The kind of file a write makes: a project in its folder or ZIP form, a sound file by its
 * format family (an Opus is an Ogg, an M4A an MP4), or a score's PDF or picture
 */
export type WrittenKind =
  | 'project-folder'
  | 'project-zip'
  | 'wav'
  | 'flac'
  | 'mp3'
  | 'ogg'
  | 'm4a'
  | 'pdf'
  | 'svg'
  | 'png'
  /** a sound file of no family here, written only as itself, in place */
  | 'other'

/** a sound format's or extension's family, or undefined for no sound format */
export function soundFamily(format: string): WrittenKind | undefined {
  const f = format.toLowerCase()
  if (f === 'opus' || f === 'ogg' || f === 'oga') return 'ogg'
  if (f === 'm4a' || f === 'mp4') return 'm4a'
  return f === 'wav' || f === 'flac' || f === 'mp3' ? f : undefined
}

/**
 * What an existing destination is, sniffed from its bytes or its folder, never from its
 * name; undefined for an empty file or folder, which any write may replace
 */
function existingKind(path: string): string | undefined {
  if (statSync(path).isDirectory()) {
    if (packageForm(path, 'gladaudio') === 'folder') return 'project-folder'
    return readdirSync(path).length ? 'folder' : undefined
  }
  const bytes = head(path, 1 << 20)
  if (!bytes.length) return undefined
  if (packageForm(path, 'gladaudio') === 'zip') return 'project-zip'
  const text = bytes.subarray(0, 512).toString('latin1')
  if (text.startsWith('PK\x03\x04')) return 'zip'
  if (text.startsWith('%PDF-')) return 'pdf'
  if (text.startsWith('\x89PNG')) return 'png'
  if (/^\s*</.test(text) && bytes.toString('utf8').includes('<svg')) return 'svg'
  return soundKind(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length)) ?? 'other'
}

const KIND_NAMES: Record<string, string> = {
  'project-folder': 'a folder project',
  'project-zip': 'a .gladaudio project',
  folder: 'a folder',
  zip: 'a ZIP package',
  other: 'a file of another kind',
}
const kindName = (kind: string) => KIND_NAMES[kind] ?? `a ${kind.toUpperCase()} file`

/**
 * A sound or music file's destination. The allowed roots are checked first on the path as
 * given, its folder made real and its last name not followed, so nothing outside them is
 * looked at (review r14); then the path is made canonical once (a symlink's target, through
 * linked folders too; a link to nothing is refused, never replaced by a file), the
 * allowed-roots and existing-output checks run again there, and an existing destination must
 * be of the kind written (`writes`), sniffed from what it is, before anything is written:
 * never a sound over a project nor a project over a sound (review r14). `toSource` when it is
 * the source by file identity (isSourceFile). The caller writes exactly `path` (writeOutput
 * replaces it by rename, never through a link made since).
 */
export function resolveSoundOutput(
  spec: string | undefined,
  ctx: PathContext,
  opts: OutputOptions,
  source: string,
  writes: WrittenKind,
): { path: string; toSource: boolean } {
  if (spec === '') throw new CliError(EXIT.usage, 'missing --out <path>', undefined, MISSING)
  const abs = spec ? absolutePath(spec, ctx) : opts.fallback
  if (!abs) throw new CliError(EXIT.usage, 'missing --out <path>', undefined, MISSING)
  if (!insideRoots(join(realizedPath(dirname(abs)), basename(abs)), ctx.env))
    throw outsideRoots(abs, ctx.env, 'write')
  let link = false
  try {
    link = lstatSync(abs).isSymbolicLink()
  } catch {
    // nothing there yet
  }
  if (link && !existsSync(abs))
    throw new CliError(EXIT.file, `${abs} is a symlink to nothing: it is not written`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'give --out the path of a file, or fix the link',
    })
  const path = resolveOutput(realizedPath(abs), ctx, { ...opts, fallback: undefined })
  const there = existsSync(path) ? existingKind(path) : undefined
  if (there !== undefined && there !== writes)
    throw new CliError(
      EXIT.file,
      `${abs} is ${kindName(there)}: ${kindName(writes)} is never written over it`,
      undefined,
      { reason: 'invalid_argument', suggestion: 'give --out another file' },
    )
  return { path, toSource: isSourceFile(path, source) }
}

/** a file's identity: its device and inode (undefined when nothing is there) */
const fileId = (path: string): string | undefined => {
  try {
    const s = statSync(path, { bigint: true })
    return `${s.dev}:${s.ino}`
  } catch {
    return undefined
  }
}

/**
 * Whether `path` is the source by file identity (device and inode), never by spelling, so a
 * case-insensitive volume or another link to it is the source too; for a folder (a project's
 * folder form) any path inside it is (review r12)
 */
function isSourceFile(path: string, source: string): boolean {
  const id = fileId(source)
  if (!id) return false
  if (fileId(path) === id) return true
  if (!statSync(source).isDirectory()) return false
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    if (fileId(dir) === id) return true
    if (dirname(dir) === dir) return false
  }
}

/** a render whose destination is its own file (or inside it): refused, nothing is written */
export const renderOverSource = (source: string): CliError =>
  new CliError(
    EXIT.file,
    `the output is ${basename(source)} itself: a render never replaces the file it renders`,
    undefined,
    { reason: 'invalid_argument', suggestion: 'give --out another file' },
  )
