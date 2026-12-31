// SPDX-License-Identifier: Apache-2.0
/**
 * The image editor's op catalogue for `gladoffice guide image` and the MCP `image_apply`
 * schema (docs/spec/image-editor.md, AI → Guide): the same definitions the editor's
 * validator uses (packages/image-editor/src/agent/catalog.ts).
 */
import { colorizeShipped } from '@gladoffice/cutout/folder'
import { imageOpCatalogBody, imageOps, needText, type Need } from '@gladoffice/image-editor/agent'
import { cutoutModelDir, pictureLibrary } from '../resources'
import {
  FIELD_NOTATION,
  groupExamples,
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type JsonSchema,
  type OpCatalog,
  type OpEntry,
} from '../op-catalog'

const cached = new Map<string, OpCatalog>()

/** the ops the cut-out model runs here when this install has it (`@gladoffice/cutout/node`) */
const SUBJECT_OPS = new Set(['selectSubject', 'removeBackground', 'blurBackground'])

// Colorize is named only when the build ships it (docs/spec/image-editor.md, Colorize)
const pictureGuide = (colorize: boolean) =>
  '`removeBackground` and `blurBackground` run the cut-out model here, on this machine, and `smartDenoise` the denoise model when it is installed (slow: minutes for a photo). ' +
  '`recognizeText` (OCR) runs here too, and alone leaves the file as it is (with `replace` its text becomes text layers in the nearest GladOffice fonts: for clean graphics such as posters, screenshots and exports, not for photographs); `gladoffice image read <file> --ocr` gives the words with pixel boxes. ' +
  (colorize ? '`upscale` and `colorize` run' : '`upscale` runs') +
  ' in the app: with the picture open in a GladOffice Image tab, connect with `live_connect` and use `live_tab_execute` with `image_apply`.'

/** why the frames ops do not run here (`gladoffice image apply` refuses them with it) */
const FRAMES_REFUSED =
  'the command line opens and saves no animation (GIF, APNG or WebP frames); with the animation open in a GladOffice Image tab, connect it with live_connect and run the op there with live_tab_execute (tool image_apply)'

/** why an op that needs the app's browser, a model or the image library does not run here */
const needRefused = (need: Need, colorize: boolean) =>
  `${needText(need, colorize)}; with the picture open in a GladOffice Image tab, connect it with live_connect and run the op there with live_tab_execute (tool image_apply)`

const CUTOUT_HERE = 'needs the cut-out model, which runs here, on this machine'
const DENOISE_HERE =
  'needs the denoise model, which runs here, on this machine, when its release pack is installed'

const OCR_HERE =
  "here the default language is English, and a language's data is downloaded once from gladoffice.com"

/** the text op here: drawn by resvg in GladOffice fonts (formats/image-text.ts) */
const TEXT_HERE =
  'drawn here in GladOffice fonts only (sans-serif and serif included); vertical text runs in the app'

const INSERT_FILE_ONLY = 'a picture file (its path) as a new layer, scaled down to fit and centred'

/**
 * The catalogue; without the image library (`pictures` false) insertPicture names no library
 * picture (docs/spec/ai.md, Without the image library).
 */
