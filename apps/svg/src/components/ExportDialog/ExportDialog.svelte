<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { canEncodeWebpFrames } from '@gladoffice/artboard/export/video/webp-probe'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import { tabList } from '@gladoffice/ui/tab-keys'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { untrack } from 'svelte'
  import { on } from 'svelte/events'
  import { TooManyFramesError } from '../../bones/bake'
  import { exportAnimatedSvg } from '../../io/animated-svg-export'
  import {
    dotLottieBytes,
    exportMedia,
    filenameStem,
    isAnimated,
    lottieText,
  } from '../../io/dialog-export'
  import { artboardStems, partOf, stillAt } from '../../io/export-part'
  import type { TextShapes } from '../../io/drawn-bounds'
  import { exportLottie } from '../../io/lottie-export'
  import type { PdfExportResult } from '../../io/pdf-export'
  import { exportPng, frameSize, frameSvg } from '../../io/png-export'
  import { exportStaticSvg } from '../../io/svg-export'
  import {
    OPTIMIZE_OPTIONS_KEY,
    readOptimizeOptions,
    type OptimizeOptions,
  } from '../../io/svg-optimize-options'
  import { hasOwnScript } from '../../io/svg-script'
  import { withWebAddresses } from '../../io/svg-serialization'
  import {
    prepareSvgText,
    readTextMode,
    rememberedFamilies,
    rememberFamilies,
    rememberedScope,
    rememberScope,
    saveTextMode,
    svgFontRows,
    SVG_TEXT_MODES,
    textNodes,
    type PreparedSvgText,
    type SvgTextMode,
  } from '../../io/svg-text-export'
  import { msg, type TranslationMessage } from '../../i18n'
  import { artboardsOf } from '../../model/artboards'
  import type { Project } from '../../model/types'
  import { getEditor } from '../../store/editor.svelte'
  import { format as formatString } from '@gladoffice/i18n'
  import '../../i18n/en-late'
  import type {
    EmbedFontRow,
    FontEmbedScope,
    FontEmbedSetting,
  } from '@gladoffice/platform/font-embed'
  import { firstFamily } from '../../utils/text-fonts'
  import { EMBED_LIST_KEYS, loadFontEmbedList } from '../../utils/font-embed-keys'
  import { escapeMarkup } from '@gladoffice/platform/escape'
  import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'

  import ExportArea, { type ExportAreaChoice } from './ExportArea.svelte'
  import {
    FORMAT_DETAILS,
    FORMATS,
    MEDIA_FORMATS,
    STILL_FORMATS,
    exportCommand,
    type ExportFormat,
    type MediaFormat,
  } from './formats'

  type BackgroundMode = 'project' | 'transparent' | 'custom'

  /** The tabs showing the Lottie JSON, its warnings and its source preview. */
  const LOTTIE_FORMATS = new Set<ExportFormat>(['lottie', 'dotlottie'])

  /** The tabs with the Text choice (docs/spec/svg-editor.md, Text in exported SVGs). */
  const SVG_FORMATS = new Set<ExportFormat>(['static-svg', 'animated-svg', 'optimized-svg'])

  const TEXT_MODE_KEYS: Record<SvgTextMode, { label: string; hint: string }> = {
    embed: { label: 'export.text.embed', hint: 'export.text.embedHint' },
    outline: { label: 'export.text.outline', hint: 'export.text.outlineHint' },
    names: { label: 'export.text.names', hint: 'export.text.namesHint' },
  }

  function isMediaFormat(format: ExportFormat): format is MediaFormat {
    return MEDIA_FORMATS.has(format)
  }

  function isAbort(error: unknown): boolean {
    return error instanceof DOMException && error.name === 'AbortError'
  }

  const PNG_SCALES = [1, 2, 3]

  function withoutExtension(filename: string): string {
    return filename.trim().replace(/\.(json|lottie|svg|png|pdf|mp4|webm|gif|webp|zip)$/i, '')
  }

  function filenameWithExtension(filename: string, extension: string, untitled: string): string {
    return `${filenameStem(withoutExtension(filename), untitled)}${extension}`
  }

  /** The animated and optimized SVGs and the APNG are named apart, so none replaces a still one. */
  const SUFFIXES: Partial<Record<ExportFormat, string>> = {
    'animated-svg': '-animated',
    'optimized-svg': '-optimized',
    apng: '-animated',
  }

  /** The Optimized SVG options last chosen in this browser, else the defaults. */
  function storedOptimizeOptions(): OptimizeOptions {
    try {
      return readOptimizeOptions(JSON.parse(readLocalPref(OPTIMIZE_OPTIONS_KEY) ?? 'null')).options
    } catch {
      return readOptimizeOptions(null).options
    }
  }

  interface PreviewColors {
    scheme: 'light' | 'dark'
    text: string
    background: string
  }

  /** The JSON source preview is chrome: it takes the editor's theme tokens. */
  function jsonPreview(contents: string, colors: PreviewColors): string {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html{color-scheme:${colors.scheme}}body{margin:0;padding:20px;color:${colors.text};background:${colors.background};font:12px/1.55 ui-monospace,monospace;white-space:pre-wrap}pre{margin:0}</style></head><body><pre>${escapeMarkup(contents)}</pre></body></html>`
  }

  function svgPreview(contents: string): string {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{width:100%;height:100%;margin:0;overflow:hidden;background:#fff}body{display:grid;place-items:center}svg{display:block;width:100%;height:100%}</style></head><body>${contents}</body></html>`
  }

  async function copyText(contents: string): Promise<void> {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(contents)
      return
    }
    const textarea = document.createElement('textarea')
    textarea.value = contents
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    textarea.remove()
    if (!copied) throw new Error('Clipboard access is unavailable.')
  }
