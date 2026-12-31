// SPDX-License-Identifier: Apache-2.0
// svg_apply's importLottie (docs/spec/svg-editor.md, AI, Assets): File › Import Lottie as an
// op, the drawing replaced as the menu replaces it in a host without tabs. The surfaces put the
// file in as a data URL (an attachment in the app, a path on the command line); `lottieBatch`
// imports it before the batch runs, as `traceBatch` traces.
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { Project } from '../model/types'

/** an importLottie op's drawing and the importer's notes, or why there is none */
export type Imported = { project: Project; warnings: string[] } | { error: string }

/** the files the op takes */
export const LOTTIE_FILES: readonly string[] = ['json', 'lottie']

/** the drawing of each importLottie op of `ops` (canonical, not yet checked), by its index */
export async function lottieBatch(ops: unknown[]): Promise<Map<number, Imported>> {
  const imported = new Map<number, Imported>()
  for (const [index, raw] of ops.entries()) {
    const op = raw as { op?: unknown; file?: unknown } | null
    if (op?.op !== 'importLottie' || typeof op.file !== 'string') continue
    if (!op.file.startsWith('data:')) {
      imported.set(index, {
        error: `${op.file} cannot be read here: give "attachment:<index>" in the app, a file path on the command line`,
      })
      continue
    }
    try {
      const { importLottieBytes } = await import('../io/lottie-file')
      const { project, warnings } = await importLottieBytes(dataUrlBytes(op.file))
      imported.set(index, { project, warnings })
    } catch (error) {
      imported.set(index, {
        error: `the file cannot be imported as a Lottie animation or a DragonBones skeleton: ${(error as Error).message}`,
      })
    }
  }
  return imported
}

/**
 * An import op (importLottie, importVector): the drawing its batch imported in place of this
 * one, under this one's name.
 */
export const importedOp =
  (code: string) =>
  (
    project: Project,
    _op: Record<string, unknown>,
    context: { imported?: Imported; warnings: { code: string; message: string }[] },
  ): Project => {
    const imported = context.imported
    if (!imported) throw new OpError('an import op needs the async batch runner')
    if ('error' in imported) throw new OpError(imported.error)
    for (const message of imported.warnings) context.warnings.push({ code, message })
    return { ...imported.project, name: project.name }
  }
