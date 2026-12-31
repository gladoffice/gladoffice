// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice convert --recipe` (docs/spec/conversions.md, 10.9): a recipe's steps on one file
 * with the PDF and image editors' cores, and its export by `convert`'s own route.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import {
  incompleteStep,
  readRecipe,
  RecipeError,
  recipeKind,
  recipeTarget,
  stepOption,
  type Recipe,
  type RecipeStep,
  type RecipeTarget,
} from '@gladoffice/platform/recipes'
import { flagBool, flagString, type ParsedArgs } from '../args'
import type { ConvertFile } from '../commands/convert-batch'
import { ocrWorkers } from '../commands/convert-pool'
import { readInput, resolveInput, resolveOutput, writeChecked, writeCopy } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT, type CommandResult, type Warning } from '../result'
import { pictureBrowser, type PictureBrowser } from './image-browser'

/** the recipe `--recipe` names, checked whole; undefined without the option */
export function recipeOf(args: ParsedArgs, ctx: CommandContext): Recipe | undefined {
  if (args.flags.recipe === undefined) return undefined
  const path = resolveInput(flagString(args, 'recipe'), ctx, 'any')
  const refuse = (message: string) =>
    new CliError(EXIT.usage, `${basename(path)}: ${message}`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'save a recipe as a file in Batch convert in the GladOffice app',
    })
  try {
    const recipe = readRecipe(new TextDecoder().decode(readInput(path)))
    const missing = incompleteStep(recipe.steps)
    if (missing >= 0) throw refuse(`step ${missing + 1} needs its text or its logo`)
    return recipe
  } catch (error) {
    throw error instanceof RecipeError ? refuse(error.message) : error
  }
}

/** `convert --recipe <file>` without files: the recipe is checked and its steps are printed */
export function recipeSteps({ name, steps }: Recipe): CommandResult {
  const kind = recipeKind(steps)
  const shown = steps.map(({ step, options }) => ({
    step,
    options: { ...options, ...(options.logo ? { logo: '(picture)' } : {}) },
  }))
  return {
    summary: [
      `${name}: ${steps.length} step(s) for ${{ pdf: 'PDF files', image: 'pictures', any: 'any file' }[kind]}`,
      ...shown.map(({ step, options }, index) =>
        [`${index + 1}. ${step}`, ...Object.entries(options).map((pair) => pair.join('='))].join(
          ' ',
        ),
      ),
    ].join('\n'),
    detail: { name, takes: kind, steps: shown },
  }
}

/** what the recipe makes of a file, or why it does not take it */
export function recipeFormat(
  steps: readonly RecipeStep[],
  input: string,
): Exclude<RecipeTarget, { problem: string }> | { skip: string } {
  const target = recipeTarget(steps, basename(input))
  if (!('problem' in target)) return target
  return {
    skip:
      target.problem === 'no-quality'
        ? `${extname(input)} has no quality to lower: add an export step to jpg, webp or avif`
        : `the recipe takes ${recipeKind(steps) === 'pdf' ? 'PDF files' : 'pictures'}`,
  }
}

const logoPixels = async (url: string, browser: PictureBrowser, ctx: CommandContext) =>
  (await import('./image-file'))
    .loadPicture('logo', browser, ctx, dataUrlBytes(url))
    .then(({ doc }) => doc.flatten())

async function pdfSteps(
  input: string,
  steps: readonly RecipeStep[],
  args: ParsedArgs,
  ctx: CommandContext,
  browser: PictureBrowser,
): Promise<Uint8Array> {
  const { configurePdfFonts, engineLoadError, loadPdfium, pdfLoadCliError } = await import('./pdf')
  await loadPdfium()
  await configurePdfFonts()
  const { runPdfSteps } = await import('@gladoffice/pdf/headless')
  const password = flagString(args, 'password')
  // the engine says only the words of an error; a missing browser or language data keeps its code
  let missing: CliError | undefined
  const kept = <T>(work: Promise<T>): Promise<T> =>
    work.catch((error: unknown) => {
      if (error instanceof CliError) missing = error
      throw error
    })
  try {
    const { bytes, notes } = await runPdfSteps(readInput(input), steps, {
      ...(password !== undefined ? { password } : {}),
      logo: async (url) => {
        const { data, width, height } = await kept(logoPixels(url, browser, ctx))
        return { rgba: data, width, height }
      },
      encodeJpeg: (rgba, width, height, quality) => {
        const data = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length)
        return kept(browser.encode({ data, width, height }, 'image/jpeg', quality))
      },
      ocrWorkers: ocrWorkers(),
      ocrAssets: async (langs) => kept((await import('./ocr-node')).nodeOcrAssets(langs, ctx)),
    })
    for (const message of notes)
      ctx.warn({ code: 'recipe_note', message: `${basename(input)}: ${message}` })
    return bytes
  } catch (error) {
    throw missing ?? pdfLoadCliError(engineLoadError(error), password)
  }
}