function catalogFor(pictures: boolean, colorize = colorizeShipped()): OpCatalog {
  const key = `${pictures}:${colorize}`
  let catalog = cached.get(key)
  if (!catalog) {
    const all = imageOpCatalogBody(colorize)
    const needs = new Map(
      imageOps(colorize).flatMap((d) => (d.needs ? [[d.op, d.needs] as const] : [])),
    )
    const cutout = cutoutModelDir() !== null
    // the frames ops and the ops that need the app are the app's: the command line opens and
    // saves no animation and runs no upscale or colorize model or text editing; the cut-out
    // model, the text op and text recognition run here too. smartDenoise is listed on every machine (its release pack
    // may be missing here): image-run.ts refuses it when it runs without the model
    const body = {
      ...all,
      ops: all.ops.map((e): OpEntry => {
        if (e.group === 'frames') return { ...e, available: false, reason: FRAMES_REFUSED }
        const need = needs.get(e.op)
        // the shared note says where the app runs the model; here it runs in this process
        const here = (where: string) => ({
          ...e,
          note: e.note?.replace(needText('model', colorize), where),
        })
        if (cutout && SUBJECT_OPS.has(e.op)) return here(CUTOUT_HERE)
        if (e.op === 'smartDenoise') return here(DENOISE_HERE)
        if (e.op === 'text') return { ...e, note: `${e.note}; ${TEXT_HERE}` }
        if (need === 'ocr') return { ...e, note: `${e.note}; ${OCR_HERE}` }
        if (!need) return e
        return { ...e, available: false, reason: needRefused(need, colorize) }
      }),
    }
    // insertPicture takes a picture file's path here, and a library picture's id only with the library
    catalog = withFingerprint(
      pictures
        ? body
        : {
            ...body,
            ops: body.ops.map((e) =>
              e.op === 'insertPicture' ? { ...e, note: INSERT_FILE_ONLY } : e,
            ),
          },
    )
    cached.set(key, catalog)
  }
  return catalog
}

export async function imageOpCatalog(pictures = pictureLibrary() !== null): Promise<OpCatalog> {
  return catalogFor(pictures)
}

const INTRO = [
  'Image ops (`gladoffice image apply --ops`): a JSON array; every entry has "op". A batch is strict by default (one rejected op changes nothing); best-effort mode applies the ops before the first rejected one and reports it, as later ops act on what the ones before them left; in the app it is one undo step.',
  'Layers are numbered from the bottom (#0, as `gladoffice image read <file>` lists them); an op changes the active layer, or the one given as "layer". Adjustments, filters, fills and gradients keep to the selection when there is one. Coordinates are picture pixels from the top-left corner; colours are #rrggbb (foreground and background where allowed).',
  'A file may hold more than the picture shows. `image read` warns `content_not_kept` for what a save drops (`image apply` then needs --out) and `content_not_shown` for what a PSD keeps though no picture shows it (Fill opacity, artboards, effects not drawn); a crop, a turn or a new size drops the artboards.',
  FIELD_NOTATION,
]

/**
 * The guide prints each op's typed fields and their ranges: the MCP tool lists the ops by
 * name only. `pictures`: whether the image library is here (`catalogFor`).
 */
export function imageGuideText(group?: string, pictures = pictureLibrary() !== null): string {
  const colorize = colorizeShipped()
  const catalog = catalogFor(pictures, colorize)
  const typed = {
    ...catalog,
    ops: catalog.ops.map((e) =>
      e.schema ? { ...e, signature: signatureFromSchema(e.schema) } : e,
    ),
  }
  const lines = [...INTRO, '']
  if (!group) {
    lines.push('Groups (`gladoffice guide image <group>` prints one with its fields):')
    for (const g of catalog.groups)
      lines.push(
        `  ${g.name}: ${g.summary ?? ''} (${g.ops.join(', ')})${g.name === 'picture' ? ` ${pictureGuide(colorize)}` : ''}`,
      )
    return lines.join('\n')
  }
  if (group === 'picture') lines.push(pictureGuide(colorize), '')
  for (const line of renderGroups(typed, group)) {
    lines.push(line)
    // the ranges and choices of each field under its op (an op of the app only: its fields too,
    // for live_tab_execute)
    const op = /^ {2}(\S+) (?:\{|— )/.exec(line)?.[1]
    const entry = op ? typed.ops.find((e) => e.op === op) : undefined
    if (entry?.available === false) {
      lines.push(`    fields: ${entry.signature.replaceAll('\n', '\n    ')}`)
      if (entry.note) lines.push(`    — ${entry.note}`)
    }
    const schema = entry?.schema
    for (const [key, field] of Object.entries(schema?.properties ?? {}) as [string, JsonSchema][])
      if (field.description) lines.push(`      ${key}: ${field.description}`)
  }
  lines.push(...groupExamples(catalog, group))
  return lines.join('\n')
}