</script>

<script lang="ts">
  let {
    project: whole,
    currentTime,
    onClose,
  }: { project: Project; currentTime: number; onClose(): void } = $props()
  const uid = $props.id()

  const editor = getEditor()
  const { t, translateMessage } = editor

  function byteSize(bytes: number): string {
    if (bytes < 1024) return t('export.size.bytes', { size: bytes })
    if (bytes < 1024 * 1024) return t('export.size.kilobytes', { size: (bytes / 1024).toFixed(1) })
    return t('export.size.megabytes', { size: (bytes / (1024 * 1024)).toFixed(1) })
  }

  // the command search's tab, read once (command-search.md, Save as and export types); else
  // Design mode has no animation on screen, so it opens on the static export
  let format = $state<ExportFormat>(
    untrack(() => editor.view.exportFormat) ??
      (editor.mode.mode === 'design' ? 'static-svg' : 'animated-svg'),
  )
  editor.view.exportFormat = null
  // static SVG and PNG show what the canvas shows: Design mode keeps the setup pose
  const setupPose = $derived(editor.mode.mode === 'design')

  /** What a still export writes (docs/spec/svg-editor.md, Export of a part). */
  let chosenArea = $state<ExportAreaChoice>('drawing')
  const area = $derived(STILL_FORMATS.has(format) ? chosenArea : 'drawing')
  const still = $derived(stillAt(whole, currentTime, setupPose))
  const boards = $derived(artboardsOf(still))
  const areas = $derived<ExportAreaChoice[]>([
    'drawing',
    ...(editor.selection.selectedIds.length ? (['selection'] as const) : []),
    ...(boards.length ? (['artboards'] as const) : []),
  ])
  /** The artboard on show: the first, then each in turn while the ZIP is written. */
  let boardIndex = $state(0)
  let outlines = $state.raw<TextShapes>()
  let outlining: Promise<void> | undefined
  /** The glyphs of the drawing's texts, by which a part is cropped. */
  const outlinesReady = () =>
    (outlining ??= prepareSvgText(whole, 'outline').then(
      (text) => {
        outlines = text.outlines
      },
      () => undefined,
    ))
  $effect(() => {
    if (area !== 'drawing') void outlinesReady()
  })
  const part = $derived(
    area === 'drawing'
      ? null
      : partOf(
          still,
          area === 'selection' ? editor.selection.selectedIds : [boards[boardIndex]!.id],
          outlines,
        ),
  )
  const project = $derived(part ?? whole)
  const nothing = $derived(area !== 'drawing' && !part)

  const documentStem = () =>
    filenameStem(editor.host.documentName?.() ?? '', t('export.untitledSvg'))
  /** The file is named after the document, or after the one layer it shows. */
  function areaStem(): string {
    const ids = editor.selection.selectedIds
    const name = area === 'selection' && ids.length === 1 ? whole.nodes[ids[0]!]?.name : undefined
    return filenameStem(name ?? '', documentStem())
  }
  const extension = $derived(area === 'artboards' ? '.zip' : FORMAT_DETAILS[format].extension)
  const defaultFilename = (stem: string) => `${stem}${SUFFIXES[format] ?? ''}${extension}`
  const typedStem = () => {
    const stem = withoutExtension(filename)
    const suffix = SUFFIXES[format]
    return suffix && stem.endsWith(suffix) ? stem.slice(0, -suffix.length) : stem
  }
  /** Changes what is written: a name the user typed stays, the area's own name follows. */
  function choose(change: () => void) {
    const typed = typedStem()
    const own = typed === areaStem()
    change()
    boardIndex = 0
    filename = defaultFilename(own ? areaStem() : filenameStem(typed, t('export.untitledSvg')))
  }
  // the Animated SVG tab's Loop starts as the document's
  let loop = $state(untrack(() => whole.loop !== false))
  // named as the document's tab ("Untitled SVG" for a new drawing)
  let filename = $state(untrack(() => defaultFilename(documentStem())))
  let pngScale = $state(1)
  let backgroundMode = $state<BackgroundMode>('project')
  let customBackground = $state(untrack(() => whole.background))
  let busy = $state(false)
  $effect(() => {
    if (!busy) return
    editor.host.onBusy?.(t('export.preparing'))
    return () => editor.host.onBusy?.(null)
  })
  let fps = $state(untrack(() => whole.fps))
  // a browser whose canvas writes no WebP (Safari) is not offered the tab, as in Design
  let webpOk = $state(false)
  void canEncodeWebpFrames().then((ok) => (webpOk = ok))
  const tabs = $derived(FORMATS.filter((option) => option !== 'webp' || webpOk))
  /** The frame export in progress: the footer shows it with Cancel. */
  let progress = $state<{ frame: number; total: number; realtime: boolean } | null>(null)
  let cancelExport: AbortController | null = null

  let textMode = $state<SvgTextMode>(readTextMode())
  const svgFormat = $derived(SVG_FORMATS.has(format))
  /** What the text export reads of the drawing: a change prepares the fonts again. */
  const textKey = $derived(
    JSON.stringify(
      textNodes(project).map((node) => [
        node.id,
        node.text,
        node.fontFamily,
        node.fontWeight,
        node.fontSize,
        node.textAnchor,
        !!node.preservedChildren,
      ]),
    ),
  )
  /** The drawing whose fonts the list offers: every artboard's at once. */
  const fontSource = $derived(area === 'artboards' ? whole : project)
  const hasText = $derived(textNodes(fontSource).length > 0)
  /** Fonts and outlines per choice, text and families kept as names, loaded once each. */
  const preparing = new Map<string, Promise<PreparedSvgText>>()
  function textFor(
    mode: SvgTextMode,
    names: string[] = [],
    scope: FontEmbedScope = 'slices',
  ): Promise<PreparedSvgText> | null {
    if (mode === 'names' || !hasText) return null
    const key = `${mode}|${textKey}|${JSON.stringify(names)}|${scope}`
    let prepared = preparing.get(key)
    if (!prepared) {
      prepared = prepareSvgText(project, mode, names, scope).catch(() => ({
        missing: [...new Set(textNodes(project).map((node) => firstFamily(node.fontFamily)))],
      }))
      preparing.set(key, prepared)
    }
    return prepared
  }
  /**
   * Embed fonts lists the drawing's families (docs/spec/font-embedding.md, 7): the rows per
   * text, loaded once each; null when the status logic cannot load (every family is carried).
   */
  const rowsKey = $derived(area === 'artboards' ? 'artboards' : textKey)
  const rowLoads = new Map<string, Promise<EmbedFontRow[] | null>>()
  function rowsFor(): Promise<EmbedFontRow[] | null> {
    const key = rowsKey
    let rows = rowLoads.get(key)
    if (!rows) {
      rows = svgFontRows(fontSource)
      rowLoads.set(key, rows)
    }
    return rows
  }
  /** The checked families; null = the default choice. Remembered per drawing this session. */
  let families = $state<string[] | null>(untrack(() => rememberedFamilies(whole.id)))
  /** How much of each font (Used slices by default), remembered per drawing this session. */
  let scope = $state<FontEmbedScope>(untrack(() => rememberedScope(whole.id)))
  /** The families the list does not embed: they stay names. */
  function keptNames(rows: EmbedFontRow[] | null, chosen: string[] | null): string[] {
    if (!rows) return []
    const checked = chosen && new Set(chosen)
    return rows
      .filter((row) => !(row.selectable && (checked ? checked.has(row.family) : row.checked)))
      .map((row) => row.family)
  }
  /** The SVG tabs' text: Embed fonts waits for the list's rows and leaves out what it keeps. */
  function svgTextFor(mode: SvgTextMode, chosen = families): Promise<PreparedSvgText> | null {
    if (mode !== 'embed' || !hasText) return textFor(mode)
    const cut = scope
    return rowsFor().then((rows) => textFor('embed', keptNames(rows, chosen), cut)!)
  }
  let fontRows = $state<{ key: string; rows: EmbedFontRow[] | null } | null>(null)
  $effect(() => {
    if (!svgFormat || !hasText || textMode !== 'embed') return
    const key = rowsKey
    let live = true
    void rowsFor().then((rows) => {
      if (live) fontRows = { key, rows }
    })
    return () => {
      live = false
    }
  })
  /** undefined while the rows are read; null without the list */
  const listRows = $derived(fontRows?.key === rowsKey ? fontRows.rows : undefined)
  const embedding = $derived(
    listRows ? { rows: listRows, setting: { embed: true, scope, families } } : undefined,
  )
  function chooseFamilies(setting: FontEmbedSetting) {
    families = setting.families
    scope = setting.scope
    rememberFamilies(whole.id, families)
    rememberScope(whole.id, scope)
  }
  const embedListT = (source: string, params?: Record<string, string | number>) => {
    const key = EMBED_LIST_KEYS[source]
    return key ? t(key, params) : formatString(source, params)
  }
  let embedList = $state<ReturnType<typeof loadFontEmbedList>>()
  $effect(() => {
    if (listRows?.length) embedList ??= loadFontEmbedList()
  })

  let readyText = $state<{ key: string; text: PreparedSvgText } | null>(null)
  const readyKey = () => `${textMode}|${textKey}|${JSON.stringify(families)}|${scope}`
  $effect(() => {
    const key = readyKey()
    const prepared = svgFormat ? svgTextFor(textMode) : null
    if (!prepared) return
    let live = true
    void prepared.then((text) => {
      if (live) readyText = { key, text }
    })
    return () => {
      live = false
    }
  })
  /** The chosen text output once ready; until then the preview shows font names only. */
  const svgText = $derived(svgFormat && readyText?.key === readyKey() ? readyText.text : undefined)

  function chooseTextMode(mode: SvgTextMode) {
    textMode = mode
    saveTextMode(mode)
  }

  /** Video, GIF and frame sequence need something that moves. */
  const animated = $derived(isAnimated(whole))
  const media = $derived(isMediaFormat(format))
  const frameRate = $derived(
    Number.isFinite(fps) && fps >= 1 ? Math.min(120, Math.round(fps)) : project.fps,
  )

  let optimizeOptions = $state<OptimizeOptions>(storedOptimizeOptions())
  function chooseOptimizeOptions(next: OptimizeOptions) {
    optimizeOptions = next
    writeLocalPref(OPTIMIZE_OPTIONS_KEY, JSON.stringify(next))
  }
  /** The optimizer and its options panel, loaded when the tab is first chosen. */
  let optimizer = $state<Promise<typeof import('../../io/svg-optimize')>>()
  let optimizeOptionsPanel = $state<Promise<typeof import('./OptimizeOptions.svelte')>>()
  $effect(() => {
    if (format !== 'optimized-svg' || optimizer) return
    optimizer = import('../../io/svg-optimize')
    optimizeOptionsPanel = import('./OptimizeOptions.svelte')
  })
  function optimizedFor(text: PreparedSvgText | undefined): Promise<string> {
    const options = $state.snapshot(optimizeOptions) as OptimizeOptions
    return (optimizer ?? import('../../io/svg-optimize')).then(({ optimizedSvg }) =>
      optimizedSvg(project, options, text),
    )
  }
  /** The optimized SVG for the preview and the size, or why there is none; null until then. */
  let optimized = $state.raw<{ svg: string; refused?: TooManyFramesError } | null>(null)
  $effect(() => {
    if (format !== 'optimized-svg') return
    let live = true
    optimizedFor(svgText).then(
      (svg) => {
        if (live) optimized = { svg }
      },
      (error) => {
        if (live && error instanceof TooManyFramesError) optimized = { svg: '', refused: error }
      },
    )
    return () => {
      live = false
    }
  })

  const lottieExport = $derived(exportLottie(project))
  const pngBackground = $derived(
    backgroundMode === 'transparent'
      ? null
      : backgroundMode === 'custom'
        ? customBackground
        : whole.background,
  )
  function contentsWith(text: PreparedSvgText | undefined): string {
    // video, GIF and frames preview as the animation they render
    if (format === 'animated-svg') return exportAnimatedSvg(project, { loop, text })
    if (format === 'optimized-svg') {
      if (optimized?.refused) throw optimized.refused
      return optimized?.svg ?? ''
    }
    if (isMediaFormat(format)) return exportAnimatedSvg(project, { loop: project.loop !== false })
    if (format === 'static-svg') return exportStaticSvg(project, currentTime, { setupPose, text })
    // the PDF page is the static frame at the playhead
    if (format === 'pdf') return exportStaticSvg(project, currentTime, { setupPose })
    if (format === 'png') return frameSvg(project, currentTime, pngBackground, setupPose)
    return lottieText(lottieExport.lottie)
  }
  const written = $derived.by(() => {
    try {
      return { contents: contentsWith(svgText) }
    } catch (error) {
      if (!(error instanceof TooManyFramesError)) throw error
      return { contents: '', refused: error }
    }
  })
  /** The chosen tab's text; empty where the animation has too many frames to write. */
  const contents = $derived(written.contents)
  /** The SVG as saved or copied: with the chosen fonts or outlines, waited for. */
  async function finalContents(): Promise<string> {
    if (!svgFormat) return contentsWith(undefined)
    const text = (await svgTextFor(textMode)) ?? undefined
    return withWebAddresses(
      format === 'optimized-svg' ? await optimizedFor(text) : contentsWith(text),
    )
  }
  /** Raster frames carry the embedded fonts: an SVG drawn as an image sees no page fonts. */
  const rasterText = () => textFor('embed') ?? Promise.resolve(undefined)
  // A status message stays until the exported contents change.
  let status = $derived(written.refused ? t(written.refused.key) : '')
  const failure = (error: unknown, otherwise = 'export.saveFailed') =>
    t(error instanceof TooManyFramesError ? error.key : otherwise)
  const details = $derived(FORMAT_DETAILS[format])
  let dialogElement = $state<HTMLElement>()
  const previewColors = $derived.by((): PreviewColors => {
    const scheme = editor.theme
    const style = dialogElement ? getComputedStyle(dialogElement) : undefined
    return {
      scheme,
      text: style?.getPropertyValue('--text').trim() || 'CanvasText',
      background: style?.getPropertyValue('--surface-subtle').trim() || 'Canvas',
    }
  })
  const lottieFormat = $derived(LOTTIE_FORMATS.has(format))
  const preview = $derived(
    lottieFormat ? jsonPreview(contents, previewColors) : svgPreview(contents),
  )
  const size = $derived(new Blob([contents]).size)
  const pngSize = $derived(frameSize(project, pngScale))

  $effect(() =>
    on(window, 'keydown', (event) => {
      if (event.key === 'Escape' && !busy && !isComposing(event)) onClose()
    }),
  )

  /**
   * Video, GIF or frame sequence: the exporter loads on first use and renders frame by
   * frame while the footer shows the progress; Cancel saves nothing.
   */
  async function saveMedia(chosen: MediaFormat) {
    busy = true
    status = ''
    const abort = new AbortController()
    cancelExport = abort
    progress = { frame: 0, total: 0, realtime: false }
    const onProgress = (frame: number, total: number, realtime = false) => {
      if (!abort.signal.aborted) progress = { frame, total, realtime }
    }
    try {
      await editor.host.imported?.()
      let file: { bytes: Uint8Array; mimeType: string; extension: string }
      let notice: string | undefined
      if (chosen === 'frames') {
        const { exportFrameSequence } = await import('../../io/frames-export')
        const bytes = await exportFrameSequence(project, {
          scale: pngScale,
          fps: frameRate,
          background: pngBackground,
          // the sprite sheet inside is named after the ZIP
          name: filenameStem(withoutExtension(filename), t('export.untitledSvg')),
          signal: abort.signal,
          onProgress,
          text: await rasterText(),
        })
        file = { bytes, mimeType: FORMAT_DETAILS.frames.mimeType, extension: 'zip' }
      } else {
        const video = await import('../../io/video-export')
        try {
          const result = await exportMedia(project, {
            format: chosen,
            scale: pngScale,
            fps: frameRate,
            background: pngBackground,
            signal: abort.signal,
            onProgress,
            text: await rasterText(),
          })
          file = result
          notice = result.notice
        } catch (error) {
          if (!(
            error instanceof video.VideoUnsupportedError ||
            error instanceof video.AnimationTooLargeError
          ))
            throw error
          status = t(error.key)
          return
        }
      }
      if (abort.signal.aborted) return
      progress = null
      const name = filenameWithExtension(filename, `.${file.extension}`, t('export.untitledSvg'))
      const written = await editor.host.exportFile({
        name,
        bytes: file.bytes,
        mimeType: file.mimeType,
      })
      status = written ? t('export.saved', { name }) : ''
      if (written && notice) editor.showToast(msg(notice))
      // an SVG export keeps the opened file's script (svg-editor.md, Import safety)
      if (written && file.extension === 'svg' && hasOwnScript(project))
        editor.showToast(msg('io.svg.scriptSaved'))
    } catch (error) {
      status = isAbort(error) ? '' : failure(error)
    } finally {
      busy = false
      progress = null
      cancelExport = null
    }
  }

  let pdfNotices: TranslationMessage[] = []
  /** The PDF written for this drawing and moment: its size on the tab, its bytes on Download. */
  let pdfWritten: { key: unknown[]; result: Promise<PdfExportResult> } | null = null
  /** The vector PDF (the writer loads on use), its text as outlines where a font is carried. */
  function pdfFile(): Promise<PdfExportResult> {
    const key = [project, currentTime, setupPose, textKey]
    if (pdfWritten?.key.every((part, index) => part === key[index])) return pdfWritten.result
    const result = import('../../io/pdf-export').then(async ({ exportPdf }) =>
      exportPdf(project, {
        timeMs: currentTime,
        setupPose,
        text: (await textFor('outline')) ?? {},
      }),
    )
    pdfWritten = { key, result }
    return result
  }
  /** The PDF tab's file size: the real PDF's, null while it is written. */
  let pdfSize = $state<number | null>(null)
  $effect(() => {
    if (format !== 'pdf') return
    const written = pdfFile()
    let live = true
    pdfSize = null
    written.then(
      (result) => {
        if (live) pdfSize = result.bytes.length
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  })
  async function savePdfBytes(): Promise<Uint8Array> {
    const result = await pdfFile()
    for (const notice of result.notices)
      if (!pdfNotices.some(({ key }) => key === notice.key)) pdfNotices.push(notice)
    // a copy: the shell may take the buffer it is given
    return result.bytes.slice()
  }

  /** The file of the drawing or of the part on show. */
  async function fileBytes(name: string): Promise<Uint8Array> {
    if (format === 'png')
      return exportPng(project, {
        timeMs: currentTime,
        setupPose,
        scale: pngScale,
        background: pngBackground,
        text: await rasterText(),
      })
    if (format === 'pdf') return savePdfBytes()
    if (format === 'dotlottie')
      return dotLottieBytes(project, lottieExport.lottie, withoutExtension(name))
    return new TextEncoder().encode(await finalContents())
  }

  /** Every artboard as a file of its own, named after it. */
  async function artboardsZip(): Promise<Uint8Array> {
    const { zipSync } = await import('fflate')
    const files: Record<string, Uint8Array> = {}
    for (const [index, stem] of artboardStems(boards).entries()) {
      boardIndex = index
      const name = stem + details.extension
      if (!nothing) files[name] = await fileBytes(name)
    }
    boardIndex = 0
    return zipSync(files)
  }

  /**
   * Waits for a file still being imported and for the glyphs a part is cropped by; false when
   * the selection turns out to draw nothing, where `project` is the whole drawing and must not
   * be written in its place.
   */
  async function partReady(): Promise<boolean> {
    await editor.host.imported?.()
    if (area !== 'drawing') await outlinesReady()
    return area === 'artboards' || !nothing
  }

  /** Busy while it waits: the area and the format must not change under it. */
  async function copy() {
    busy = true
    try {
      if (!(await partReady())) return
      await copyText(await finalContents())
      status = t('export.copied')
    } catch (error) {
      status = failure(error, 'export.copyFailed')
    } finally {
      busy = false
    }
  }

  /** Through the shell: its save picker, a download, or the desktop dialog. */
  async function save() {
    if (busy) return
    if (isMediaFormat(format)) return saveMedia(format)
    busy = true
    const name = filenameWithExtension(filename, extension, t('export.untitledSvg'))
    try {
      if (!(await partReady())) return
      const zipped = area === 'artboards'
      const bytes = await (zipped ? artboardsZip() : fileBytes(name))
      const mimeType = zipped ? 'application/zip' : details.mimeType
      const written = await editor.host.exportFile({ name, bytes, mimeType })
      status = written ? t('export.saved', { name }) : ''
      // what the PDF page could not hold, said once each (docs/spec/svg-editor.md, PDF)
      if (written && pdfNotices.length) editor.showToasts(pdfNotices)
      pdfNotices = []
    } catch (error) {
      status = failure(error)
    } finally {
      busy = false
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="export-dialog-backdrop"
  onmousedown={(event) => {
    if (event.target === event.currentTarget && !busy) onClose()
  }}
>
  <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
  <section
    class="export-dialog gladoffice-dialog"
    bind:this={dialogElement}
    role="dialog"
    aria-modal="true"
    aria-labelledby="export-dialog-title"
    tabindex="-1"
    onkeydown={(event) => wrapTab(event.currentTarget, event)}
    {@attach keepFocus}
  >
    <header class="gladoffice-dialog-header">
      <div class="export-dialog-heading">
        <h2 id="export-dialog-title" class="gladoffice-dialog-title">{t('export.title')}</h2>
        <p>{t('export.description')}</p>
      </div>
      <button
        data-close
        class="gladoffice-dialog-close"
        type="button"
        aria-label={t('export.close')}
        onclick={onClose}
        {@attach (button) => {
          const opener = document.activeElement
          button.focus()
          return () => opener instanceof HTMLElement && opener.focus({ preventScroll: true })
        }}
      ></button>
    </header>

    <div
      class="export-dialog-tabs"
      role="tablist"
      aria-label={t('export.format')}
      {@attach tabList}
    >
      {#each tabs as option (option)}
        {@const needsAnimation = MEDIA_FORMATS.has(option) && !animated}
        <button
          type="button"
          role="tab"
          data-command={exportCommand(option)}
          aria-selected={format === option}
          class={format === option ? 'is-active' : undefined}
          disabled={busy || needsAnimation}
          title={needsAnimation ? t('export.animationNeeded') : undefined}
          onclick={() => choose(() => (format = option))}
          >{t(FORMAT_DETAILS[option].labelKey)}</button
        >
      {/each}
    </div>

    <div class="export-dialog-body">
      <div class="export-dialog-options">
        {#if !animated}
          <p class="export-dialog-reason">{t('export.animationNeeded')}</p>
        {/if}

        <label class="export-filename-field">
          <span>{t('export.filename')}</span>
          <input type="text" bind:value={filename} spellcheck="false" disabled={busy} />
        </label>

        {#if STILL_FORMATS.has(format) && areas.length > 1}
          <ExportArea
            {area}
            choices={areas}
            boards={boards.length}
            empty={nothing}
            disabled={busy}
            onChange={(next) => choose(() => (chosenArea = next))}
          />
        {/if}

        {#if format === 'png' || media}
          <div class="export-video-field">
            <span>{t('export.png.scale')}</span>
            <div class="export-segmented" role="radiogroup" aria-label={t('export.png.scale')}>
              {#each PNG_SCALES as option (option)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={pngScale === option}
                  class={pngScale === option ? 'is-active' : undefined}
                  disabled={busy}
                  onclick={() => {
                    pngScale = option
                  }}>{t('export.png.scaleOption', { scale: option })}</button
                >
              {/each}
            </div>
          </div>

          <div class="export-video-field">
            <span id="{uid}-background">{t('export.png.background')}</span>
            <div class="export-video-background">
              <Select
                bind:value={backgroundMode}
                labelledby="{uid}-background"
                disabled={busy}
                options={[
                  { value: 'project', label: t('export.png.backgroundProject') },
                  { value: 'transparent', label: t('export.png.backgroundTransparent') },
                  { value: 'custom', label: t('export.png.backgroundCustom') },
                ]}
              />
              {#if backgroundMode === 'custom'}
                <ColorDropdown
                  label={t('export.png.backgroundColorAria')}
                  value={customBackground}
                  disabled={busy}
                  onPick={(hex) => {
                    if (hex) customBackground = hex
                  }}
                />
              {/if}
            </div>
          </div>

          {#if media}
            <label class="export-filename-field">
              <span>{t('export.fps')}</span>
              <input type="number" min="1" max="120" step="1" bind:value={fps} disabled={busy} />
            </label>
          {/if}

          <div class="export-file-meta">
            <span>{t('export.png.output')}</span>
            <output
              >{t('export.png.outputSize', {
                width: pngSize.width,
                height: pngSize.height,
              })}</output
            >
          </div>
        {:else}
          {#if svgFormat && hasText}
            <div class="export-video-field" role="radiogroup" aria-label={t('export.text')}>
              <span>{t('export.text')}</span>
              {#each SVG_TEXT_MODES as mode (mode)}
                <label class="export-loop-option export-text-option">
                  <input
                    type="radio"
                    name="export-text"
                    checked={textMode === mode}
                    disabled={busy}
                    onchange={() => chooseTextMode(mode)}
                  />
                  <span
                    ><strong>{t(TEXT_MODE_KEYS[mode].label)}</strong><small
                      >{t(TEXT_MODE_KEYS[mode].hint)}</small
                    ></span
                  >
                </label>
              {/each}
              {#if textMode === 'embed' && listRows?.length && embedList}
                {#await embedList then list}
                  <div class="export-font-embed">
                    <list.default
                      {embedding}
                      onChange={chooseFamilies}
                      t={embedListT}
                      switchRow={false}
                    />
                  </div>
                {/await}
              {/if}
              {#if svgText?.missing.length}
                <p class="export-dialog-reason" role="status">
                  {t('export.text.notCarried', { fonts: svgText.missing.join(', ') })}
                </p>
              {/if}
            </div>
          {/if}

          {#if format === 'optimized-svg' && optimizeOptionsPanel}
            {#await optimizeOptionsPanel then panel}
              <panel.default
                options={optimizeOptions}
                disabled={busy}
                onChange={chooseOptimizeOptions}
              />
            {/await}
          {/if}

          {#if format === 'animated-svg'}
            <label class="export-loop-option">
              <input type="checkbox" bind:checked={loop} />
              <span><strong>{t('export.loop')}</strong><small>{t('export.loopHint')}</small></span>
            </label>
          {/if}

          <div class="export-file-meta">
            <span>{t('export.fileSize')}</span>
            <output
              >{format === 'optimized-svg' && !contents && !written.refused
                ? t('export.preparing')
                : format !== 'pdf'
                  ? byteSize(size)
                  : pdfSize === null
                    ? t('export.preparing')
                    : byteSize(pdfSize)}</output
            >
          </div>
          {#if lottieFormat && !written.refused && lottieExport.warnings.length > 0}
            <div class="export-warning-list" role="status">
              <strong>{t('export.warnings')}</strong>
              <ul>
                {#each lottieExport.warningMessages as warning, index (`${warning.key}-${index}`)}
                  <li>{translateMessage(warning)}</li>
                {/each}
              </ul>
            </div>
          {/if}
        {/if}
      </div>

      <div class="export-preview">
        <div class="export-preview-heading">
          <strong>{t('export.preview')}</strong>
          <span>{t(lottieFormat ? 'export.source' : 'export.live')}</span>
        </div>
        <!-- a still picture, no Tab stop: wrapTab cannot follow the focus into a frame -->
        <iframe
          title={t('export.previewAria')}
          tabindex="-1"
          sandbox=""
          srcdoc={trustedHtml(preview)}
        ></iframe>
      </div>
    </div>

    <footer class="export-dialog-footer gladoffice-dialog-actions">
      {#if progress}
        <!-- "Preparing…" until the exporter has loaded and planned the frames -->
        <span class="export-dialog-status" role="status"
          >{progress.total > 0
            ? t(progress.realtime ? 'export.progressRealtime' : 'export.progress', {
                n: progress.frame,
                total: progress.total,
              })
            : t('export.preparing')}</span
        >
        <div>
          <button type="button" onclick={() => cancelExport?.abort()}>{t('export.cancel')}</button>
        </div>
      {:else}
        <span class="export-dialog-status" role="status">{status}</span>
        <div>
          {#if area !== 'artboards' && format !== 'png' && format !== 'pdf' && format !== 'dotlottie' && !media}
            <button type="button" disabled={busy || nothing} onclick={() => void copy()}
              >{t('export.copy')}</button
            >
          {/if}
          <button
            class="gladoffice-dialog-primary"
            type="button"
            disabled={busy || nothing}
            onclick={() => void save()}>{t('export.download')}</button
          >
        </div>
      {/if}
    </footer>
  </section>
</div>
