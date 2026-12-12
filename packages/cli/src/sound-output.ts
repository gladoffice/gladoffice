// SPDX-License-Identifier: Apache-2.0
// The one destination of every audio and music write (docs/format/gladaudio.md, One save
// rule): apply, render, each `render --labels` part and music render.
import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { storedMimetype } from '@gladoffice/platform/zip-head'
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
import { folderMimetype, head } from './sniff'
import { CliError, EXIT } from './result'

/** what a write makes: a file (a sound, a score's PDF or picture), or a project's ZIP or folder */
export type WrittenKind = 'file' | 'project-zip' | 'project-folder'

/** a sound format's or extension's family (an Opus is an Ogg, an M4A an MP4), or undefined */
export function soundFamily(format: string): string | undefined {
  const f = format.toLowerCase()
  if (f === 'opus' || f === 'ogg' || f === 'oga') return 'ogg'
  if (f === 'm4a' || f === 'mp4') return 'm4a'
  return f === 'wav' || f === 'flac' || f === 'mp3' ? f : undefined
}

const OURS = 'application/vnd.gladoffice.'

/** whether a path is a GladOffice project: a folder by its `mimetype` file, a ZIP by its stored one */
function isProject(path: string, folder: boolean): boolean {
  const mimetype = folder ? folderMimetype(path) : storedMimetype(head(path, 512))
  return !!mimetype?.startsWith(OURS)
}

const refused = (message: string) =>
  new CliError(EXIT.file, message, undefined, {
    reason: 'invalid_argument',
    suggestion: 'give --out another path',
  })

/**
 * A sound or music file's destination. The allowed roots are checked first on the path as
 * given, its folder made real and its last name not followed, before anything at that name is
 * looked at (review r14); then the path is made canonical once (a symlink's target, through
 * linked folders too; a link to nothing is refused, never replaced by a file), the
 * allowed-roots and existing-output checks run again there (`--force` replaces any other
 * file), and before anything is written (review r15): a folder where a file is written, or a
 * file where a project folder is, is refused, and an existing GladOffice project (its folder,
 * or a ZIP with our `mimetype`) is replaced only by a project. `writes`, or a function of
 * the canonical path, says which is written. `toSource` when it is the source by file identity
 * (isSourceFile). The caller writes exactly `path` (writeOutput replaces it by rename, never
 * through a link made since).
 */
export function resolveSoundOutput(
  spec: string | undefined,
  ctx: PathContext,
  opts: OutputOptions,
  source: string,
  writes: WrittenKind | ((path: string) => WrittenKind),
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
  const kind = typeof writes === 'function' ? writes(path) : writes
  // nothing is written inside a project's folder but by its own writer (review r16)
  for (let dir = dirname(path); dirname(dir) !== dir; dir = dirname(dir))
    if (isProject(dir, true))
      throw refused(`${abs} is inside the GladOffice project ${dir}: nothing is written there`)
  if (existsSync(path)) {
    const folder = statSync(path).isDirectory()
    if (folder && kind !== 'project-folder')
      throw refused(`${abs} is a folder: a file is never written in its place`)
    if (!folder && kind === 'project-folder')
      throw refused(`${abs} is a file: a project folder is never written in its place`)
    if (kind === 'file' && isProject(path, folder))
      throw refused(`${abs} is a GladOffice project: only a project is written over it`)
    // a project's folder writer treats the files it names as its own: only over a project or
    // an empty folder, --force or not (review r16)
    if (kind === 'project-folder' && !isProject(path, true) && readdirSync(path).length)
      throw refused(
        `${abs} is a folder of other files: a project folder is written only over a project or an empty folder`,
      )
  }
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
export function isSourceFile(path: string, source: string): boolean {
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
