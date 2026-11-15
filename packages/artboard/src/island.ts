// SPDX-License-Identifier: Apache-2.0
// The shell runs the design editor as an island (one iframe per document): the
// editor keeps its state in module-level stores, so each document needs its own
// JavaScript realm. The template library loads with it, never with the shell; the
// design-item service and picker data come from the host (apps/web/src/style-service.ts).
// The template library and PowerPoint come through the capabilities the host registers
// first (apps/web/src/artboard-island.ts; docs/spec/architecture.md, Artboard capabilities).
import type { agentPanelErrorKey } from '@gladoffice/ai-web/agent-panel'
import type { EditorContext } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import { FEATURE_3D } from '@gladoffice/platform/features'
import type { SemanticRequest } from './export/semantic'
import { pptx, templates } from './host/capabilities'
import type { ArtboardDocument } from './types'
import type { ArtboardEditorContext, ArtboardEditorHandle, PptxImport } from './mount'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext & Pick<ArtboardEditorContext, 'design' | 'stylePicker'>,
): Promise<ArtboardEditorHandle> {
  const [{ mountEditor: mount }, { templateLibrary }] = await Promise.all([
    import('./mount'),
    templates(),
  ])
  return mount(container, {
    ...context,
    templates: templateLibrary,
    askAi,
    toPptx,
    fromPptx,
    convertToPptx,
    canConvertFromPptx: async (to) =>
      (await import('@gladoffice/office-convert')).available('pptx', to),
    convertFromPptx: (bytes, to, options) => convertPresentation(bytes, 'pptx', to, options),
    // the 3D editor's model library over the editor, in its theme (scene3d-embed.md); none
    // with the 3D switch off (scene3d.md, Feature switch)
    pickLibraryModel: FEATURE_3D
      ? () =>
          import('./mount').then(({ pickFromLibrary }) =>
            pickFromLibrary({
              lang: context.lang,
              target: container.querySelector<HTMLElement>('.gladoffice-artboard') ?? container,
              accent: 'var(--color-brand-600)',
            }),
          )
      : undefined,
  })
}

/**
 * A .ppt, .odp or .key, or a Visio or Publisher file, as .pptx: the office converter loads
 * only when such a file opens.
 */
const convertToPptx: NonNullable<ArtboardEditorContext['convertToPptx']> = (bytes, from, options) =>
  convertPresentation(bytes, from, 'pptx', options)

/** One presentation format to another through the office converter, loaded on use. */
async function convertPresentation(
  bytes: Uint8Array,
  from: 'ppt' | 'odp' | 'key' | 'vsdx' | 'vsd' | 'pub' | 'pptx',
  to: 'ppt' | 'odp' | 'pptx',
  options: Parameters<NonNullable<ArtboardEditorContext['convertToPptx']>>[2],
): Promise<Uint8Array> {
  const [{ convert, ConverterUnavailableError }, { ConverterUnavailable }] = await Promise.all([
    import('@gladoffice/office-convert'),
    import('./mount'),
  ])
  try {
    const result = await convert(bytes.slice(), from, to, options)
    if (result.format !== to) throw new Error(`The converter returned ${result.format}.`)
    return result.bytes
  } catch (error) {
    if (error instanceof ConverterUnavailableError) throw new ConverterUnavailable({ cause: error })
    throw error
  }
}

type Picture = { bytes: Uint8Array; ext: string } | null

/** Decoded pictures of the last export: a .pptx tab rebuilds its file on every save. */
let pictures = new Map<string, Promise<Picture>>()

/**
 * A deck as PowerPoint, its pictures from the document itself (nothing is fetched). A
 * shader background goes as its still frame, rendered here in the browser
 * (docs/spec/motion.md, 9.14).
 */
async function toPptx(doc: ArtboardDocument) {
  const [{ exportPptx }, { withShaderStills }] = await Promise.all([
    pptx(),
    import('./animation/shader-still'),
  ])
  const previous = pictures
  pictures = new Map()
  const { bytes, notice } = await exportPptx(await withStills(withShaderStills(doc)), {
    loadImage: (src) => {
      const picture = previous.get(src) ?? pictures.get(src) ?? loadPicture(src)
      pictures.set(src, picture)
      return picture
    },
  })
  return { bytes: await officeRepaired(bytes), skipped: notice.length }
}

/** Animated SVG pictures' still PNGs of earlier saves, by their still SVG. */
const stillPngs = new Map<string, Promise<string | null>>()

/**
 * The deck with each animated SVG picture as its still PNG only, with no SVG beside it:
 * whether PowerPoint honours the file's own style rules is unknown (docs/spec/svg-editor.md,
 * Still media).
 */
async function withStills(doc: ArtboardDocument): Promise<ArtboardDocument> {
  const [{ withArtworkStills }, { withBakedFilters, bakeFilterInBrowser }] = await Promise.all([
    import('./media/artwork'),
    import('./export/filter-bake'),
  ])
  // PowerPoint has no picture filters: a filtered picture goes with them drawn in
  // (docs/spec/pptx-mapping.md, Export)
  const filtered = await withBakedFilters(doc, bakeFilterInBrowser)
  return withArtworkStills(filtered, (still) => {
    let png = stillPngs.get(still)
    if (!png) {
      png = rasterizeSvg(still).then((picture) =>
        picture ? `data:image/png;base64,${toBase64(picture.bytes)}` : null,
      )
      stillPngs.set(still, png)
    }
    return png
  })
}

