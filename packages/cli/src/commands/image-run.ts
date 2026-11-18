// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice image read|apply` (docs/spec/image-editor.md, AI → CLI and MCP): the picture
 * editor's own read and ops on a picture file, everything local. Node has no browser picture
 * codecs, so the formats are those with a decoder in plain JavaScript: PNG (pngjs), PSD with
 * its layers (ag-psd), TIFF (UTIF.js) and TGA in and out, BMP out. Ops that need the app's
 * browser or a model are refused, naming the live tab that can run them, and so are the frames
 * ops: the command line opens and saves no animation.
 */
import { basename } from 'node:path'
import { PNG } from 'pngjs'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { readInput, resolveInput, resolveOutput, writeChecked, extension } from '../fs'
import { parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import type { LayerData } from '@gladoffice/image-editor/codec'
import type { PictureDoc } from '@gladoffice/image-editor/doc'
import type { Need } from '@gladoffice/image-editor/agent'
import { IMAGE_FORMATS } from './image'

const VERBS = ['read', 'apply']

type Format = 'png' | 'psd' | 'tiff' | 'tga' | 'bmp'
/** what each format is written as, by extension */
const BY_EXTENSION: Record<string, Format> = { png: 'png', psd: 'psd', tif: 'tiff', tiff: 'tiff', tga: 'tga', bmp: 'bmp' }
/** the editor's largest side (src/doc.ts MAX_SIDE) */
const MAX_SIDE = 4096

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  if (verb === 'read') return read(file, args, ctx)
  if (verb === 'apply') return apply(file, args, ctx)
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

const text = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))

/** the format of a file's bytes (TGA, which has no signature, by its extension) */
function formatOf(bytes: Uint8Array, path: string): Format | string {
  if (bytes[0] === 0x89 && text(bytes, 1, 4) === 'PNG') return 'png'
  if (text(bytes, 0, 4) === '8BPS') return 'psd'
  if (text(bytes, 0, 4) === 'II*\0' || text(bytes, 0, 4) === 'MM\0*') return 'tiff'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'JPEG'
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP') return 'WebP'
  if (text(bytes, 0, 3) === 'GIF') return 'GIF'
  if (text(bytes, 0, 2) === 'BM') return 'BMP'
  if (text(bytes, 4, 8) === 'ftyp') return 'AVIF or HEIC'
  if (extension(path) === 'tga') return 'tga'
  return extension(path).toUpperCase() || 'this file'
}

const refused = (what: string) =>
  new CliError(EXIT.usage, `cannot read ${what} pictures here: the command line has no browser decoder for them; it reads ${IMAGE_FORMATS}`, undefined, {
    reason: 'unsupported',
    suggestion: 'open the picture in the GladOffice app (Image tab), or convert it to PNG first',
  })

/** the picture as the editor's document: its layers (PSD) or one layer */
async function load(file: string | undefined, ctx: CommandContext): Promise<{ path: string; doc: PictureDoc; format: Format }> {
  const path = resolveInput(file, ctx)
  const bytes = readInput(path)
  const format = formatOf(bytes, path)
  const [{ docFrom }, { blank }] = await Promise.all([
    import('@gladoffice/image-editor/doc'),
    import('@gladoffice/image-editor/pixels'),
  ])
  let layers: LayerData[] | undefined
  let pixels
  try {
    if (format === 'png') {
      const png = PNG.sync.read(Buffer.from(bytes))
      pixels = { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length) }
    } else if (format === 'tiff') pixels = (await import('@gladoffice/image-editor/formats/tiff')).decodeTiff(bytes)
    else if (format === 'tga') pixels = (await import('@gladoffice/image-editor/formats/tga')).decodeTga(bytes)
    else if (format === 'psd') {
      const psd = (await import('@gladoffice/image-editor/formats/psd')).decodePsd(bytes)
      layers = psd.layers
      // PSD's adjustment layers as the editor's
      if (layers.some((l) => l.psd)) layers = (await import('@gladoffice/image-editor/layers/psd')).fromPsd(layers)
      pixels = blank(psd.width, psd.height)
    } else throw refused(format)
  } catch (err) {
    if (err instanceof CliError) throw err
    throw new CliError(EXIT.file, `${basename(path)}: not a readable ${format.toUpperCase()} picture (${(err as Error).message})`, undefined, {
      reason: 'invalid_file',
    })
  }
  const { width, height } = pixels
  if (width > MAX_SIDE || height > MAX_SIDE)
    throw new CliError(EXIT.usage, `${basename(path)} is ${width} × ${height} px: the picture editor takes at most ${MAX_SIDE} px a side`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'scale the picture down first',
    })
  const doc = docFrom({ pixels, type: format, ...(layers ? { layers } : {}) }, 'Background')
  // masks, blend modes, groups and adjustment layers composite (and merge) through the layer model, as in the app
  if (doc.advanced) (await import('@gladoffice/image-editor/layers/model')).install(doc)
  return { path, doc, format }
}

