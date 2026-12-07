// SPDX-License-Identifier: Apache-2.0
/**
 * `--embed-fonts` (docs/spec/font-embedding.md, 6): the option and its parsing, apart from
 * the readers and writers (formats/font-embed.ts) so the command definitions load no engine.
 */
import type { FontEmbedSetting } from '@gladoffice/platform/font-embed'
import type { ParsedArgs } from './args'
import { CliError, EXIT } from './result'

/** the option every saving command shares (convert, docs apply, slides apply, design write) */
export const EMBED_FONTS_OPTION = {
  name: 'embed-fonts',
  value: 'all|families',
  optional: true,
  description:
    "docx, pptx, .gladdoc, .glad: embed fonts; all = the GladOffice and already embedded families, or a comma-separated list of families (default: the file's stored setting)",
} as const

/**
 * `--embed-fonts`: `all` (or the bare flag) is the default choice, a list names the
 * families; absent, the file's stored setting holds (undefined).
 */
export function embedFontsFlag(args: ParsedArgs): FontEmbedSetting | undefined {
  const value = args.flags['embed-fonts']
  if (value === undefined) return undefined
  if (value === true || value.trim().toLowerCase() === 'all')
    return { embed: true, scope: 'characters', families: null }
  const families = [...new Set(value.split(',').map((family) => family.trim()))].filter(Boolean)
  if (!families.length)
    throw new CliError(
      EXIT.usage,
      '--embed-fonts takes "all" or a comma-separated list of font families',
      undefined,
      { reason: 'invalid_argument' },
    )
  return { embed: true, scope: 'characters', families }
}
