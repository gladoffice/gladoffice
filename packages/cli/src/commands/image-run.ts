// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice image read|apply` (docs/spec/image-editor.md, AI → CLI and MCP): the picture
 * editor's own read and ops on a picture file, everything local. The file formats are
 * formats/image-file.ts: JPEG, WebP, BMP and AVIF go through the local browser's decoder
 * and JPEG and lossy WebP out through the app's canvas encoder there
 * (formats/image-browser.ts). The cut-out model runs here (`@gladoffice/cutout/node`), and
 * Smart Denoise's when it is installed (the checkout's denoise pack), and the text op draws
 * with resvg (formats/image-text.ts); ops
 * that need the app's browser or another model are refused, naming the live tab that can run
 * them, and so are the frames ops: the command line opens and saves no animation.
 */
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { runApplyBatch } from '../batch'
import { RESEND_IN_ORDER as RESEND, type OpFailure } from '../op-errors'
import { createsFile, extension, resolveInput, resolveOutput, sameFile, writeChecked } from '../fs'
import { INFO_OP } from '@gladoffice/gladformat/metadata-op'
import { aliasedDetail, canonicalOps, parseOpsJson, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult, type Warning } from '../result'
import type { Need } from '@gladoffice/image-editor/agent'
import { RECOGNIZE_TEXT_OP } from '@gladoffice/image-editor/agent/ocr'
import { NEW_IMAGE_OP } from '@gladoffice/image-editor/agent/new-image'
import {
  DEEP_OPS,
  deepPicture,
  encodePicture,
  formatName,
  loadPicture,
  lossesTo,
  notKept,
  pictureInput,
  previewPath,
  qualityStart,
  savedAs,
  saveFlags,
  warnDeep,
  warnLosses,
  warnUndrawn,
  writeGladImageFolder,
  writePreview,
  WRITES,
} from '../formats/image-file'
import { outputForm } from '../package-folder'
import { pictureBrowser } from '../formats/image-browser'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import {
  configureLocalFontFiles,
  cutoutModelDir,
  denoiseModelDir,
  pictureLibrary,
} from '../resources'

const VERBS = ['read', 'apply']
/** image read's sections: the editor's own, and the preview alone */
const PREVIEW = 'preview'

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  const browser = pictureBrowser(ctx.env)
  try {
    if (verb === 'read') return await read(file, args, ctx, browser)
    if (verb === 'apply') return await apply(file, args, ctx, browser)
  } finally {
    await browser.close()
  }
  throw new CliError(
    EXIT.usage,
    `expected "image ${VERBS.join('|')}"`,
    { supported: VERBS },
    {
      reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
      suggestion: 'run `gladoffice help image`',
    },
  )
}

type Browser = ReturnType<typeof pictureBrowser>

