// SPDX-License-Identifier: Apache-2.0
/**
 * A file of a newer major version (docs/format/README.md, Versions and extensions): the one
 * error every GladOffice format reader gives for it (`.glad`, `.gladdoc`, `.gladsheet`,
 * `.gladmusic`, the SVG editor's model and the 3D scene's extras), so the shell words it
 * once, in the user's language, with a way to get the newer GladOffice (docs/spec/shell.md,
 * A file of a newer version). Its fields cross a worker or a frame as plain data, so a copy
 * is recognised by its code and fields, not by its class.
 */

/** the reader's kind of file (its `format` field) and the two major versions */
export interface NewerFormat {
  format: string
  /** the file's major version (`schema`) */
  fileSchema: number
  /** the highest major this version reads */
  appSchema: number
}

/** what a file of each format is called in the English sentence */
const NOUNS: Record<string, string> = {
  glad: 'design',
  gladdoc: 'document',
  gladsheet: 'workbook',
  gladmusic: 'song',
  gladaudio: 'audio project',
  gladsound: 'sound',
  gladimage: 'layered image',
  'glad-svg': 'drawing',
  'glad-scene3d': '3D scene',
}

export class NewerFormatError extends Error {
  readonly code = 'newer_format'
  readonly format: string
  readonly fileSchema: number
  readonly appSchema: number
  // plain fields, no parameter properties (errors.ts)
  constructor(newer: NewerFormat) {
    super(
      `This ${NOUNS[newer.format] ?? 'file'} was made with a newer GladOffice (file schema ${newer.fileSchema}; this version reads ${newer.appSchema}). Update GladOffice to open it.`,
    )
    this.name = 'NewerFormatError'
    this.format = newer.format
    this.fileSchema = newer.fileSchema
    this.appSchema = newer.appSchema
  }
}

const isNewer = (value: unknown): value is NewerFormat & { code: string } => {
  const v = value as Partial<NewerFormat & { code: unknown }> | null
  return (
    typeof v === 'object' &&
    v !== null &&
    v.code === 'newer_format' &&
    typeof v.format === 'string' &&
    Number.isInteger(v.fileSchema) &&
    Number.isInteger(v.appSchema)
  )
}

/**
 * The newer file behind an error: the error itself, or one it wraps (`cause`, as an editor
 * that words a failure keeps it), or undefined.
 */
export function newerFormatOf(error: unknown): NewerFormat | undefined {
  for (let e = error, depth = 0; e && depth < 8; e = (e as { cause?: unknown }).cause, depth++)
    if (isNewer(e)) return { format: e.format, fileSchema: e.fileSchema, appSchema: e.appSchema }
  return undefined
}