async function pictureSteps(
  input: string,
  steps: readonly RecipeStep[],
  ext: string,
  ctx: CommandContext,
  browser: PictureBrowser,
): Promise<Uint8Array> {
  const { encodePicture, loadPicture, saveFlags, warnLosses, WRITES } = await import('./image-file')
  const warnings: Warning[] = []
  const picture = await loadPicture(input, browser, {
    ...ctx,
    warn: (warning) => void warnings.push(warning),
  })
  if (picture.animation)
    throw new CliError(
      EXIT.usage,
      `${basename(input)} is ${picture.animation}: a recipe would keep one frame of it`,
      undefined,
      { reason: 'unsupported' },
    )
  warnings.forEach((warning) => ctx.warn(warning))
  const target = WRITES[ext]!
  const { doc, bytes: source } = picture
  const clean = steps.some(({ step }) => step === 'image-clean')
  const quality = stepOption(steps, 'image-compress', 'quality')
  const { applyPictureSteps, keptBytes } = await import('@gladoffice/image-editor/batch/recipe')
  const changed = await applyPictureSteps(doc, steps, {
    text: async (picture, spec) => (await import('./image-text')).headlessText(picture, spec),
    logo: (url) => logoPixels(url, browser, ctx),
  })
  const kept = !changed && picture.format === target ? keptBytes(source, ext, clean) : undefined
  if (kept && quality === undefined) return kept
  if (clean) delete doc.info
  warnLosses(ctx, input, target === 'psd' ? picture.loses : [...picture.loses, ...picture.undrawn])
  const flags: ParsedArgs['flags'] = quality === undefined ? {} : { quality: String(quality) }
  const made = await encodePicture(
    doc,
    target,
    saveFlags({ positionals: [], flags }, target, source),
    browser,
    clean ? new Uint8Array() : source,
  )
  // compressing never makes a file larger
  return kept && kept.length <= made.length ? kept : made
}

/** One file by the recipe into `out`; `convert` is the single-file route, for its export. */
export async function convertByRecipe(
  convert: ConvertFile,
  ...[input, to, out, args, ctx]: Parameters<ConvertFile>
): ReturnType<ConvertFile> {
  const { sources, recipe } = args.batch!
  const { steps } = recipe!
  const rest = { ...args, batch: { sources } }
  const target = recipeFormat(steps, input)
  if ('skip' in target)
    throw new CliError(EXIT.usage, target.skip, undefined, { reason: 'unsupported' })
  if (steps[0]!.step === 'export') return convert(input, to, out, rest, ctx)
  const browser = pictureBrowser(ctx.env)
  let bytes: Uint8Array
  try {
    bytes = await (recipeKind(steps) === 'pdf'
      ? pdfSteps(input, steps, args, ctx, browser)
      : pictureSteps(input, steps, target.ext, ctx, browser))
  } finally {
    await browser.close()
  }
  if (!target.convertTo) {
    const output = resolveOutput(out, ctx, {
      fallback: join(dirname(input), `${basename(input, extname(input))}.${to}`),
      force: flagBool(args, 'force'),
      fresh: true,
    })
    await writeChecked(output, bytes)
    return { output, detail: { steps: steps.length } }
  }
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-recipe-'))
  try {
    const made = join(dir, `${basename(input, extname(input))}.${target.ext}`)
    writeCopy(made, bytes)
    return await convert(made, to, out, rest, ctx)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The warning codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const RECIPE_WARNING_CODES = ['recipe_note'] as const
