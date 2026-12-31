// SPDX-License-Identifier: Apache-2.0
/**
 * The Audio editor's project in the CLI and MCP (docs/format/gladaudio.md, Interop): a
 * `.gladaudio` file or folder opened with the real reader, its WAV and FLAC sources decoded
 * here and every other source in the local browser; written back in its own form; packed and
 * unpacked. Loaded only when a command meets a project.
 */
import { basename } from 'node:path'
import type { AudioDoc } from '@gladoffice/audio-core'
import { readPackageFolder } from '@gladoffice/platform/package-folder'
import {
  decodeProject,
  packProject,
  ProjectError,
  readProject,
  SourceUnavailableError,
  unpackProject,
  writeProject,
  type ProjectEntries,
  type ProjectInfo,
  type ProjectWarning,
  type SourceDecoder,
} from '@gladoffice/audio-core/project'
import { readInput } from '../fs'
import { nodeDirectory } from '../node-directory'
import { writePackage } from '../package-folder'
import { BROWSER_INSTALL_HINT, CliError, EXIT, unavailable } from '../result'
import type { PackageForm } from '../sniff'
import { findBrowser } from './diagrams'

interface OpenedProject {
  doc: AudioDoc
  info: ProjectInfo
  form: PackageForm
  warnings: ProjectWarning[]
}

/** A refused project in the CLI's words: its file and the reader's detail. */
export function projectError(err: unknown, path: string): CliError | undefined {
  if (err instanceof ProjectError)
    return new CliError(
      EXIT.conversion,
      `${basename(path)} is not a valid .gladaudio: ${err.detail}`,
      { project_error: err.code },
      {
        reason: 'invalid_file',
        suggestion: `list every problem with \`gladoffice audio check ${basename(path)}\``,
      },
    )
  if (err instanceof SourceUnavailableError)
    return unavailable(
      `${basename(path)}: its sources ${err.files.join(', ')} need Chrome, Chromium or Edge to decode (the editor's decoder runs there), and none was found; WAV and FLAC sources open without one`,
      'browser',
      {
        suggestion:
          'install Chrome or Chromium (or set CHROME_PATH to one), or open the project in the GladOffice app',
        install_hint: BROWSER_INSTALL_HINT,
        detail: { sources: err.files },
      },
    )
  return undefined
}

/** The entries of the project at `path`, either form, read raw. */
export async function projectEntries(path: string, form: PackageForm): Promise<ProjectEntries> {
  try {
    if (form === 'zip') return await unpackProject(readInput(path))
    // only what GladOffice owns, each size checked before it is read (the app's reader);
    // `mimetype`'s final newline a checkout gave it trimmed
    return await readPackageFolder(nodeDirectory(path))
  } catch (err) {
    throw projectError(err, path) ?? err
  }
}

/** a decoder of the sources Node cannot read, when a browser is there */
function browserDecoder(env?: NodeJS.ProcessEnv): SourceDecoder | undefined {
  if (!findBrowser(env)) return undefined
  return async (bytes, source) => {
    const { decodeInBrowser } = await import('./audio-decode')
    return decodeInBrowser(bytes, source.file, () => findBrowser(env))
  }
}

/** The project at `path` read, checked and decoded. */
export async function openProject(
  path: string,
  form: PackageForm,
  env?: NodeJS.ProcessEnv,
): Promise<OpenedProject> {
  const entries = await projectEntries(path, form)
  try {
    const pkg = await readProject(entries)
    const decode = browserDecoder(env)
    const { doc, info, warnings } = await decodeProject(pkg, {
      ...(decode ? { decode } : {}),
      score: async (bytes) => (await import('./music')).renderScoreSound(bytes),
    })
    return { doc, info, form, warnings }
  } catch (err) {
    throw projectError(err, path) ?? err
  }
}

/** The project written at `abs` in `form` (only the changed files of a folder). */
export async function saveProject(
  abs: string,
  doc: AudioDoc,
  info: ProjectInfo,
  form: PackageForm,
): Promise<Record<string, unknown>> {
  // a copy saved with --out is a file of this version (Save As)
  const own: ProjectInfo = { ...info }
  delete own.newer
  return writePackage(abs, await writeProject(doc, own), form, packProject)
}

/** what `check` looks for in a project beside the sound checks (gladaudio.md, Validation) */
export const PROJECT_CHECKS = ['unused_source', 'unknown_entry', 'source_length'] as const

/** `check`'s findings of a project: the reader's warnings as issues */
export const projectIssueDrafts = (warnings: readonly ProjectWarning[]) =>
  warnings.map((w) => ({
    code: w.code,
    level: 'warning' as const,
    path: w.file ?? 'project',
    message: w.message,
  }))