async function read(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
  browser: Browser,
): Promise<CommandResult> {
  const path = resolveInput(file, ctx)
  if (flagBool(args, 'ocr')) {
    const { pictureText } = await import('../formats/ocr-node')
    const detail = await pictureText(path, args, ctx, browser)
    const head = `${basename(path)}: ${detail.words.length} word(s) recognized (${detail.languages.join('+')})`
    return flagBool(args, 'json')
      ? { summary: head, detail }
      : { summary: `${head}\n${detail.text}` }
  }
  const { READ_SECTIONS, readImage } = await import('@gladoffice/image-editor/agent')
  const section = flagString(args, 'part')
  const sections = [...READ_SECTIONS, PREVIEW]
  if (section !== undefined && !sections.includes(section))
    throw new CliError(
      EXIT.usage,
      `--part must be one of ${sections.join(', ')}`,
      { supported: sections },
      {
        reason: 'invalid_argument',
      },
    )
  const wanted = flagString(args, 'preview')
  // a named preview is an output like any other: never the picture, an existing file only with --force
  const previewAt =
    wanted !== undefined
      ? resolveOutput(wanted, ctx, { force: flagBool(args, 'force'), fresh: true })
      : previewPath(path)
  if (sameFile(previewAt, path))
    throw new CliError(EXIT.usage, 'the preview cannot be written over the picture', undefined, {
      reason: 'invalid_argument',
      suggestion: 'choose another --preview path',
    })
  const { doc, format, loses, undrawn } = await loadPicture(path, browser, ctx)
  warnLosses(ctx, path, doc.deep ? loses.filter((loss) => loss !== 'bits') : loses)
  if (doc.deep) warnDeep(ctx, path)
  warnUndrawn(ctx, path, undrawn)
  const head = `${basename(path)}: ${formatName(format)}, ${doc.width} × ${doc.height} px, ${doc.layers.length} layer(s)`
  const preview = await writePreview(doc, previewAt)
  const seen = `preview: ${preview.path} (${preview.width} × ${preview.height} px PNG; ${preview.text})`
  const body =
    section === PREVIEW
      ? seen
      : `${readImage(doc, section as (typeof READ_SECTIONS)[number] | undefined)}\n${seen}`
  const detail = {
    format,
    width: doc.width,
    height: doc.height,
    layers: doc.layers.length,
    // the picture's Info (docs/spec/document-info.md, Agents)
    ...(doc.info ? { info: doc.info } : {}),
    text: body,
    preview: {
      path: preview.path,
      width: preview.width,
      height: preview.height,
      scale: preview.scale,
    },
    // the preview section hands the picture itself to an MCP client (mcp/run.ts, imageBlocks)
    ...(section === PREVIEW ? { previews: [{ path: preview.path }] } : {}),
  }
  if (flagBool(args, 'json')) return { summary: head, detail }
  return { summary: `${head}\n${body}` }
}

/** insertPicture's `name` as a picture of the image library (an id from `design pictures`), if it is one */
function libraryPicturePath(name: string): string | null {
  const files = pictureLibrary()
  if (!files || !/^[a-z0-9][a-z0-9-]*\.(webp|png|jpg)$/.test(name)) return null
  const path = join(files.img, name)
  return existsSync(path) ? path : null
}

/** where a refused op can run instead */
const elsewhere = (need: Need, needText: (need: Need) => string) =>
  `${needText(need)}; with the picture open in a GladOffice Image tab, connect it with live_connect and run the same ops there with live_tab_execute (tool image_apply)`

