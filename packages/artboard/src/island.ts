// SPDX-License-Identifier: Apache-2.0
// The shell runs the design editor as an island (one iframe per document): the
// editor keeps its state in module-level stores, so each document needs its own
// JavaScript realm. The template library loads with it, never with the shell; the
// design-item service and picker data come from the host (apps/web/src/style-service.ts).
// The template library and PowerPoint come through the capabilities the host registers
// first (apps/web/src/artboard-island.ts; docs/spec/architecture.md, Artboard capabilities).
import type { agentPanelErrorKey } from '@gladoffice/ai-web/agent-panel'
import type { EditorContext } from '@gladoffice/platform'
import { isCompositionFile, isPptx } from './export/formats'
import { warmGladWorker } from './export/glad-worker'
import type { SemanticAsk } from './export/semantic'
import { pptxOpen, templates } from './host/capabilities'
import { loadPicture, officeRepaired, toPptx, withStills } from './export/pptx-file'
import type { ArtboardEditorContext, ArtboardEditorHandle, PptxImport } from './mount'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext & Pick<ArtboardEditorContext, 'design' | 'stylePicker'>,
): Promise<ArtboardEditorHandle> {
  const { file } = context
  // the file's worker loads while the editor boots (quality.md, Saves and opens off the
  // page); no import() of the island's own here: each one counts in Slides' first open
  if (file && isPptx(file)) {
    void pptxOpen()
      .then((m) => m.warmPptxImport())
      .catch(() => {})
  } else if (file && /\.glad$/i.test(file.name) && !isCompositionFile(file)) {
    try {
      warmGladWorker()
    } catch {}
  }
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
    // the 3D editor's model library over the editor, in its theme (scene3d-embed.md); also
    // with the 3D switch off, for the 3D model element and the 3D model fly-through (fly-through.md, 3.2)
    pickLibraryModel: () =>
      import('./mount').then(({ pickFromLibrary }) =>
        pickFromLibrary({
          lang: context.lang,
          target: container.querySelector<HTMLElement>('.gladoffice-artboard') ?? container,
          accent: 'var(--color-brand-600)',
        }),
      ),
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
  const [{ convert, ConverterUnavailableError, refusalIn }, { ConverterUnavailable }, { locale }] =
    await Promise.all([
      import('@gladoffice/office-convert'),
      import('./mount'),
      import('./i18n/locale.svelte'),
    ])
  try {
    const result = await convert(bytes.slice(), from, to, options)
    if (result.format !== to) throw new Error(`The converter returned ${result.format}.`)
    return result.bytes
  } catch (error) {
    if (error instanceof ConverterUnavailableError) throw new ConverterUnavailable({ cause: error })
    throw await refusalIn(locale.current, error)
  }
}

/** A .pptx as a deck; metafiles are drawn by the Docs engine's converter. */
async function fromPptx(
  bytes: Uint8Array,
  name: string,
  progress?: (n: number, count: number) => void,
): Promise<PptxImport> {
  const [
    { importPptxOffThread, createPptxSaveWorker },
    { pptxSaver },
    { deckFontSubstitutions },
    { registerDeckFonts },
    { fillDeco },
  ] = await Promise.all([
    pptxOpen(),
    import('./pptx/pptxSaver'),
    import('./fonts/loader'),
    import('./fonts/deck-fonts'),
    import('./utils/deco'),
  ])
  const { doc, report, source, fonts } = await importPptxOffThread(bytes, {
    name,
    ...(progress ? { progress } : {}),
  })
  // decoration kinds where the inference is sure, so a visual style can restyle the deck
  fillDeco(doc)
  // the deck's own fonts, before anything draws (and before the missing-font list)
  await registerDeckFonts(fonts)
  // each save writes onto the previous one, in a worker so a large deck does not freeze
  // the deck's own pictures stay as they are; one added since loses its camera data
  // (docs/spec/office-hidden-data.md)
  let original = doc
  let own: Set<string> | undefined
  const picture = async (src: string) => {
    const loaded = await loadPicture(src)
    return own?.has(src) ? loaded : (await import('./export/picture-metadata')).upright(loaded)
  }
  const saver = pptxSaver({ bytes, source, snapshot: doc }, picture, createPptxSaveWorker)
  return {
    doc,
    loaded: (loaded) => saver.loaded((original = loaded)),
    objects: saver.objects,
    save: async (current) => {
      const { stringsOf, inlineBlobImages } = await import('./export/picture-metadata')
      const deck = await inlineBlobImages(await withStills(current), (own ??= stringsOf(original)))
      const saved = await saver.save(deck)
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
    },
    // the font pass of the same import, for the font notice (fonts.md)
    fonts: await deckFontSubstitutions(doc),
  }
}

/**
 * One request to the user's own provider, loaded only when asked. A failure is told in
 * the UI language with the AI panel's own messages; the provider's text never shows. `at`:
 * the settings' generation at the click (`aiGenerationNow`); a change since sends nothing.
 */
export async function askAi(ask: SemanticAsk, at?: number): Promise<string> {
  const { complete, getAgentAccess, withUsableConfiguration, ProviderError } =
    await import('@gladoffice/ai-web')
  let reply: string | null
  try {
    // only a usable configuration, the one of the click; a settings change aborts the request
    reply = await withUsableConfiguration(async (config, signal) => {
      if (at !== undefined && getAgentAccess().generation !== at) return null
      const request = typeof ask === 'function' ? await ask() : ask
      const messages = [
        { role: 'user' as const, text: request.text, images: request.image && [request.image] },
      ]
      // a reasoning model spends much of it thinking before the HTML file
      const body = { system: request.system, messages, maxTokens: 32_000 }
      return (await complete(config, body, { signal })).text
    })
  } catch (error) {
    const { agentPanelErrorKey } = await import('@gladoffice/ai-web/agent-panel')
    throw await aiFailure(agentPanelErrorKey(error instanceof ProviderError ? error.kind : null))
  }
  if (reply === null) throw await aiFailure('providerUnavailable')
  return reply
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
