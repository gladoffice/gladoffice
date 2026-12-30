// SPDX-License-Identifier: Apache-2.0
// Subtitle files for the CLI and MCP (docs/spec/subtitles.md, 8): the shared package's reader,
// op catalogue and checks, with the CLI's errors, guide and warnings.
import { basename, extname } from 'node:path'
import { CUE_CHECKS } from '@gladoffice/subtitles-core/check'
import {
  newDocument,
  SUBTITLE_FORMATS,
  SubtitleReadError,
  type Loss,
  type SubtitleDoc,
  type SubtitleFormat,
} from '@gladoffice/subtitles-core/document'
import {
  openSubtitles,
  subtitleBytes,
  type OpenedSubtitles,
  type SubtitleEncoding,
} from '@gladoffice/subtitles-core/file'
import { checkSubtitles, subtitleOpCatalogBody } from '@gladoffice/subtitles-core/ops'
import type { IssueDraft } from '../check'
import {
  FIELD_NOTATION,
  groupExamples,
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type OpCatalog,
} from '../op-catalog'
import { CliError, EXIT, type Warning } from '../result'

/** the codes `subtitles read`, `subtitles apply` and `convert` warn with */
export const SUBTITLE_WARNING_CODES = [
  'subtitle_losses',
  'encoding_changed',
  'encoding_doubtful',
] as const
export const SUBTITLE_CHECKS = CUE_CHECKS.map((code) => `cue_${code}`)

/** the format a file name asks for */
export function namedFormat(path: string): SubtitleFormat {
  const ext = extname(path).slice(1).toLowerCase()
  const format = ext === 'dfxp' ? 'ttml' : ext
  if ((SUBTITLE_FORMATS as readonly string[]).includes(format)) return format as SubtitleFormat
  throw new CliError(
    EXIT.usage,
    `${basename(path)} does not name a subtitle format`,
    { supported: SUBTITLE_FORMATS },
    { reason: 'invalid_argument' },
  )
}

export async function readSubtitleFile(bytes: Uint8Array, path: string): Promise<OpenedSubtitles> {
  try {
    return await openSubtitles(bytes, basename(path))
  } catch (error) {
    if (!(error instanceof SubtitleReadError)) throw error
    throw new CliError(EXIT.file, `${basename(path)}: ${error.message}`, undefined, {
      reason: 'invalid_file',
      suggestion: `give a ${SUBTITLE_FORMATS.map((format) => `.${format}`).join(', ')} file`,
    })
  }
}

export const newSubtitles = (path: string): OpenedSubtitles => ({
  doc: newDocument(namedFormat(path)),
  encoding: 'utf-8',
  bom: false,
  exact: true,
})

const LOSS_NAMES: Readonly<Record<Loss, string>> = {
  styles: 'styles',
  positions: 'positions',
  speakers: 'speaker names',
  effects: 'effects',
  wordTimes: 'word times',
  notes: 'comments',
  names: 'cue identifiers',
  metadata: 'metadata',
  markup: 'italic, bold and underline',
  characters: 'braces and backslashes in the text',
  emptyCues: 'cues without text',
  lineBreaks: 'line breaks in a cue',
  overlaps: 'the ends of overlapping cues',
  precision: 'milliseconds',
  badTimes: 'lines whose times cannot be read',
}

export const lossWarnings = (format: SubtitleFormat, losses: readonly Loss[]): Warning[] =>
  losses.length
    ? [
        {
          code: 'subtitle_losses',
          message: `.${format} cannot hold: ${losses.map((loss) => LOSS_NAMES[loss]).join('; ')}`,
        },
      ]
    : []

export const doubtWarnings = ({ exact, encoding }: OpenedSubtitles): Warning[] =>
  exact
    ? []
    : [
        {
          code: 'encoding_doubtful',
          message: `the text does not read well as ${encoding}: make the file UTF-8 first`,
        },
      ]

/** the document in the encoding it was read in, or in UTF-8 when that lacks a character */
export async function encodeSubtitles(
  doc: SubtitleDoc,
  as: SubtitleEncoding,
): Promise<{ bytes: Uint8Array; warnings: Warning[] }> {
  const bytes = await subtitleBytes(doc, as)
  if (bytes) return { bytes, warnings: [] }
  return {
    bytes: (await subtitleBytes(doc))!,
    warnings: [
      {
        code: 'encoding_changed',
        message: `written in UTF-8: ${as.encoding} lacks a character of the text`,
      },
    ],
  }
}

let catalog: OpCatalog | undefined

/** `guide subtitles`: the editor's op catalogue, fingerprinted */
export const subtitleOpCatalog = (): OpCatalog =>
  (catalog ??= withFingerprint(subtitleOpCatalogBody()))

const GUIDE_INTRO = [
  'Subtitle ops (`gladoffice subtitles apply --ops`): a JSON array; every entry has "op". Times are seconds. A batch is strict by default (one rejected op changes nothing).',
  'Files: SRT, WebVTT, ASS, SSA, SBV, TTML and LRC, in their own encoding. What no op touches is written byte for byte: styles, notes, positions and comments stay.',
  "id is a cue's id from `gladoffice subtitles read`; ids stay through a batch and count from 1 again in the written file. text is in the file's own markup (<i>, {\\an8}); a line break is \\n.",
  'A new file: apply to a path that does not exist, addCue first. --out with another extension writes that format; a warning (subtitle_losses) names what it cannot hold.',
  FIELD_NOTATION,
]

export function subtitleGuideText(group?: string): string {
  const { ops, ...body } = subtitleOpCatalog()
  const typed = {
    ...body,
    ops: ops.map((entry) =>
      entry.schema ? { ...entry, signature: signatureFromSchema(entry.schema) } : entry,
    ),
  }
  return [
    ...GUIDE_INTRO,
    '',
    ...renderGroups(typed, group),
    ...groupExamples(typed, group),
    '',
    '`gladoffice subtitles check` lists overlaps, cues too fast to read, long lines and times that cannot be.',
  ].join('\n')
}

export function subtitleIssueDrafts(doc: SubtitleDoc): IssueDraft[] {
  const start = new Map(doc.cues.map((cue) => [cue.id, cue.start]))
  return checkSubtitles(doc).map(({ cue, code, message }) => ({
    code: `cue_${code}`,
    level: code === 'times' ? 'error' : 'warning',
    path: `cue ${cue} (${start.get(cue)! / 1000} s)`,
    message,
    cue,
  }))
}
