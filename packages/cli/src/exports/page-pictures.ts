// SPDX-License-Identifier: Apache-2.0
// Pages as pictures, shared by the design and PDF areas (docs/spec/conversions.md, Headless
// exports): where the files go and the Export dialog's Quality and JPEG quality options.
import { basename, dirname, extname, join } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { landsOnInput, resolveOutput, writeChecked } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'

/** the Export dialog's Quality and JPEG quality (`@gladoffice/platform/export-settings`, images); jpg takes the shared `--quality` */
const SCALES = [1, 2, 3]
const DEFAULT_SCALE = 2
const DEFAULT_JPEG_QUALITY = 92

/**
 * Where the pictures go: the output itself for one page and a picture extension, else
 * `<stem>-NN.<ext>` beside it (numbered as the dialog's ZIP numbers them); a path without
 * one is a folder (`<input stem>-NN.<ext>`).
 */
function picturePaths(input: string, output: string, ext: string, count: number): string[] {
  const own = /\.(png|jpe?g|webp)$/i.test(output)
  if (own && count === 1) return [output]
  const [dir, stem] = own
    ? [dirname(output), basename(output, extname(output))]
    : [output, basename(input, extname(input))]
  const digits = Math.max(2, String(count).length)
  const numbered = (name: string) =>
    Array.from({ length: count }, (_, i) =>
      join(dir, `${name}-${String(i + 1).padStart(digits, '0')}.${ext}`),
    )
  // an input of the command keeps its name: the pages become `a-2-01.png`
  let paths = numbered(stem)
  for (let n = 2; paths.some(landsOnInput); n++) paths = numbered(`${stem}-${n}`)
  return paths
}

/** Writes one picture per page (`picturePaths`), every path checked first; where they went. */
export async function writePagePictures(
  input: string,
  output: string,
  ext: string,
  files: Uint8Array[],
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<{ output: string; files: string[] }> {
  const paths = picturePaths(input, output, ext, files.length)
  const force = flagBool(args, 'force')
  for (const path of paths) resolveOutput(path, ctx, { force, fresh: path !== output })
  for (const [i, path] of paths.entries()) await writeChecked(path, files[i]!)
  return { output: paths.length === 1 ? paths[0]! : dirname(paths[0]!), files: paths }
}

/** `--scale`: the dialog's Quality, 1, 2 or 3 */
export function scale(args: ParsedArgs): number {
  const raw = flagString(args, 'scale')
  if (raw === undefined) return DEFAULT_SCALE
  const n = Number(raw)
  if (!SCALES.includes(n))
    throw new CliError(EXIT.usage, `--scale ${raw} is not 1, 2 or 3`, undefined, {
      reason: 'invalid_argument',
      suggestion: `try --scale ${DEFAULT_SCALE}`,
    })
  return n
}

/** `--quality` for jpg: 1-100, default 92 (the Export dialog's; picture conversions default to 90) */
export function jpegQuality(args: ParsedArgs): number {
  const raw = flagString(args, 'quality')
  if (raw === undefined) return DEFAULT_JPEG_QUALITY
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > 100)
    throw new CliError(
      EXIT.usage,
      `--quality ${raw} is not a whole number from 1 to 100`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: `try --quality ${DEFAULT_JPEG_QUALITY}`,
      },
    )
  return n
}