function suggestion(f: OpFailure): string {
  switch (f.code) {
    case 'unknown_op':
      return f.did_you_mean
        ? `did you mean "${f.did_you_mean}"? (\`gladoffice guide image\` lists every op), ${RESEND}`
        : `run \`gladoffice guide image\` for the op list, ${RESEND}`
    case 'target_not_found':
      return `run \`gladoffice image read <file>\` for the current layers, ${RESEND}`
    default:
      return `fix op ${f.index} to match its usage line (detail.failures[].usage), ${RESEND}`
  }
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
  browser: Browser,
): Promise<CommandResult> {
  const out = flagString(args, 'out')
  // no ops with --out: the picture converted as it is (an empty batch says the same)
  const { ops, aliased } =
    flagString(args, 'ops') === undefined && out !== undefined
      ? { ops: [], aliased: [] }
      : await canonicalOps(opsOf(args, ctx, out !== undefined), 'image')
  // a file that does not exist yet is made by the batch's first op, newImage
  // (docs/spec/agent-editors.md, New files); on a picture read from a file the op refuses itself
  const creating = createsFile(file, ctx, ops, NEW_IMAGE_OP)
  const path = creating ? resolveOutput(file, ctx, { fresh: 'required' }) : resolveInput(file, ctx)
  // the output's format and save options, checked before anything runs
  const named = out ?? (creating ? path : undefined)
  const wanted = named === undefined ? undefined : WRITES[extension(named)]
  if (named !== undefined && !wanted)
    throw new CliError(
      EXIT.usage,
      `${out === undefined ? 'the new file' : '--out'} must end in ${Object.keys(WRITES)
        .map((e) => `.${e}`)
        .join(', ')}`,
      undefined,
      {
        reason: 'invalid_argument',
      },
    )
  // the new picture's batch starts on an empty one, which newImage replaces
  const load = async (): Promise<Awaited<ReturnType<typeof loadPicture>>> => {
    if (!creating) return loadPicture(path, browser, ctx, source)
    const [{ PictureDoc }, { blank }] = await Promise.all([
      import('@gladoffice/image-editor/doc'),
      import('@gladoffice/image-editor/pixels'),
    ])
    return {
      doc: new PictureDoc(1, 1, blank(1, 1)),
      format: wanted!,
      bytes: new Uint8Array(),
      loses: [],
      undrawn: [],
    }
  }
  const source = creating ? new Uint8Array() : pictureInput(path)
  const { doc, format, scaled, animation, undrawn, newer, bytes: opened, ...told } = await load()
  const { width, height } = doc
  const target = wanted ?? format
  const flags = saveFlags(args, target, source)
  // the Info is written into a PNG or .gladimage only (image-editor.md, Formats › Info): refused
  // before anything runs or is written for any other output
  const infoOps = ops.filter((op) => (op as { op?: unknown } | null)?.op === INFO_OP)
  if (infoOps.length && target !== 'png' && target !== 'gladimage')
    throw new CliError(
      EXIT.usage,
      `setDocumentInfo: a ${formatName(target)} file holds no Info here; only a PNG or .gladimage does`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: 'write a PNG (--out <file>.png), or leave setDocumentInfo out of the batch',
      },
    )
  const [{ applyImageOps, imageOps, needText, inProcessFill, subject }, { imageOpCatalog }] =
    await Promise.all([import('@gladoffice/image-editor/agent'), import('../formats/image')])
  // the cut-out model in this process, opened on its first op (docs/spec/image-editor.md, AI → CLI and MCP)
  const modelDir = cutoutModelDir()
  const find = modelDir ? (await import('@gladoffice/cutout/node')).nodeSubject(modelDir) : null
  // Smart Denoise's model, when installed (slow here: WebAssembly on the CPU)
  const denoiseDir = denoiseModelDir()
  const denoise = denoiseDir
    ? (await import('@gladoffice/cutout/node')).nodeDenoise(denoiseDir)
    : null
  // the ops the app runs but the command line cannot (the frames ops: no animation is opened
  // here): `unavailable` with what they need and where they run (agent-connector.md, Results and errors)
  const modelOps = new Set(
    imageOps().flatMap((d) => (d.needs === 'model' || d.needs === 'vision' ? [d.op] : [])),
  )
  const refusedOps = new Map(
    (await imageOpCatalog()).ops.filter((e) => e.available === false).map((e) => [e.op, e.reason!]),
  )
  if (!denoise)
    refusedOps.set(
      'smartDenoise',
      'needs the denoise model, which is not installed here (the denoise release pack); offered through the live connection',
    )
  const APP_ONLY =
    'run this op in a GladOffice Image tab (live_connect, then live_tab_execute with image_apply), or leave it out of the batch'
  // the ops change the picture in place: every run after the first starts from the file again
  let picture = doc
  let first = true
  let ocrAdvice: string | undefined
  // the ops of the last run: the ones applied once the batch settles
  let ran: unknown[] = []
  // an empty batch with --out only converts: nothing to run
  const {
    outcome: result,
    applied,
    done,
  } = !ops.length
    ? { outcome: { summary: [] as string[] }, applied: 0, done: (r: CommandResult) => r }
    : await runApplyBatch(
        args,
        ops,
        async (some) => {
          const names = some.map((op) => String((op as { op?: unknown } | null)?.op))
          const index = names.findIndex((name) => refusedOps.has(name))
          if (index >= 0)
            return {
              failure: {
                index,
                op: names[index]!,
                code: 'unavailable',
                message: `${names[index]}: ${refusedOps.get(names[index]!)}`,
                needs: modelOps.has(names[index]!) ? 'model' : 'app',
                run_in: 'live_tab_execute',
              },
            }
          // language data that cannot be had rejects its recognizeText alone, before the run
          for (const [index, op] of some.entries()) {
            if (names[index] !== RECOGNIZE_TEXT_OP) continue
            const missing = await (await import('../formats/ocr-node')).ocrMissing(op, ctx)
            if (!missing) continue
            ocrAdvice = missing.suggestion
            return {
              failure: {
                index,
                op: RECOGNIZE_TEXT_OP,
                code: 'unavailable',
                message: missing.message,
              },
            }
          }
          // a retry opens the very bytes the run read first, never the file again
          if (!first) picture = (await load()).doc
          first = false
          ran = some
          const r = await applyImageOps(picture, some, {
            unavailable: (need) => elsewhere(need, needText),
            fill: inProcessFill,
            // no WebP decoder here: the brush's tips and papers are drawn, as their files were
            brushMedia: async (id) =>
              (await import('@gladoffice/image-editor/brush/draw-media')).drawnBrushMedia(id),
            text: async (doc, spec, transform) =>
              (await import('../formats/image-text')).headlessText(doc, spec, transform),
            fonts: async () => {
              configureLocalFontFiles()
              return import('@gladoffice/fonts/identify')
            },
            ...(find ? { subject: (p: Pixels) => subject(p, find) } : {}),
            ...(denoise ? { denoise } : {}),
            ocr: async (pixels, language) =>
              (await import('../formats/ocr-node')).readPixels(pixels, language, ctx),
            library: async (name) => {
              const path = libraryPicturePath(name) ?? resolveInput(name, ctx)
              const { doc } = await loadPicture(path, browser, ctx)
              return { pixels: doc.flatten(), title: basename(path).replace(/\.[^.]+$/, '') }
            },
          })
          return 'failure' in r ? { failure: r.failure } : { ok: r }
        },
        (f) =>
          (f.op === RECOGNIZE_TEXT_OP && f.code === 'unavailable' ? ocrAdvice : undefined) ??
          (f.code === 'unavailable' ? APP_ONLY : suggestion(f)),
        true,
      )
  const deep = await deepPicture(picture, target, flags, opened)
  const loses = lossesTo(told.loses, deep)
  const saved: Record<string, unknown> = {
    ...savedAs(target, flags, await qualityStart()),
    ...(deep ? { bits: 16 } : {}),
  }
  const detail: Record<string, unknown> = {
    ops: ops.length,
    ...aliasedDetail(aliased),
    records: result.summary,
    width: picture.width,
    height: picture.height,
    layers: picture.layers.length,
    saved,
  }
  const warnings = (result as { warnings?: Warning[] }).warnings
  const warned = warnings?.length ? { warnings } : {}
  // reads and selections (pickColor, recognizeText, autoEnhance's analyse, the select group) change nothing
  // a file keeps
  const selecting = new Set(imageOps().flatMap((d) => (d.group === 'select' ? [d.op] : [])))
  const reads = (op: unknown) => {
    const o = op as {
      op?: unknown
      analyse?: unknown
      addLayers?: unknown
      replace?: unknown
    } | null
    return (
      o?.op === 'pickColor' ||
      (o?.op === RECOGNIZE_TEXT_OP && !o.addLayers && !o.replace) ||
      (o?.op === 'autoEnhance' && o.analyse === true) ||
      selecting.has(String(o?.op))
    )
  }
  // a batch of only those: the file stays as it is (an animation keeps its frames)
  const readsOnly = out === undefined && ran.length > 0 && ran.every(reads)
  // a batch that only sets the Info of a PNG (and reads) rewrites its text chunks, never its pixels, so
  // an animated PNG or a larger one than the editor opens keeps every other byte; a
  // conversion, a pixel op that applied or --colors encodes the picture
  const infoOnly =
    format === 'png' &&
    target === 'png' &&
    flags.colors === undefined &&
    ran.length > 0 &&
    ran.every((op) => (op as { op?: string } | null)?.op === INFO_OP || reads(op))
  // a crop, a turn or a new size took them (image-editor.md, Kept, not drawn)
  if (picture.layers.some((l) => l.psdKept?.artboard && l.psdKept.moved)) loses.push('artboards')
  const placed = !picture.moved && picture.width === width && picture.height === height
  if (undrawn.includes('guides') && !placed) loses.push('guides')
  if (!infoOnly && !readsOnly)
    warnLosses(ctx, path, target === 'psd' ? loses : [...new Set([...loses, ...undrawn])])
  if (flagBool(args, 'dry-run'))
    return done({
      summary: `dry run: ${applied} op(s) validated, nothing written`,
      detail,
      ...warned,
    })
  if (readsOnly)
    return done({ summary: `read with ${applied} op(s), nothing written`, detail, ...warned })
  const output = resolveOutput(out, ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
  // a .gladimage folder (an existing one, --folder or a path ending in a separator) is
  // written as one (docs/spec/gladimage.md, Folder form)
  const folder =
    target === 'gladimage' && outputForm(out ?? '', output, flagBool(args, 'folder')) === 'folder'
  if (animation && !infoOnly && sameFile(output, path))
    throw new CliError(
      EXIT.usage,
      `${basename(path)} is ${animation}: the command line opens one still picture of it, so writing it back would drop the frames`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion:
          'add --out <other file> for the edited still picture, or edit the frames in a GladOffice Image tab',
      },
    )
  // nor over a file that holds more than a save keeps (image-editor.md, What a file holds
  // beside the picture)
  const dropped = newer ? 'what a newer GladOffice added' : notKept(loses)
  if (dropped && out === undefined && !infoOnly)
    throw new CliError(
      EXIT.usage,
      `${basename(path)} holds content a save does not keep: ${dropped}. Give --out, so the file stays as it is`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: `add --out <file> (--out with the same file and --force replaces it)${
          picture.deep && loses.includes('bits') ? `; ${DEEP_OPS}` : ''
        }`,
      },
    )
  // the smaller picture never goes over the larger file (image-editor.md, Document)
  if (scaled && out === undefined && !infoOnly)
    throw new CliError(
      EXIT.usage,
      `${basename(path)} opened scaled down: give --out, so the file keeps its size`,
      undefined,
      { reason: 'invalid_argument', suggestion: 'add --out <file>' },
    )
  const bytes = infoOnly
    ? (await import('@gladoffice/image-editor/formats/png-info')).withPngInfo(source, picture.info)
    : await encodePicture(picture, target, flags, browser, opened, deep)
  if (folder) detail.gladimage = await writeGladImageFolder(output, bytes)
  else await writeChecked(output, bytes)
  const what = ops.length ? `applied ${applied} op(s) to` : 'wrote'
  return done({
    summary: `${what} ${basename(output)} (${saved.format as string}, ${picture.width} × ${picture.height} px${target === 'psd' || target === 'gladimage' ? `, ${picture.layers.length} layer(s)` : ''})`,
    outputPath: output,
    detail: {
      ...detail,
      hint: 'run `gladoffice image read` to confirm (its preview PNG shows the picture)',
    },
    ...warned,
  })
}

/** the batch; an empty one only with --out (a plain conversion) */
function opsOf(args: ParsedArgs, ctx: CommandContext, converting: boolean): unknown[] {
  const { text, source } = readOpsInput(args, ctx)
  const ops = parseOpsJson(text, source, ctx.warn)
  if (!ops)
    throw new CliError(EXIT.usage, `${source}: expected a non-empty array of ops`, undefined, {
      reason: 'invalid_argument',
    })
  if (ops.length) return ops
  if (converting) return []
  throw new CliError(EXIT.usage, `${source}: an empty batch changes nothing`, undefined, {
    reason: 'invalid_argument',
    suggestion: 'give ops, or --out <file> to write the picture in another format',
  })
}
