<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts" module>
  import type { FontEmbedScope } from '@gladoffice/platform/font-embed'

  /** SVG and HTML: how much of each font, per document for the session (font-embedding.md, 7) */
  const fontScopes = new Map<string, FontEmbedScope>()
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import { Check } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { htmlLang } from '@gladoffice/i18n'
  import { locale, t } from '../../i18n'
  import {
    hasCaptionCues,
    htmlExport,
    motionDefaults,
    pagePicture,
    pagesZip,
    PER_PAGE_MS,
    projectExport,
    svgExport,
  } from '../../export/dialog-exports'
  import { GLADOFFICE_MIME, htmlOutputFor } from '../../export/formats'
  import { exportPdf } from '../../export/pdf'
  import { shownPages } from '../../export/print'
  import { safeFileName } from '../../export/gladoffice-file'
  import { exportStem } from '../../utils/first-title'
  import { aiGenerationNow, copiesPrompt } from '@gladoffice/platform/ai-mode'
  import { resolveKind } from '../../export/html/kind'
  import { missingAlt, missingAltList } from '../../export/html/missing-alt'
  import { withoutGenerated } from '../../site/standard'
  import { ensureDocumentFonts, fontsSettled } from '../../fonts/loader'
  import { kindFamily, pageHeight } from '../../utils/pages'
  import { frameCount, gifEstimate, outputSize, planVideo } from '../../export/video/plan'
  import { isVideo } from '../../video/model'
  import type { DocKind } from '../../types'
  import { getEditorConfig } from '../config'
  import { confirmExportFonts, confirmReplacedFonts, errorToast, toast } from '../overlays.svelte'
  import {
    documentLosses,
    exportNotice,
    gladLossNotice,
    pptxLossNotice,
  } from '../../export/pptx-notice'
  import { copyEditorError } from '@gladoffice/platform/error-report'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import { ui } from '../uiState.svelte'
  import { templateMusicReady } from '../template-music-wait.svelte'
  import {
    exportTiles,
    hyperFramesNotice,
    isProject,
    videoNotice,
    type Format,
  } from './export-formats'
  import { canEncodeWebpFrames } from '../../export/video/webp-probe'
  import ExportFooter from './ExportFooter.svelte'
  import ExportFormats from './ExportFormats.svelte'
  import { annotate } from '@gladoffice/annotate/state'
  import ExportHtmlOptions from './ExportHtmlOptions.svelte'
  import ExportMotionOptions from './ExportMotionOptions.svelte'
  import PublishSiteRow from './PublishSiteRow.svelte'
  import FontScopeChoice from '@gladoffice/fonts/FontScopeChoice.svelte'

  type Scale = '1' | '2' | '3'
  type Range = 'current' | 'all'

  const canCopyImage =
    typeof navigator !== 'undefined' && !!navigator.clipboard && 'ClipboardItem' in window

  let format = $state<Format>('png')
  let scale = $state<Scale>('2')
  let range = $state<Range>('current')
  let transparent = $state(false)
  /** PDF of a design: bleed, crop marks and fold marks (docs/spec/leaflets.md, Print PDF) */
  let marks = $state(false)
  /** HTML: the fixed export even where pages have auto layout (docs/spec/auto-layout.md) */
  let exactLayout = $state(false)
  let fontScope = $state<FontEmbedScope>(fontScopes.get(editor.doc.id) ?? 'slices')
  function chooseFontScope(scope: FontEmbedScope) {
    fontScope = scope
    fontScopes.set(editor.doc.id, scope)
  }
  let exporting = $state(false)
  $effect(() => (exporting ? config.onBusy?.(t('Exporting…')) : undefined))
  let progress = $state<string | null>(null)
  /** why the last export failed, shown in the dialog until the next try */
  let failure = $state<string | null>(null)
  /** what the failure's Report on GitHub reports (docs/spec/quality.md, Bug reports) */
  let failureError = $state.raw<unknown>()
  let kind = $state<DocKind>(resolveKind(editor.doc))
  let htmlFormat = $state<'folder' | 'single' | null>(null)
  const htmlChoice = $derived(htmlFormat ?? htmlOutputFor(kind))

  /** the open document, or a document of its own the dialog was opened on (one living
   *  picture: docs/spec/living-photo.md, 5), whose only page is the current one */
  const doc = $derived(withoutGenerated(ui.exportDoc ?? editor.doc))
  // the document is named as Save As names it; a living picture keeps its own name (shell.md,
  // Exports are named as Save As names the document)
  const fileStem = () => (ui.exportDoc ? safeFileName(doc.name) : exportStem(doc, editor))
  // a generated standard page shown is not exported: the last designed page stands for it
  const currentIndex = $derived(ui.exportDoc ? 0 : Math.min(editor.pageIndex, doc.pages.length - 1))
  const multiPage = $derived(doc.pages.length > 1)
  const animated = $derived(format === 'video' || format === 'gif')
  /** hidden slides stay out unless this export asks for them, as in Print */
  let withHidden = $state(false)
  const allPages = $derived(withHidden && !animated ? doc.pages.map((_, i) => i) : shownPages(doc))
  const chosenPages = $derived(range === 'all' && multiPage ? allPages : [currentIndex])
  // a notice, never blocking (docs/spec/editors/website-app.md, Semantic HTML export)
  const noAlt = $derived(
    format === 'html' || isProject(format)
      ? missingAltList(
          missingAlt(doc, format === 'html' ? kind : resolveKind(doc)),
          t('Picture|missing alt text'),
          (count) => t('{count} more|missing alt text', { count }),
        )
      : '',
  )
  const currentH = $derived(pageHeight(doc, doc.pages[currentIndex]))
  // that document is the dialog's while it is open
  $effect(() => {
    if (ui.dialog !== 'export' && ui.exportDoc && !ui.exportPreset) ui.exportDoc = null
  })

  const close = () => {
    ui.dialog = null
    withHidden = false
  }
  /** Escape, ✕ or the backdrop: ignored while a video is being made, which only the progress
   *  row's Cancel stops (docs/spec/video.md, 4; shell.md, Closing never cancels silently) */
  const dismiss = () => {
    if (exporting && (animated || frames)) return
    close()
  }
  const config = getEditorConfig()
  config.storage
    ?.get<'folder' | 'single' | null>('gladoffice-html-format', null)
    .then((value) => {
      if (htmlFormat === null) htmlFormat = value
    })
    .catch((error) => errorToast(t('Export failed: {error}', { error: String(error) }), error))

  const pickHtmlFormat = (value: 'folder' | 'single') => {
    htmlFormat = value
    failure = null
    config.storage
      ?.set('gladoffice-html-format', value)
      .catch((error) => errorToast(t('Export failed: {error}', { error: String(error) }), error))
  }
  // decks and designs play as video, websites and apps do not; a deck exports to PowerPoint
  // first, when the host can write it, then handouts; a design also exports to PowerPoint, a
  // slide a page (docs/spec/conversions.md, 7). The command search lists the same tiles.
  const formats = $derived(exportTiles(resolveKind(doc), isVideo(doc), !!config.toPptx))

  // Video and animated GIF (docs/spec/editors.md, Video and animated GIF export)
  type Container = 'mp4' | 'webm'
  let container = $state<Container>('mp4')
  let videoRes = $state<'720' | '1080' | 'page'>('1080')
  let gifRes = $state<'360' | '480' | '720'>('480')
  let videoFps = $state<'30' | '60'>('30')
  let gifFps = $state<'10' | '15'>('10')
  /** the animated image written: GIF, APNG or animated WebP (editors.md, Video and animated GIF export) */
  let imageFormat = $state<'gif' | 'apng' | 'webp'>('gif')
  /**
   * whether this browser writes the frames of an animated WebP: Safari and WebKitGTK's
   * OffscreenCanvas write a PNG when asked for one (export/video/webp-probe.ts)
   */
  let webpOk = $state(false)
  void canEncodeWebpFrames().then((ok) => (webpOk = ok))
  const canWriteWebp = () => webpOk
  let perPage = $state<'3' | '5' | '8' | '10'>(String(PER_PAGE_MS / 1000) as '5')
  /** Sound (docs/spec/video.md, 4): null follows the document (on when it has any sound) */
  let soundChoice = $state<boolean | null>(null)
  /** Captions (docs/spec/video.md, 10): null follows the document (on when it has any) */
  let captionsChoice = $state<boolean | null>(null)
  /** Subtitle file: also save the captions as an .srt beside the video (off by default) */
  let subtitleFile = $state(false)
  const hasCaptions = $derived(hasCaptionCues(doc))
  const captionsOn = $derived(hasCaptions && (captionsChoice ?? true))
  let videoAbort: AbortController | null = null
  /** frames done while a video is made */
  let frames = $state<{ done: number; total: number; realtime: boolean } | null>(null)
  /** a recorded talk plays whole, however long it was (design-slide-tools.md, Record a talk) */
  const longest = $derived(ui.exportDoc ? Infinity : undefined)
  /** what plays, as the options stand */
  const plan = $derived(
    animated
      ? planVideo(doc, {
          pages: chosenPages,
          perPage: Number(perPage) * 1000,
          longest,
          holds: true,
        })
      : null,
  )
  /** the sound planner, loaded with Video or GIF (never in an editor's first open: video.md, 2) */
  let audioPlan = $state.raw<typeof import('../../export/video/audio-plan') | null>(null)
  const loadAudioPlan = async () => (audioPlan ??= await import('../../export/video/audio-plan'))
  $effect(() => {
    if (animated && !audioPlan) void loadAudioPlan().catch(() => undefined)
  })
  const soundOn = $derived(
    soundChoice ?? motionDefaults(doc, plan, audioPlan?.planAudio ?? null).sound,
  )
  const videoOptions = $derived({
    format: format === 'gif' ? imageFormat : container,
    resolution:
      format === 'gif'
        ? Number(gifRes)
        : videoRes === 'page' && kindFamily(resolveKind(doc)) === 'design'
          ? ('page' as const)
          : Number(videoRes === 'page' ? '1080' : videoRes),
    fps: Number(format === 'gif' ? gifFps : videoFps),
    perPage: Number(perPage) * 1000,
    pages: chosenPages,
    longest,
    sound: format === 'video' && soundOn,
    captions: captionsOn,
  })
  /** the video's length, frames and size, as the options stand */
  const summary = $derived.by(() => {
    if (!plan) return null
    const n = frameCount(plan, videoOptions.fps)
    const size = outputSize(doc.width, doc.height, videoOptions.resolution)
    const secs = Math.round(plan.duration / 1000)
    return {
      time: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`,
      frames: n,
      size,
      gifMb: Math.round(gifEstimate(size.width, size.height, n) / 1e6),
    }
  })
  const sizeTitle = (res: number | 'page') => {
    const s = outputSize(doc.width, doc.height, res)
    return `${s.width} × ${s.height}px`
  }

  // …and starts on it
  if (untrack(() => config.toPptx && resolveKind(editor.doc) === 'deck')) format = 'pptx'
  /** PowerPoint: the slides its clicks cannot carry whole, and whether they go as video clips */
  let clipped = $state<number[]>([])
  let asClips = $state(false)
  $effect(() => {
    if (ui.dialog !== 'export' || format !== 'pptx') return
    void import('../../export/pptx-clips')
      .then(({ clipSlides }) => (clipped = clipSlides(doc)))
      .catch(() => (clipped = []))
  })
  /** a format the user picked in this dialog (it then stays theirs) */
  let picked = false
  // a video document's export opens on Video, its whole video (docs/spec/video.md, 4)
  $effect(() => {
    if (ui.dialog !== 'export') return
    untrack(() => {
      if (!picked && format === 'png' && isVideo(doc)) pickFormat('video')
    })
  })

  // a command search entry "Export as <format>": the dialog opens on that tile, as a pick of it
  $effect(() => {
    const wanted = ui.exportFormat
    if (!wanted || ui.dialog !== 'export') return
    untrack(() => {
      ui.exportFormat = null
      const tile = formats.find((f) => f.id === wanted)
      if (tile) {
        picked = true
        pickFormat(tile.id)
      }
    })
  })

  // the AI's export_video (docs/spec/video.md, 6): the dialog opens set as it asked, the whole
  // video chosen; the user presses Export
  $effect(() => {
    const preset = ui.exportPreset
    if (!preset) return
    untrack(() => {
      ui.exportPreset = null
      failure = null
      range = 'all'
      if (preset.format === 'hyperframes') format = 'hyperframes'
      else if (preset.format === 'gif') {
        format = 'gif'
        if (
          preset.resolution === '360' ||
          preset.resolution === '480' ||
          preset.resolution === '720'
        )
          gifRes = preset.resolution
        if (preset.fps === 10 || preset.fps === 15) gifFps = String(preset.fps) as '10' | '15'
      } else {
        format = 'video'
        container = preset.format
        if (
          preset.resolution === '720' ||
          preset.resolution === '1080' ||
          preset.resolution === 'page'
        )
          videoRes = preset.resolution
        if (preset.fps === 30 || preset.fps === 60) videoFps = String(preset.fps) as '30' | '60'
        if (preset.sound !== undefined) soundChoice = preset.sound
      }
      // the GIF offered beside the video (one living picture: smaller, smoother)
      if (preset.gif) {
        gifRes = preset.gif.resolution
        gifFps = String(preset.gif.fps) as '10' | '15'
      }
    })
  })

  // Website & App: the user's AI provider rebuilds the design as semantic, responsive code
  let generating = $state(false)
  const generateCode = async () => {
    if (!config.askAi || !config.onOpenCode || generating) return
    // the provider of this click gets the design, however long the code takes to load
    const at = aiGenerationNow()
    // copy prompt: the user's own AI tool writes and opens the file (ai-copy-prompt.md, 5)
    if (copiesPrompt()) {
      const { semanticCodePrompt } = await import('../../export/semantic')
      config.askAgent?.(semanticCodePrompt(kind === 'app' ? 'app' : 'site', fileStem()))
      return close()
    }
    generating = true
    try {
      const { generateSemanticCode } = await import('../../export/semantic')
      const ask = config.askAi
      const html = await generateSemanticCode(doc, kind, {
        complete: (request) => ask(request, at),
      })
      config.onOpenCode(`${fileStem()}.html`, html)
      close()
    } catch (err) {
      errorToast(
        t('Could not generate code: {error}', {
          error: err instanceof Error ? err.message : String(err),
        }),
        err,
      )
    } finally {
      generating = false
    }
  }

  /** a page as exported: optionally without its background; `fonts` shared by an export's pages */
  const rasterize = (index: number, clear: boolean, type: 'png' | 'jpeg') =>
    pagePicture(doc, index, { format: type, scale: parseInt(scale, 10), clear })

  const pickFormat = (f: Format) => {
    if (exporting) return
    format = f
    failure = null
    // PDFs and Word files are usually the whole document, and a video document's video is all
    // its scenes (its audio clips are on the whole video's clock: docs/spec/video.md, 4)
    const whole = f === 'pdf' || f === 'docx' || (isVideo(doc) && (f === 'video' || f === 'gif'))
    if (whole && multiPage) range = 'all'
  }

  /** hand an export to the host to save; false when the user closed the save dialog */
  const save = (blob: Blob, filename: string) => config.saveExport(blob, filename)

  const handleExport = async () => {
    if (exporting) return
    exporting = true
    progress = null
    failure = null
    let saved: boolean
    // the fonts the file does not carry (docs/spec/fonts.md, Exports), named in the notice
    let missingFonts: string[] = []
    let notice = ''
    let losses: string | null = null
    let unfound = ''
    const onMissingFonts = (families: string[]) => (missingFonts = families)
    try {
      // "Exporting…" paints before the work starts (docs/spec/editors.md, Design, Exports)
      await nextPaint()
      // a template's music still on its way joins first: never a silent video (video.md, 1)
      await templateMusicReady()
      if (['pdf', 'png', 'jpeg', 'handouts'].includes(format) && !(await confirmExportFonts(doc)))
        return
      if (config.confirm && !(await confirmReplacedFonts(doc, format, config.confirm))) return
      if ((format === 'html' || isProject(format)) && !ui.exportDoc)
        await editor.standard.namePosts()
      const name = fileStem()
      const pageIndex = currentIndex
      if (format === 'pptx') {
        if (!config.toPptx) return
        // one slide size: a design's pages of other heights fit the first page's
        const { pptxDocument } = await import('../../export/pptx-pages')
        let deck = pptxDocument(doc)
        if (asClips && clipped.length) {
          const { withSlideClips } = await import('../../export/pptx-clips')
          videoAbort = new AbortController()
          frames = { done: 0, total: 0, realtime: false }
          deck = await withSlideClips(deck, clipped, {
            signal: videoAbort.signal,
            onProgress: (done, total) => (frames = { done, total, realtime: false }),
          })
          frames = null
        }
        const made = await config.toPptx(deck, missingFonts)
        const { bytes, skipped, effects, workbooks, flyThroughLosses, scaled, pictures } = made
        saved = await save(
          new Blob([bytes.slice()], {
            type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          }),
          `${name}.pptx`,
        )
        // the closing toast, in place of "Exported"
        const left = documentLosses(doc, flyThroughLosses, made.recordingLosses)
        losses = pptxLossNotice(skipped, effects, workbooks, left, scaled, pictures)
        losses = exportNotice(missingFonts, losses)
      } else if (format === 'docx') {
        // Design → Word (docs/spec/design-docx-export.md): the converter loads on this
        // export; the document's fonts load first, or text is measured in fallback faces
        await ensureDocumentFonts(doc)
        await fontsSettled()
        const { exportDocx } = await import('../../export/docx')
        const blob = await exportDocx(doc, {
          pageIndexes: chosenPages,
          onProgress: (done, total) =>
            (progress = t('Exporting page {n}/{total}…', { n: done, total })),
        })
        saved = await save(blob, `${name}.docx`)
      } else if (format === 'handouts') {
        // the Word writer loads on this export (docs/spec/conversions.md, Handouts)
        const { exportHandouts } = await import('../../export/handouts')
        const blob = await exportHandouts(doc, {
          label: (n) => t('Slide {n}', { n }),
          pages: allPages,
          onProgress: (done, total) =>
            (progress = t('Exporting page {n}/{total}…', { n: done, total })),
        })
        saved = await save(blob, `${name}-handouts.docx`)
      } else if (format === 'html') {
        // export code loads on demand
        const out = await htmlExport(doc, name, kind, {
          format: htmlChoice,
          onMissingFonts,
          uiLang: htmlLang(locale.current),
          exact: exactLayout,
          loadScheme: () => editor.loadScheme(),
          fontScope,
        })
        saved = await save(out.blob, out.file)
        notice = 'Exported. Not embedded, so other devices may show another font: {fonts}'
      } else if (isProject(format)) {
        const out = await projectExport(format, doc, name, resolveKind(doc), {
          onMissingFonts,
          uiLang: htmlLang(locale.current),
          loadScheme: () => editor.loadScheme(),
        })
        saved = await save(out.blob, out.file)
        notice = 'Exported. Not embedded, so other devices may show another font: {fonts}'
      } else if (format === 'svg') {
        const out = await svgExport(doc, name, chosenPages, { onMissingFonts, fontScope })
        saved = await save(out.blob, out.file)
        notice = 'Exported. Not embedded, so other devices may show another font: {fonts}'
      } else if (format === 'video' || format === 'gif') {
        // the encoder and its worker load on demand
        const [{ exportVideo }, { trustedCode }] = await Promise.all([
          import('../../export/video'),
          import('../../code/trust.svelte'),
          // Sound's default reads the planner: an export started before it loaded keeps it
          loadAudioPlan(),
        ])
        videoAbort = new AbortController()
        frames = { done: 0, total: summary?.frames ?? 0, realtime: false }
        const burned = captionsOn
        const out = await exportVideo(
          doc,
          { ...videoOptions, runCode: trustedCode },
          {
            signal: videoAbort.signal,
            onProgress: (done, total, realtime) => (frames = { done, total, realtime }),
          },
        )
        saved = await save(out.blob, `${name}.${out.ext}`)
        // the captions as a subtitle file beside it (docs/spec/video.md, 10)
        if (saved && format === 'video' && hasCaptions && subtitleFile) {
          const { besideVideo, captionsFile, SUBTITLE_TYPES } =
            await import('../../video/subtitles')
          const srt = new Blob([captionsFile(doc, 'srt')], { type: SUBTITLE_TYPES.srt })
          await save(srt, besideVideo(name, burned))
        }
        if (saved) {
          toast(videoNotice(out.notes, out.simplified, out.skipped, out.ext, container), {
            duration: 8000,
          })
          close()
          return
        }
      } else if (format === 'hyperframes') {
        const { exportHyperFrames } = await import('../../export/hyperframes')
        const out = await exportHyperFrames(doc, { uiLang: htmlLang(locale.current) })
        missingFonts = out.missingFonts
        saved = await save(out.blob, `${name}-hyperframes.zip`)
        const told = hyperFramesNotice(out.lossy)
        if (saved && told) {
          toast(told, { duration: 8000 })
          close()
          return
        }
        notice = 'Exported. Not embedded, so other devices may show another font: {fonts}'
      } else if (format === 'remotion') {
        const { exportRemotion } = await import('../../export/remotion')
        const out = await exportRemotion(doc)
        missingFonts = out.missingFonts
        saved = await save(out.blob, `${name}-remotion.zip`)
        const left = [...new Set(out.leftOut.map((l) => l.name))]
        if (saved && left.length) {
          toast(t('Exported. Some motion is left out: {elements}', { elements: left.join(', ') }), {
            duration: 8000,
          })
          close()
          return
        }
        notice = 'Exported. Not embedded, so other devices may show another font: {fonts}'
      } else if (format === 'gladoffice') {
        const { writeGlad } = await import('../../export/glad-package')
        const resets: string[] = []
        const bytes = await writeGlad(doc, undefined, { resets })
        losses = gladLossNotice(resets)
        saved = await save(new Blob([bytes as BlobPart], { type: GLADOFFICE_MIME }), `${name}.glad`)
      } else if (format === 'pdf') {
        let pictureTexts: string[] = []
        const blob = await exportPdf(doc, {
          pageIndexes: chosenPages,
          marks: marks && kind === 'design',
          scale: parseInt(scale, 10),
          onProgress: (done, total) =>
            (progress = t('Exporting page {n}/{total}…', { n: done, total })),
          onMissingFonts,
          onPictureTexts: (texts) => (pictureTexts = texts),
        })
        saved = await save(blob, `${name}.pdf`)
        // the file is written: a notice that fails to load changes nothing
        if (saved)
          unfound = await import('@gladoffice/pdf-text/picture-notice')
            .then((m) => m.pictureNotice(locale.current, pictureTexts))
            .catch(() => '')
        notice = 'Exported. Text in {fonts} is part of the page image, not selectable text'
      } else {
        const ext = format === 'jpeg' ? 'jpg' : 'png'
        const clear = transparent && format === 'png'
        if (range === 'all' && multiPage) {
          // every page in one ZIP (docs/spec/conversions.md, All pages as one ZIP)
          const out = await pagesZip(
            doc,
            name,
            { format, scale: parseInt(scale, 10), clear },
            {
              before: (n, total) => {
                progress = t('Exporting page {n}/{total}…', { n, total })
                return nextPaint()
              },
            },
            allPages,
          )
          saved = await save(out.blob, out.file)
        } else {
          saved = await save(await rasterize(pageIndex, clear, format), `${name}.${ext}`)
        }
      }
      // a closed save dialog exports nothing: the dialog stays for another try
      if (!saved) return
      // one toast at a time: the notice is the "Exported" message itself
      const said = missingFonts.length && notice && t(notice, { fonts: missingFonts.join(', ') })
      if (unfound) toast(`${said || t('Exported')}. ${unfound}`, { duration: 8000 })
      else if (said) toast(said, { duration: 8000 })
      else if (losses) toast(losses, { duration: 8000 })
      else toast(t('Exported'))
      close()
    } catch (err) {
      // a cancelled video: nothing saved, the dialog stays for another try
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (animated || frames) toast(t('Export cancelled'))
        return
      }
      console.error(err)
      // the dialog stays open: the reason stays beside the Export button
      failureError = err
      failure =
        err instanceof Error && err.name === 'VideoUnsupportedError'
          ? t('This browser cannot export video. Use a recent Chrome, Edge, Firefox or Safari.')
          : t('Export failed: {error}', {
              error: err instanceof Error ? err.message : String(err),
            })
    } finally {
      exporting = false
      progress = null
      frames = null
      videoAbort = null
    }
  }

  const copyToClipboard = async () => {
    if (exporting) return
    exporting = true
    try {
      // ClipboardItem accepts a promise, which keeps the user activation alive
      // in Safari while the page renders
      const blob = (async () => {
        // the busy Export button paints before the page is drawn
        await nextPaint()
        if (!(await confirmExportFonts(ui.exportDoc ?? editor.documentNow)))
          throw new DOMException('Copy cancelled', 'AbortError')
        return rasterize(currentIndex, transparent, 'png')
      })()
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      toast(t('Copied — paste it anywhere'))
      close()
    } catch (err) {
      console.error(err)
      if (err instanceof DOMException && err.name === 'AbortError') return
      errorToast(t('Could not copy the image'), err)
    } finally {
      exporting = false
    }
  }
</script>

<Modal open={ui.dialog === 'export'} onClose={dismiss} title={t('Export')}>
  <ExportFormats
    {formats}
    {format}
    {kind}
    {htmlChoice}
    {exporting}
    onPick={(f) => {
      picked = true
      pickFormat(f)
    }}
    onHtmlFormat={pickHtmlFormat}
  />
  {#if resolveKind(doc) === 'site' && !ui.exportDoc}
    <PublishSiteRow disabled={exporting} />
  {/if}

  {#if ui.macros && (format === 'gladoffice' || format === 'pptx')}
    <!-- a .pptm's VBA project stays only in its own type (docs/spec/conversions.md, 11) -->
    <p class="macros-note" role="status" data-export-macros>
      {t('Macros are not saved in this format.')}
    </p>
  {/if}

  {#if noAlt}
    <p class="macros-note" role="status" data-export-missing-alt>
      {t('Pictures without alt text: {list}', { list: noAlt })}
    </p>
  {/if}

  {#if format === 'html'}
    <ExportHtmlOptions
      bind:kind
      {htmlChoice}
      canGenerate={annotate.app && !!config.askAi && !!config.onOpenCode}
      {generating}
      onGenerate={() => void generateCode()}
    />
  {/if}

  {#if format === 'html' || format === 'svg'}
    <div class="export-font-scope" data-export-font-scope>
      <FontScopeChoice
        scope={fontScope}
        onChange={chooseFontScope}
        t={(source) => t(source)}
        disabled={exporting}
      />
    </div>
  {/if}

  {#if animated}
    <ExportMotionOptions
      format={format === 'video' ? 'video' : 'gif'}
      bind:container
      bind:videoRes
      bind:videoFps
      bind:imageFormat
      bind:gifRes
      bind:gifFps
      bind:perPage
      onSound={(on) => (soundChoice = on)}
      onCaptions={(on) => (captionsChoice = on)}
      bind:subtitleFile
      designFamily={kindFamily(resolveKind(doc)) === 'design'}
      {sizeTitle}
      {canWriteWebp}
      videoDoc={isVideo(doc)}
      {soundOn}
      {hasCaptions}
      {captionsOn}
      {summary}
    />
  {/if}

  {#if !['gladoffice', 'html', 'svg', 'handouts', 'docx', 'hyperframes', 'remotion', 'astro', 'hugo'].includes(format) && !animated}
    <div class="artboard-option-row quality-row">
      <span class="artboard-option-label">{t('Quality')}</span>
      <Segmented
        options={(['1', '2', '3'] as const).map((s) => ({
          value: s,
          label: `${s}x`,
          command: 'dialog.export.quality',
          title: `${doc.width * Number(s)} × ${currentH * Number(s)}px`,
        }))}
        value={scale}
        onChange={(s) => (scale = s)}
      />
    </div>
  {/if}

  {#if format === 'html' && (kind === 'site' || kind === 'app') && doc.pages.some((p) => p.autoLayout)}
    <label class="artboard-toggle-row spaced">
      <span class="artboard-option-label">{t('Exact layout')}</span>
      <input
        type="checkbox"
        class="sr-only"
        bind:checked={exactLayout}
        data-testid="export-exact-layout"
        data-command="dialog.export.exact-layout"
      />
      <span aria-hidden="true" class="artboard-checkbox" class:on={exactLayout}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
  {/if}

  {#if format === 'pdf' && kind === 'design'}
    <label class="artboard-toggle-row spaced">
      <span class="artboard-option-label">{t('Bleed and crop marks')}</span>
      <input
        type="checkbox"
        class="sr-only"
        bind:checked={marks}
        data-command="dialog.export.marks"
      />
      <span aria-hidden="true" class="artboard-checkbox" class:on={marks}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
  {/if}

  {#if format === 'pptx' && clipped.length}
    <label class="artboard-toggle-row spaced">
      <span class="artboard-option-label"
        >{t('As video clips: {list}', {
          list: clipped.map((i) => t('Slide {n}', { n: i + 1 })).join(', '),
        })}</span
      >
      <input
        type="checkbox"
        class="sr-only"
        bind:checked={asClips}
        data-testid="export-slide-clips"
        data-command="dialog.export.slide-clips"
      />
      <span aria-hidden="true" class="artboard-checkbox" class:on={asClips}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
    <p class="macros-note">
      {t(
        'PowerPoint’s clicks cannot show all of their animation. Clips play it as it is, but in PowerPoint nothing on these slides can be edited, their links and click triggers stop working, and the file grows by about 1 MB for every ten seconds.',
      )}
    </p>
  {/if}

  {#if format === 'png'}
    <label class="artboard-toggle-row spaced">
      <span class="artboard-option-label">{t('Transparent background')}</span>
      <input
        type="checkbox"
        class="sr-only"
        bind:checked={transparent}
        data-command="dialog.export.transparent"
      />
      <span aria-hidden="true" class="artboard-checkbox" class:on={transparent}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
  {/if}

  {#if !['gladoffice', 'html', 'handouts', 'hyperframes', 'remotion', 'astro', 'hugo'].includes(format) && multiPage}
    <div class="artboard-option-row pages-row">
      <span class="artboard-option-label">{isVideo(doc) ? t('Scenes') : t('Pages')}</span>
      <Segmented
        options={[
          {
            value: 'current',
            label: isVideo(doc) ? t('Current scene') : t('Current page'),
            command: isVideo(doc) ? 'dialog.export.Current scene' : 'dialog.export.Current page',
          },
          {
            value: 'all',
            label: t('All ({count})', { count: allPages.length }),
            command: 'dialog.export.pages-all',
          },
        ]}
        value={range}
        onChange={(r) => (range = r)}
      />
    </div>
  {/if}

  {#if !animated && (format === 'handouts' || (['pdf', 'png', 'jpeg', 'svg', 'docx'].includes(format) && range === 'all')) && shownPages(doc).length < doc.pages.length}
    <label class="artboard-toggle-row spaced">
      <span class="artboard-option-label">{t('Include hidden slides')}</span>
      <input
        type="checkbox"
        class="sr-only"
        bind:checked={withHidden}
        data-testid="export-hidden"
        data-command="dialog.export.hidden-slides"
      />
      <span aria-hidden="true" class="artboard-checkbox" class:on={withHidden}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
  {/if}

  <!-- the progress, Export and a failure stay in view below the options (Modal's footer) -->
  {#snippet footer()}
    <ExportFooter
      {frames}
      {exporting}
      {progress}
      {failure}
      {failureError}
      copyImage={canCopyImage && (format === 'png' || format === 'jpeg')}
      onExport={handleExport}
      onCancel={() => videoAbort?.abort()}
      onReport={() => copyEditorError(failureError ?? failure)}
      onCopy={() => void copyToClipboard()}
    />
  {/snippet}
</Modal>

<style>
  /* a check box is hidden under its drawn box, which shows the focus ring for it */
  :global(.artboard-modal .sr-only:focus-visible + .artboard-checkbox) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .quality-row {
    margin-top: 1rem;
  }

  .spaced,
  .pages-row {
    margin-top: 0.75rem;
  }

  .export-font-scope {
    margin: 0.75rem 0 0;
    font-size: 0.8125rem;
  }
  .macros-note {
    margin: 0.75rem 0 0;
    font-size: 0.8125rem;
    color: var(--color-ink-600);
  }
</style>