/** the picture's bytes in `format` (PSD keeps the layers; the others are flattened) */
async function encode(doc: PictureDoc, format: Format): Promise<Uint8Array> {
  const flat = doc.flatten()
  if (format === 'png') {
    const png = new PNG({ width: flat.width, height: flat.height })
    png.data = Buffer.from(flat.data.buffer, flat.data.byteOffset, flat.data.length)
    return new Uint8Array(PNG.sync.write(png))
  }
  if (format === 'tiff') return (await import('@gladoffice/image-editor/formats/tiff')).encodeTiff(flat)
  if (format === 'tga') return (await import('@gladoffice/image-editor/formats/tga')).encodeTga(flat)
  if (format === 'bmp') return (await import('@gladoffice/image-editor/formats/bmp')).encodeBmp(flat)
  const [{ encodePsd }, { forPsd }] = await Promise.all([
    import('@gladoffice/image-editor/formats/psd'),
    import('@gladoffice/image-editor/layers/psd'),
  ])
  const layers: LayerData[] = doc.layers.map((l, i) => ({
    id: l.id,
    name: l.name,
    visible: l.visible,
    opacity: l.opacity,
    pixels: l.pixels,
    ...(l.blend ? { blend: l.blend } : {}),
    ...(l.kind ? { kind: l.kind } : {}),
    ...(l.parent !== undefined ? { parent: l.parent } : {}),
    ...(l.folded ? { folded: l.folded } : {}),
    ...(l.adjustment ? { adjustment: l.adjustment } : {}),
    ...(l.mask ? { mask: { visible: l.mask.visible, pixels: l.mask.pixels } } : {}),
    ...(i === doc.active ? { active: true as const } : {}),
  }))
  return encodePsd(await forPsd(layers, doc.width, doc.height), doc.width, doc.height, flat)
}

async function read(file: string | undefined, args: ParsedArgs, ctx: CommandContext): Promise<CommandResult> {
  const { path, doc, format } = await load(file, ctx)
  const { readImage, READ_SECTIONS } = await import('@gladoffice/image-editor/agent')
  const section = flagString(args, 'section')
  if (section !== undefined && !(READ_SECTIONS as readonly string[]).includes(section))
    throw new CliError(EXIT.usage, `--section must be one of ${READ_SECTIONS.join(', ')}`, { supported: [...READ_SECTIONS] }, {
      reason: 'invalid_argument',
    })
  const head = `${basename(path)}: ${format.toUpperCase()}, ${doc.width} × ${doc.height} px, ${doc.layers.length} layer(s)`
  const body = readImage(doc, section as (typeof READ_SECTIONS)[number] | undefined)
  if (flagBool(args, 'json'))
    return { summary: head, detail: { format, width: doc.width, height: doc.height, layers: doc.layers.length, text: body } }
  return { summary: `${head}\n${body}` }
}

/** where a refused op can run instead */
const elsewhere = (need: Need, needText: (need: Need) => string) =>
  `${needText(need)}; with the picture open in a GladOffice Image tab, connect it with live_connect and run the same ops there with live_tab_execute (tool image_apply)`

function suggestion(f: OpFailure): string {
  switch (f.reason) {
    case 'unknown_op':
      return f.did_you_mean
        ? `did you mean "${f.did_you_mean}"? (\`gladoffice guide image\` lists every op), then resend the whole batch`
        : 'run `gladoffice guide image` for the op list, then resend the whole batch'
    case 'target_not_found':
      return 'run `gladoffice image read <file>` for the current layers, then resend the whole batch'
    default:
      return `fix op ${f.index} to match its usage line (detail.failures[].usage), then resend the whole batch`
  }
}

async function apply(file: string | undefined, args: ParsedArgs, ctx: CommandContext): Promise<CommandResult> {
  const { path, doc, format } = await load(file, ctx)
  const { text: opsText, source } = readOpsInput(args, ctx)
  const ops = parseOpsArray(opsText, source)
  const out = flagString(args, 'out')
  // the output's format, checked before anything runs
  let target: Format = format
  if (out !== undefined) {
    const wanted = BY_EXTENSION[extension(out)]
    if (!wanted)
      throw new CliError(EXIT.usage, `--out must end in .png, .psd, .tif, .tiff, .tga or .bmp (${IMAGE_FORMATS})`, undefined, {
        reason: 'invalid_argument',
      })
    target = wanted
  }
  const [{ applyImageOps, needText }, { imageOpCatalog }] = await Promise.all([
    import('@gladoffice/image-editor/agent'),
    import('../formats/image'),
  ])
  // the ops the app runs but the command line cannot (the frames ops: no animation is opened here)
  const refusedOps = new Map((await imageOpCatalog()).ops.filter((e) => e.available === false).map((e) => [e.op, e.reason!]))
  const names = ops.map((op) => String((op as { op?: unknown } | null)?.op))
  const index = names.findIndex((name) => refusedOps.has(name))
  const result =
    index >= 0
      ? { failure: { index, op: names[index]!, error: `${names[index]}: ${refusedOps.get(names[index]!)}`, reason: 'op_rejected' as const } }
      : await applyImageOps(doc, ops, { unavailable: (need) => elsewhere(need, needText) })
  if ('failure' in result) {
    const f = result.failure
    throw new CliError(
      EXIT.usage,
      `op ${f.index} (${f.op}) rejected: ${f.error}`,
      {
        failures: [f],
        batch: { total: ops.length, applied: 0, failed: 1, skipped: ops.length - f.index - 1 },
      },
      {
        reason: f.reason,
        suggestion:
          index >= 0 ? 'run this op in a GladOffice Image tab (live_connect, then live_tab_execute with image_apply), or leave it out of the batch' : suggestion(f),
      },
    )
  }
  const detail = { ops: ops.length, records: result.summary, width: doc.width, height: doc.height, layers: doc.layers.length }
  const warned = result.warnings ? { warnings: result.warnings } : {}
  if (flagBool(args, 'dry-run')) return { summary: `dry run: ${ops.length} op(s) validated, nothing written`, detail, ...warned }
  const output = resolveOutput(out, ctx, { fallback: path, force: flagBool(args, 'force'), fresh: out !== undefined })
  await writeChecked(output, await encode(doc, target))
  return {
    summary: `applied ${ops.length} op(s) to ${basename(output)} (${doc.width} × ${doc.height} px${target === 'psd' ? `, ${doc.layers.length} layer(s)` : ''})`,
    outputPath: output,
    detail: { ...detail, next: 'run `gladoffice image read` to confirm' },
    ...warned,
  }
}
