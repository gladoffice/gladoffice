// SPDX-License-Identifier: Apache-2.0
// `gladoffice translate` (docs/spec/translate-offline.md, CLI and MCP): a file's texts through the
// engine on this device, written into a copy by the same `apply` an agent's translation goes through.
import { basename } from 'node:path'
import type { Lang } from '@gladoffice/i18n'
import { TRANSLATE_LANGUAGES } from '@gladoffice/i18n/translate-languages'
import {
  listedTexts,
  translateTexts,
  type TranslatableText,
} from '@gladoffice/i18n/translate-texts'
import { detectLanguage, deviceTranslator, routeOf } from '@gladoffice/translate'
import { flagBool, flagString } from '../args'
import { TEXTS_OP } from '../formats/office-texts'
import { extension, readInput, resolveInput, resolveOutput } from '../fs'
import type { CommandDef } from '../registry'
import { translateFilesDir } from '../resources'
import { CliError, EXIT } from '../result'

type Texts = readonly TranslatableText[]
interface Kind {
  /** `tooLong`: the texts of a translation the file has no room for */
  read(path: string): Promise<{
    texts: Texts
    tooLong?(texts: Record<string, string>, lang: string): Promise<Texts>
  }>
  apply(): Promise<{ run: CommandDef['run'] }>
}

const office = (kind: 'docx' | 'pptx'): Kind['read'] =>
  async function (path) {
    const { officeTexts } = await import('@gladoffice/docs-core/office-texts')
    return officeTexts(readInput(path), kind)
  }
const workbook: Kind = {
  async read(path) {
    const { workbookPackage } = await import('../formats/xlsx-package')
    const { workbookTextEdits, workbookTexts } =
      await import('@gladoffice/sheets-core/workbook-texts')
    const { source } = workbookPackage(Buffer.from(readInput(path)))
    return {
      texts: (await workbookTexts(source)).texts,
      tooLong: async (texts, lang) => (await workbookTextEdits(source, texts, lang)).tooLong,
    }
  },
  apply: () => import('./sheet-run'),
}
const KINDS: Record<string, Kind> = {
  docx: { read: office('docx'), apply: () => import('./docs-run') },
  pptx: { read: office('pptx'), apply: () => import('./slides-run') },
  xlsx: workbook,
  xlsm: workbook,
  glad: {
    async read(path) {
      const { readDesignFile } = await import('../formats/design')
      const { designTexts } = await import('@gladoffice/artboard/translate/texts')
      return { texts: designTexts(await readDesignFile(path)) }
    },
    apply: () => import('./design-run'),
  },
}
const LANGUAGES = TRANSLATE_LANGUAGES.map(({ lang }) => lang)

const usage = (message: string, suggestion?: string) =>
  new CliError(
    EXIT.usage,
    message,
    { supported: LANGUAGES },
    { reason: 'invalid_argument', ...(suggestion ? { suggestion } : {}) },
  )
const language = (value: string | undefined, flag: string): Lang | undefined => {
  if (value === undefined || (LANGUAGES as string[]).includes(value)) return value as Lang
  throw usage(`${flag}: no translation for the language "${value}"`)
}

export const run: CommandDef['run'] = async (args, ctx) => {
  const input = resolveInput(args.positionals[0], ctx)
  const ext = extension(input)
  const kind = Object.hasOwn(KINDS, ext) ? KINDS[ext]! : undefined
  if (!kind)
    throw new CliError(
      EXIT.usage,
      `translate takes ${Object.keys(KINDS).join(', ')} files, not .${ext}`,
      undefined,
      { reason: 'unsupported', suggestion: 'convert the file first with `gladoffice convert`' },
    )
  const to = language(flagString(args, 'to'), '--to')
  if (!to) throw usage('missing --to <language>')
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
    fallback: input.replace(/(\.[^./\\]*)$/, `-${to}$1`),
  })
  const { texts, tooLong } = await kind.read(input)
  const words = texts.map(({ text }) => text.replace(/<[^>]*>/g, ' ')).join(' ')
  const from =
    language(flagString(args, 'from'), '--from') ?? detectLanguage(words.slice(0, 5000))?.lang
  if (!from) throw usage("the file's language was not recognised", 'name it with --from')
  const route = routeOf(from, to)
  if (!route)
    throw usage(
      `there is no translation from ${from} to ${to}`,
      from === to ? 'the text seems to be in that language already; name another with --from' : '',
    )
  const dir = translateFilesDir(ctx.env)
  const { nodeTranslator } = await import('@gladoffice/translate/node')
  const device = dir ? nodeTranslator(dir) : undefined
  if (!device || (await device.availability(route)).state !== 'ready')
    throw new CliError(
      EXIT.usage,
      `offline translation is not available: the models ${route.join(' and ')} are not installed`,
      undefined,
      {
        reason: 'unsupported',
        suggestion:
          'there are models for English, Chinese (Simplified), French, German and Spanish: run `bun run assets:fetch` in a checkout, or set GLADOFFICE_TRANSLATE_DIR to the translation files',
      },
    )
  const done = await translateTexts(texts, {
    lang: to,
    translate: deviceTranslator(device, from),
    onProgress: (count, all) => ctx.progress?.('texts', count, all),
  })
  const left = (await tooLong?.(done.texts, to)) ?? []
  for (const { id } of left) delete done.texts[id]
  const count = Object.keys(done.texts).length
  if (!count)
    throw new CliError(EXIT.usage, `${basename(input)}: no text was translated`, undefined, {
      reason: 'invalid_argument',
    })
  const { run: apply } = await kind.apply()
  const written = await apply(
    {
      positionals: ['apply', input],
      flags: {
        ops: 'the translation',
        out: output,
        ...(flagBool(args, 'force') ? { force: true as const } : {}),
      },
      opsText: JSON.stringify([{ op: TEXTS_OP, texts: done.texts, lang: to }]),
    },
    ctx,
  )
  const kept = listedTexts([...done.failed, ...left])
  return {
    summary: `translated ${count} texts from ${from} to ${to} → ${basename(output)}${kept.length ? `; ${kept.length} stayed as they were` : ''}`,
    outputPath: written.outputPath ?? output,
    detail: { from, to, texts: count, kept },
  }
}