/** The last step of every PowerPoint save (docs/spec/architecture.md, Office compatibility on save). */
async function officeRepaired(bytes: Uint8Array): Promise<Uint8Array> {
  const { repairPackage } = await import('@gladoffice/ooxml-repair')
  return repairPackage(bytes, 'pptx')
}

/** PowerPoint before Microsoft 365 cannot show webp, nor before 2016 SVG: both become PNG
 * (pptx-artboard writes an SVG's own markup beside its PNG, as asvg:svgBlip). */
async function loadPicture(src: string): Promise<Picture> {
  if (src.startsWith('data:image/svg+xml')) return rasterizeSvg(src)
  const { loadDataUrl } = await pptx()
  const image = await loadDataUrl(src)
  if (image?.ext !== 'webp') return image
  const bitmap = await createImageBitmap(new Blob([image.bytes.slice()], { type: 'image/webp' }))
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  const png = await canvas.convertToBlob({ type: 'image/png' })
  return { bytes: new Uint8Array(await png.arrayBuffer()), ext: 'png' }
}

/** A .pptx as a deck; metafiles are drawn by the Docs engine's converter. */
async function fromPptx(bytes: Uint8Array, name: string): Promise<PptxImport> {
  const [
    { importPptx, createFontDecodeWorker, createPptxSaveWorker },
    { pptxSaver },
    { unavailableFamilies },
    { registerDeckFonts },
    { decodeFontsOffPage },
    { fillDeco },
  ] = await Promise.all([
    pptx(),
    import('./pptx/pptxSaver'),
    import('./fonts/loader'),
    import('./fonts/deck-fonts'),
    import('./pptx/decodeFonts'),
    import('./utils/deco'),
  ])
  const { doc, report, source, fonts } = await importPptx(bytes, {
    name,
    rasterize: rasterizeMetafile,
    decodeFonts: decodeFontsOffPage(createFontDecodeWorker),
  })
  // decoration kinds where the inference is sure, so a visual style can restyle the deck
  fillDeco(doc)
  // the deck's own fonts, before anything draws (and before the missing-font list)
  await registerDeckFonts(fonts)
  // each save writes onto the previous one, in a worker so a large deck does not freeze
  const saver = pptxSaver({ bytes, source, snapshot: doc }, loadPicture, createPptxSaveWorker)
  return {
    doc,
    loaded: (loaded) => saver.loaded(loaded),
    save: async (current) => {
      const saved = await saver.save(await withStills(current))
      return { ...saved, bytes: await officeRepaired(saved.bytes) }
    },
    report: {
      compat: report.compat.map(({ code, slide }) => ({ code, slide })),
      items: report.items.map(({ code, severity, slide, count }) => ({
        code,
        severity,
        slide,
        count,
      })),
      fonts: await unavailableFamilies(doc),
    },
  }
}

/** EMF, WMF and TIFF, which browsers cannot show, as PNG data URLs. */
async function rasterizeMetafile(bytes: Uint8Array, ext: string): Promise<string | null> {
  if (/^tiff?$/.test(ext)) {
    const { tiffToDataUrl } = await import('@gladoffice/docx-engine/tiff')
    return tiffToDataUrl(bytes)
  }
  if (!/^(emf|wmf|emz|wmz)$/.test(ext)) return null
  try {
    const { metafileToDataUrl } = await import('@gladoffice/docx-engine/metafile')
    return await metafileToDataUrl(bytes, `image/x-${ext}`)
  } catch {
    return null
  }
}

/** An SVG picture's PNG fallback for PowerPoint, at twice its size, its text in its fonts. */
async function rasterizeSvg(src: string) {
  const [{ canvasAtTwice }, { artworkFonts }] = await Promise.all([
    import('./utils/canvasAtTwice'),
    import('./media/artwork'),
  ])
  const canvas = await canvasAtTwice(await artworkFonts(src))
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  return png ? { bytes: new Uint8Array(await png.arrayBuffer()), ext: 'png' } : null
}

/**
 * One request to the user's own provider, loaded only when asked. A failure is told in
 * the UI language with the AI panel's own messages; the provider's text never shows.
 */
export async function askAi(request: SemanticRequest): Promise<string> {
  const { complete, getConfiguration, ProviderError } = await import('@gladoffice/ai-web')
  const config = await getConfiguration()
  if (!config) throw await aiFailure('providerUnavailable')
  try {
    const reply = await complete(config, {
      system: request.system,
      messages: [
        { role: 'user', text: request.text, images: request.image ? [request.image] : undefined },
      ],
      // a reasoning model spends much of it thinking before the HTML file
      maxTokens: 32_000,
    })
    return reply.text
  } catch (error) {
    const { agentPanelErrorKey } = await import('@gladoffice/ai-web/agent-panel')
    throw await aiFailure(agentPanelErrorKey(error instanceof ProviderError ? error.kind : null))
  }
}

async function aiFailure(key: 'providerUnavailable' | ReturnType<typeof agentPanelErrorKey>) {
  const [{ createAgentPanelLocale }, { locale }] = await Promise.all([
    import('@gladoffice/ai-web/agent-panel-locale'),
    import('./i18n/locale.svelte'),
  ])
  const strings = createAgentPanelLocale()
  await strings.changeLanguage(locale.current)
  return new Error(strings.snapshot.strings[key])
}
