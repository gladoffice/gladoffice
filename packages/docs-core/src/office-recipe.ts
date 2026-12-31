// SPDX-License-Identifier: Apache-2.0
/**
 * A batch recipe's Office steps on one package (docs/spec/conversions.md, 10.9): the page and the
 * command line, which open the file and write pictures their own way, share it.
 */
import {
  defaultSectPrXml,
  parseDocx,
  saveDocx,
  type PictureWatermarkSpec,
} from '@gladoffice/docx-engine'
import { repairPackage } from '@gladoffice/ooxml-repair'
import { hasSignature } from '@gladoffice/ooxml-repair/has-signature'
import {
  HIDDEN_DATA_DEFAULTS,
  jpegOrientation,
  removeHiddenData,
  type Kind,
} from '@gladoffice/ooxml-repair/hidden-data'
import { assertOfficeZip } from '@gladoffice/ooxml-repair/office-zip'
import { Pkg } from '@gladoffice/ooxml-repair/pkg'
import { dataUrlBytes, toBase64 } from '@gladoffice/platform/base64'
import { sniffMagic } from '@gladoffice/platform/magic'
import { completeStep, type RecipeOptions, type RecipeStep } from '@gladoffice/platform/recipes'
import { imageSizeFromBytes } from '@gladoffice/pptx-render/image-dpi'
import { replaceOfficeText } from './office-replace'

export interface OfficeRecipeEnv {
  /** a picture after picture steps, written as `ext`; undefined when it cannot be read */
  picture(
    bytes: Uint8Array,
    name: string,
    steps: readonly RecipeStep[],
    ext: string,
  ): Promise<Uint8Array | undefined>
  signal?: AbortSignal | undefined
}

/** what the shells say in their own words */
export type OfficeNote =
  | { code: 'notFound'; find: string }
  | { code: 'left'; find: string; n: number }
  | { code: 'signature' }

/** a smaller picture is not worth its loss */
const SMALL = 50_000

/** The pictures whose pixels are their size on the page: tiled fills and a sheet's background. */
function tiledPictures(pkg: Pkg): Set<string> {
  const tiled = new Set<string>()
  const decoder = new TextDecoder()
  for (const part of pkg.parts()) {
    const pictures = pkg.rels(part).filter(({ type }) => type === 'image')
    if (!pictures.length || !/\.(?:xml|vml)$/i.test(part)) continue
    const marks = decoder
      .decode(pkg.bytesOf(part))
      .match(/<(\w+:)?blipFill\b[\s\S]*?<\/\1?blipFill>|<(?:\w+:)?picture\b[^>]*>|<v:fill\b[^>]*>/g)
      ?.filter((mark) => /<(?:\w+:)?(?:tile\b|picture\b)|\stype="tile"/.test(mark))
      .join('')
    for (const { id, part: picture } of pictures) if (marks?.includes(`"${id}"`)) tiled.add(picture)
  }
  return tiled
}

async function compress(
  bytes: Uint8Array,
  kind: Kind,
  options: RecipeOptions,
  { picture: change, signal }: OfficeRecipeEnv,
): Promise<Uint8Array> {
  const pkg = Pkg.open(bytes)
  const tiled = tiledPictures(pkg)
  const { size, quality } = options
  const fit = completeStep('image-resize', { mode: 'fit', width: size, height: size })
  const lower = completeStep('image-compress', { quality })
  for (const part of pkg.parts()) {
    const stem = /\/media\/([^/]+)\.\w+$/i.exec(part)?.[1]
    const picture = pkg.bytesOf(part)!
    if (!stem || picture.length < SMALL || tiled.has(part)) continue
    // some programs name a JPEG .png
    const ext = { png: 'png', jpeg: 'jpg' }[sniffMagic(picture)?.id ?? '']
    if (!ext || (ext === 'jpg' && jpegOrientation(picture) !== 1)) continue
    signal?.throwIfAborted()
    const steps = ext === 'png' ? [fit] : [fit, lower]
    const made = await change(picture, `${stem}.${ext}`, steps, ext)
    if (made && made.length < picture.length) pkg.write(part, made)
  }
  const saved = await pkg.save(kind)
  return saved.length < bytes.length ? saved : bytes
}

/** a logo as a picture that Word holds: it has no WebP */
async function logoOf(url: string, env: OfficeRecipeEnv): Promise<PictureWatermarkSpec['image']> {
  const given = dataUrlBytes(url)
  const jpeg = url.startsWith('data:image/jpeg')
  const bytes = url.startsWith('data:image/webp')
    ? await env.picture(given, 'logo.webp', [], 'png')
    : given
  const size = bytes && imageSizeFromBytes(bytes)
  if (!size) throw new Error('the logo is not a readable picture')
  return {
    base64: toBase64(bytes),
    mime: jpeg ? 'image/jpeg' : 'image/png',
    widthPx: size.w,
    heightPx: size.h,
  }
}

async function watermark(
  bytes: Uint8Array,
  options: RecipeOptions,
  env: OfficeRecipeEnv,
): Promise<Uint8Array> {
  const doc = await parseDocx(bytes)
  const blocks = doc.blocks.flatMap(({ hidden, docxIndex }) =>
    hidden || docxIndex === null ? [] : [{ kind: 'original' as const, docxIndex }],
  )
  // the engine puts the mark in the headers of the sections there are
  const closed = doc.blocks.some((b) => b.hidden && b.originalXml?.includes('<w:sectPr'))
  const saved = await saveDocx(doc, blocks, {
    ...(closed ? {} : { trailingSectPr: defaultSectPrXml() }),
    watermark:
      options.mark === 'logo'
        ? { image: await logoOf(options.logo as string, env) }
        : {
            text: (options.text as string).trim(),
            colorHex: (options.color as string).slice(1),
            opacity: (options.opacity as number) / 100,
            diagonal: options.layout === 'diagonal',
          },
  })
  return repairPackage(saved, 'docx', { input: null, convertPicture: null })
}

/** The file after a recipe's Office steps, and what they could not do. */
export async function runOfficeSteps(
  source: Uint8Array,
  kind: Kind,
  steps: readonly RecipeStep[],
  env: OfficeRecipeEnv,
): Promise<{ bytes: Uint8Array; notes: OfficeNote[] }> {
  await assertOfficeZip(source, kind)
  let bytes = source
  const notes: OfficeNote[] = []
  for (const { step, options } of steps) {
    env.signal?.throwIfAborted()
    if (step === 'office-clean') bytes = await removeHiddenData(bytes, kind, HIDDEN_DATA_DEFAULTS)
    else if (step === 'office-compress') bytes = await compress(bytes, kind, options, env)
    else if (step === 'word-watermark') bytes = await watermark(bytes, options, env)
    else if (step === 'office-replace') {
      const find = options.find as string
      const { replaced, left, ...done } = await replaceOfficeText(bytes, kind, {
        find,
        replace: options.replace as string,
        matchCase: options.case === 'match',
      })
      bytes = done.bytes
      if (left) notes.push({ code: 'left', find, n: left })
      else if (!replaced) notes.push({ code: 'notFound', find })
    }
  }
  if (bytes !== source && hasSignature(source)) notes.push({ code: 'signature' })
  return { bytes, notes }
}
