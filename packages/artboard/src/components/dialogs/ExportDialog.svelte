<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import {
    Check,
    Clapperboard,
    ClipboardCopy,
    Code2,
    FileBox,
    FileImage,
    FileText,
    FileType,
    Film,
    FolderCode,
    Image,
    ImagePlay,
    NotebookText,
    PenTool,
    Presentation,
    Sparkles,
  } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { htmlLang } from '@gladoffice/i18n'
  import { locale, t } from '../../i18n'
  import { pictureFonts, rasterizePage } from '../../export/rasterize'
  import { exportPdf } from '../../export/pdf'
  import { safeFileName, serializeDoc } from '../../export/gladoffice-file'
  import { resolveKind } from '../../export/html/kind'
  import { ensureDocumentFonts, fontsSettled } from '../../fonts/loader'
  import { kindFamily, pageHeight } from '../../utils/pages'
  import { frameCount, gifEstimate, outputSize, planVideo } from '../../export/video/plan'
  import { isVideo } from '../../video/model'
  import type { DocKind, Page } from '../../types'
  import { getEditorConfig } from '../config'
  import { confirmExportFonts, errorToast, toast } from '../overlays.svelte'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import Icon from '../ui/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import { ui } from '../uiState.svelte'

  type Format =
    | 'pptx'
    | 'handouts'
    | 'docx'
    | 'png'
    | 'jpeg'
    | 'pdf'
    | 'video'
    | 'gif'
    | 'hyperframes'
    | 'remotion'
    | 'html'
    | 'svg'
    | 'gladoffice'
  type Scale = '1' | '2' | '3'
  type Range = 'current' | 'all'

  const FORMATS: { id: Format; title: string; caption: string; icon: typeof Image }[] = [
    { id: 'png', title: 'PNG', caption: 'Best for sharing', icon: Image },
    { id: 'jpeg', title: 'JPG', caption: 'Smaller file', icon: FileImage },
    { id: 'pdf', title: 'PDF', caption: 'Print & multi-page', icon: FileText },
    { id: 'video', title: 'Video', caption: 'MP4 or WebM, with motion', icon: Film },
    { id: 'gif', title: 'Animated GIF', caption: 'Loops anywhere, no sound', icon: ImagePlay },
    // docs/spec/video.md, 5: an HTML composition HyperFrames renders to video
    {
      id: 'hyperframes',
      title: 'HyperFrames (HTML)',
      caption: 'A composition to render as video',
      icon: Clapperboard,
    },
    // docs/spec/video.md, 13: a Remotion project (video documents only)
    {
      id: 'remotion',
      title: 'Remotion project (.zip)',
      caption: 'React code to render with Remotion',
      icon: FolderCode,
    },
    { id: 'html', title: 'HTML', caption: 'Web page', icon: Code2 },
    { id: 'svg', title: 'SVG', caption: 'Editable vector', icon: PenTool },
    { id: 'gladoffice', title: 'Project file', caption: 'Re-editable .glad', icon: FileBox },
  ]

  /** the formats for developers, apart at the end of the list (docs/spec/video.md, 4) */
  const DEVELOPER: Format[] = ['hyperframes', 'remotion']

  /** what the HTML export becomes, by document kind */
  const HTML_CAPTION: Record<DocKind, string> = {
    deck: 'Presentation with animations',
    site: 'Website, page by page',
    app: 'Clickable app prototype',
    design: 'Web page',
    video: 'Web page',
  }

  const canCopyImage =
    typeof navigator !== 'undefined' && !!navigator.clipboard && 'ClipboardItem' in window

  let format = $state<Format>('png')
  let scale = $state<Scale>('2')
  let range = $state<Range>('current')
  let transparent = $state(false)
  /** HTML: the fixed export even where pages have auto layout (docs/spec/auto-layout.md) */
  let exactLayout = $state(false)
  let exporting = $state(false)
  let progress = $state<string | null>(null)
  /** why the last export failed, shown in the dialog until the next try */
  let failure = $state<string | null>(null)
  /** what the failure's Report on GitHub reports (docs/spec/quality.md, Bug reports) */
  let failureError: unknown
  let kind = $state<DocKind>(resolveKind(editor.doc))
  let htmlFormat = $state<'folder' | 'single' | null>(null)
  const htmlChoice = $derived(
    htmlFormat ?? (kind === 'site' || kind === 'app' ? 'folder' : 'single'),
  )

  const doc = $derived(editor.doc)
  const multiPage = $derived(doc.pages.length > 1)
  const currentH = $derived(pageHeight(doc, editor.page))

  const close = () => {
    ui.dialog = null
  }
  /** Escape, ✕ or the backdrop: ignored while a video is being made, which only the progress
   *  row's Cancel stops (docs/spec/video.md, 4; shell.md, Closing never cancels silently) */
  const dismiss = () => {
    if (exporting && animated) return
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
  /** decks and designs play as video; websites and apps do not */
  const moving = $derived(resolveKind(doc) === 'deck' || kindFamily(resolveKind(doc)) === 'design')
  const shown = $derived(
    (moving
      ? FORMATS
      : FORMATS.filter((f) => !['video', 'gif', 'hyperframes'].includes(f.id))
    ).filter((f) => f.id !== 'remotion' || isVideo(doc)),
  )
  const PPTX = {
    id: 'pptx' as const,
    title: 'PowerPoint',
    caption: 'Editable slides (.pptx)',
    icon: Presentation,
  }
  // a deck exports to PowerPoint first, when the host can write it, then handouts; a
  // design also exports to PowerPoint, a slide a page (docs/spec/conversions.md, 7)
  const formats = $derived(
    resolveKind(doc) === 'deck'
      ? [
          ...(config.toPptx ? [PPTX] : []),
          {
            id: 'handouts' as const,
            title: 'Handouts (Word)',
            caption: 'Slides with their notes',
            icon: NotebookText,
          },
          ...shown,
        ]
      : resolveKind(doc) === 'design'
        ? [
            ...shown,
            ...(config.toPptx ? [PPTX] : []),
            {
              id: 'docx' as const,
              title: 'Word',
              caption: 'Editable document (.docx)',
              icon: FileType,
            },
          ]
        : shown,
  )

  // Video and animated GIF (docs/spec/editors.md, Video and animated GIF export)
  type Container = 'mp4' | 'webm'
  let container = $state<Container>('mp4')
  let videoRes = $state<'720' | '1080' | 'page'>('1080')
  let gifRes = $state<'360' | '480' | '720'>('480')
  let videoFps = $state<'30' | '60'>('30')
  let gifFps = $state<'10' | '15'>('10')
  /** the animated image written: GIF, APNG or animated WebP (editors.md, Video and animated GIF export) */
  let imageFormat = $state<'gif' | 'apng' | 'webp'>('gif')
  /** whether this browser writes WebP (Safari writes a PNG when asked for one); asked once */
  let webpProbe: boolean | undefined
  const canWriteWebp = () => {
    if (webpProbe === undefined)
      try {
        const c = document.createElement('canvas')
        c.width = c.height = 1
        webpProbe = c.toDataURL('image/webp').startsWith('data:image/webp')
      } catch {
        webpProbe = false
      }
    return webpProbe
  }
  let perPage = $state<'3' | '5' | '8' | '10'>('5')
  /** Sound (docs/spec/video.md, 4): null follows the document (on when it has any sound) */
  let soundChoice = $state<boolean | null>(null)
  /** Captions (docs/spec/video.md, 10): null follows the document (on when it has any) */
  let captionsChoice = $state<boolean | null>(null)
  /** Subtitle file: also save the captions as an .srt beside the video (off by default) */
  let subtitleFile = $state(false)
  const hasCaptions = $derived(
    doc.kind === 'video' && !!doc.captions?.cues.some((c) => c.text.trim()),
  )
  const captionsOn = $derived(hasCaptions && (captionsChoice ?? true))
  let videoAbort: AbortController | null = null
  /** frames done while a video is made */
  let frames = $state<{ done: number; total: number; realtime: boolean } | null>(null)
  const animated = $derived(format === 'video' || format === 'gif')
  const videoPages = $derived(
    range === 'all' && multiPage ? doc.pages.map((_, i) => i) : [editor.pageIndex],
  )
  /** what plays, as the options stand */
  const plan = $derived(
    animated ? planVideo(doc, { pages: videoPages, perPage: Number(perPage) * 1000 }) : null,
  )
  /** the sound planner, loaded with Video or GIF (never in an editor's first open: video.md, 2) */
  let audioPlan = $state.raw<typeof import('../../export/video/audio-plan') | null>(null)
  const loadAudioPlan = async () => (audioPlan ??= await import('../../export/video/audio-plan'))
  $effect(() => {
    if (animated && !audioPlan) void loadAudioPlan().catch(() => undefined)
  })
  const soundOn = $derived(
    soundChoice ?? (!!plan && !!audioPlan && audioPlan.planAudio(doc, plan).length > 0),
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
    pages: videoPages,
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

  /** the notice after a video export: what it could not do as the show does */
  const videoNotice = (
    notes: string[],
    simplified: string[],
    skipped: string[],
    ext: string,
  ): string => {
    const lines: string[] = []
    for (const n of notes) {
      if (n === 'fallback')
        lines.push(
          t('This browser cannot write {format}, so the video was saved as {other}.', {
            format: container === 'mp4' ? 'MP4' : 'WebM',
            other: ext === 'mp4' ? 'MP4' : 'WebM',
          }),
        )
      else if (n === 'morph') lines.push(t('Morph plays as a fade.'))
      else if (n === 'poster') lines.push(t('Videos in the pages show their poster frame.'))
      else if (n === 'no-sound')
        lines.push(t('This browser cannot write sound into a video, so this one has none.'))
      else if (n === 'gif-no-sound') lines.push(t('An animated GIF has no sound.'))
      else if (n === 'image-no-sound')
        lines.push(
          t('An animated {format} has no sound.', { format: ext === 'webp' ? 'WebP' : 'APNG' }),
        )
      else if (n === 'artwork-still')
        lines.push(t('An animated picture from another app is shown still in the video.'))
      else if (n === 'sound-skipped')
        lines.push(
          t('Some sounds could not be read and are left out: {names}', {
            names: skipped.join(', '),
          }),
        )
      else if (n === 'simplified')
        lines.push(
          t('Some motion is simplified in video: {effects}', { effects: simplified.join(', ') }),
        )
    }
    return lines.length ? t('Exported. {notes}', { notes: lines.join(' ') }) : t('Exported')
  }
  // …and starts on it
  if (untrack(() => config.toPptx && resolveKind(editor.doc) === 'deck')) format = 'pptx'
  /** a format the user picked in this dialog (it then stays theirs) */
  let picked = false
  // a video document's export opens on Video, its whole video (docs/spec/video.md, 4)
  $effect(() => {
    if (ui.dialog !== 'export') return
    untrack(() => {
      if (!picked && format === 'png' && isVideo(doc)) pickFormat('video')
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
    })
  })

  // Website & App: the user's AI provider rebuilds the design as semantic, responsive code
  let generating = $state(false)
  const generateCode = async () => {
    if (!config.askAi || !config.onOpenCode || generating) return
    generating = true
    try {
      const { generateSemanticCode } = await import('../../export/semantic')
      const html = await generateSemanticCode(doc, kind, { complete: config.askAi })
      config.onOpenCode(`${safeFileName(doc.name)}.html`, html)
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
  const rasterize = (
    page: Page,
    clear: boolean,
    type: 'png' | 'jpeg',
    fonts?: ReturnType<typeof pictureFonts>,
  ) =>
    rasterizePage(
      clear ? { ...page, background: 'transparent' } : page,
      doc.width,
      pageHeight(doc, page),
      {
        scale: parseInt(scale, 10),
        format: type,
        number: doc.pages.indexOf(page) + 1,
        ...(fonts ? { fonts } : {}),
      },
    )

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
    const onMissingFonts = (families: string[]) => (missingFonts = families)
    try {
      // "Exporting…" paints before the work starts (docs/spec/editors.md, Design, Exports)
      await nextPaint()
      if (['pdf', 'png', 'jpeg', 'handouts'].includes(format) && !(await confirmExportFonts(doc)))
        return
      const name = safeFileName(doc.name)
      const pageIndex = editor.pageIndex
      if (format === 'pptx') {
        if (!config.toPptx) return
        // one slide size: a design's pages of other heights fit the first page's
        const { slidesOfOneSize } = await import('../../export/pptx-pages')
        const { bytes, skipped } = await config.toPptx(slidesOfOneSize(doc))
        saved = await save(
          new Blob([bytes.slice()], {
            type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          }),
          `${name}.pptx`,
        )
        if (saved && skipped)
          toast(t('{count} elements could not be exported to PowerPoint', { count: skipped }))
      } else if (format === 'docx') {
        // Design → Word (docs/spec/design-docx-export.md): the converter loads on this
        // export; the document's fonts load first, or text is measured in fallback faces
        await ensureDocumentFonts(doc)
        await fontsSettled()
        const { exportDocx } = await import('../../export/docx')
        const blob = await exportDocx(doc, {
          pageIndexes: range === 'all' && multiPage ? undefined : [pageIndex],
          onProgress: (done, total) =>
            (progress = t('Exporting page {n}/{total}…', { n: done, total })),
        })
        saved = await save(blob, `${name}.docx`)
      } else if (format === 'handouts') {
        // the Word writer loads on this export (docs/spec/conversions.md, Handouts)
        const { exportHandouts } = await import('../../export/handouts')
        const blob = await exportHandouts(doc, {
          label: (n) => t('Slide {n}', { n }),
          onProgress: (done, total) =>
            (progress = t('Exporting page {n}/{total}…', { n: done, total })),
        })
        saved = await save(blob, `${name}-handouts.docx`)
      } else if (format === 'html') {
        const output = htmlChoice
        const selectedKind = kind
        // export code loads on demand
        const { exportHtml } = await import('../../export/html/bundle')
        // a website or app carries both colour schemes (docs/spec/editors.md, Light and dark colours)
        const scheme =
          selectedKind === 'site' || selectedKind === 'app'
            ? await editor.loadScheme().catch(() => null)
            : null
        saved = await save(
          await exportHtml(doc, selectedKind, {
            format: output,
            onMissingFonts,
            uiLang: htmlLang(locale.current),
            exact: exactLayout,
            ...(scheme ? { scheme } : {}),
          }),
          output === 'folder' ? `${name}-html.zip` : `${name}.html`,
        )
        notice = 'Exported. Not embedded, so other devices may show another font: {fonts}'
      } else if (format === 'svg') {
        const [{ exportSvg }, { measureTextLines }] = await Promise.all([
          import('../../export/svg'),
          import('../../export/measureText'),
        ])
        await fontsSettled()
        const pages = range === 'all' && multiPage ? doc.pages.map((_, i) => i) : [pageIndex]
        const blob = await exportSvg(doc, pages, { measure: measureTextLines, onMissingFonts })
        saved = await save(blob, pages.length > 1 ? `${name}-svg.zip` : `${name}.svg`)
        notice = 'Exported. Not embedded, so other devices may show another font: {fonts}'
      } else if (format === 'video' || format === 'gif') {
        // the encoder and its worker load on demand
        const [{ exportVideo }] = await Promise.all([
          import('../../export/video'),
          // Sound's default reads the planner: an export started before it loaded keeps it
          loadAudioPlan(),
        ])
        videoAbort = new AbortController()
        frames = { done: 0, total: summary?.frames ?? 0, realtime: false }
        const out = await exportVideo(doc, videoOptions, {
          signal: videoAbort.signal,
          onProgress: (done, total, realtime) => (frames = { done, total, realtime }),
        })
        saved = await save(out.blob, `${name}.${out.ext}`)
        // the captions as a subtitle file beside it (docs/spec/video.md, 10)
        if (saved && format === 'video' && hasCaptions && subtitleFile) {
          const { captionsFile, SUBTITLE_TYPES } = await import('../../video/subtitles')
          const srt = new Blob([captionsFile(doc, 'srt')], { type: SUBTITLE_TYPES.srt })
          await save(srt, `${name}.srt`)
        }
        if (saved) {
          toast(videoNotice(out.notes, out.simplified, out.skipped, out.ext), { duration: 8000 })
          close()
          return
        }
      } else if (format === 'hyperframes') {
        const { exportHyperFrames } = await import('../../export/hyperframes')
        const out = await exportHyperFrames(doc, { uiLang: htmlLang(locale.current) })
        missingFonts = out.missingFonts
        saved = await save(out.blob, `${name}-hyperframes.zip`)
        const kept = [...new Set(out.lossy.map((l) => l.name))]
        if (saved && kept.length) {
          toast(
            t('Exported. Some motion stays at its end state: {elements}', {
              elements: kept.join(', '),
            }),
            { duration: 8000 },
          )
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
        saved = await save(
          new Blob([serializeDoc(doc)], { type: 'application/vnd.gladoffice+json' }),
          `${name}.glad`,
        )
      } else if (format === 'pdf') {
        const blob = await exportPdf(doc, {
          pageIndexes: range === 'current' ? [pageIndex] : undefined,
          scale: parseInt(scale, 10),
          onProgress: (done, total) =>
            (progress = t('Exporting page {n}/{total}…', { n: done, total })),
          onMissingFonts,
        })
        saved = await save(blob, `${name}.pdf`)
        notice = 'Exported. Text in {fonts} is part of the page image, not selectable text'
      } else {
        const ext = format === 'jpeg' ? 'jpg' : 'png'
        const clear = transparent && format === 'png'
        if (range === 'all' && multiPage) {
          // one set of picture fonts for every page: each font file is fetched once
          const fonts = pictureFonts()
          const pictures: Blob[] = []
          for (let i = 0; i < doc.pages.length; i++) {
            progress = t('Exporting page {n}/{total}…', { n: i + 1, total: doc.pages.length })
            await nextPaint()
            pictures.push(await rasterize(doc.pages[i], clear, format, fonts))
          }
          // every page in one ZIP (docs/spec/conversions.md, All pages as one ZIP)
          const { zipPictures } = await import('../../export/images')
          saved = await save(await zipPictures(name, ext, pictures), `${name}-${ext}.zip`)
        } else {
          saved = await save(await rasterize(doc.pages[pageIndex], clear, format), `${name}.${ext}`)
        }
      }
      // a closed save dialog exports nothing: the dialog stays for another try
      if (!saved) return
      // one toast at a time: the notice is the "Exported" message itself
      if (missingFonts.length && notice)
        toast(t(notice, { fonts: missingFonts.join(', ') }), { duration: 8000 })
      else toast(t('Exported'))
      close()
    } catch (err) {
      // a cancelled video: nothing saved, the dialog stays for another try
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (animated) toast(t('Export cancelled'))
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
        if (!(await confirmExportFonts(editor.documentNow)))
          throw new DOMException('Copy cancelled', 'AbortError')
        return rasterize(editor.page, transparent, 'png')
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

{#snippet tile(f: (typeof formats)[number])}
  {@const selected = format === f.id}
  <button
    type="button"
    title={t('Export as {format}', { format: t(f.title) })}
    data-export-format={f.id}
    onclick={() => {
      picked = true
      pickFormat(f.id)
    }}
    class="format"
    class:selected
  >
    <div class="format-head">
      <Icon icon={f.icon} size={15} class="format-icon" />
      <span class="format-title">{t(f.title)}</span>
    </div>
    <div class="format-desc">
      {t(f.id === 'html' ? HTML_CAPTION[kind] : f.caption)}
    </div>
  </button>
  {#if f.id === 'html' && selected}
    <div class="wide">
      <Segmented
        options={[
          { value: 'folder' as const, label: t('Website folder (.zip)') },
          { value: 'single' as const, label: t('Single HTML file') },
        ]}
        value={htmlChoice}
        onChange={pickHtmlFormat}
        disabled={exporting}
      />
    </div>
  {/if}
{/snippet}

<Modal open={ui.dialog === 'export'} onClose={dismiss} title={t('Export')}>
  <div class="formats">
    {#each formats.filter((f) => !DEVELOPER.includes(f.id)) as f (f.id)}
      {@render tile(f)}
    {/each}
  </div>
  {#if formats.some((f) => DEVELOPER.includes(f.id))}
    <!-- formats a first-time user cannot judge, apart at the end (docs/spec/video.md, 4) -->
    <div
      class="developer-formats"
      role="group"
      aria-labelledby="export-developers"
      data-developer-formats
    >
      <div id="export-developers" class="dev-title">
        {t('For developers')}
      </div>
      <div class="formats">
        {#each formats.filter((f) => DEVELOPER.includes(f.id)) as f (f.id)}
          {@render tile(f)}
        {/each}
      </div>
    </div>
  {/if}

  {#if format === 'html'}
    <div class="html-options">
      <div class="option-row wide-gap">
        <span class="option-label">{t('Export as')}</span>
        <Segmented
          options={[
            { value: 'deck', label: t('Slides') },
            { value: 'site', label: t('Website') },
            { value: 'app', label: t('App') },
            { value: 'design', label: t('Pages') },
          ]}
          value={kind}
          onChange={(k) => (kind = k)}
        />
      </div>
      {#if htmlChoice === 'folder'}<p class="note">
          {t(
            'A zip with HTML files, images, design tokens and a README — open index.html, or hand it to a developer or AI agent to build from.',
          )}
        </p>{/if}
      {#if config.askAi && config.onOpenCode && (kind === 'site' || kind === 'app')}
        <!-- .gladoffice-ai: hidden by the host until an AI provider is configured -->
        <button
          type="button"
          disabled={generating}
          onclick={() => void generateCode()}
          title={t('Responsive HTML and CSS written by your AI provider, opened as code')}
          class="gladoffice-ai export-code"
        >
          <Icon icon={Sparkles} size={14} />
          {generating ? t('Generating code…') : t('Generate semantic code')}
        </button>
      {/if}
    </div>
  {/if}

  {#if animated}
    <div class="motion-options">
      {#if format === 'video'}
        <div class="option-row">
          <span class="option-label">{t('Export as')}</span>
          <Segmented
            options={[
              { value: 'mp4', label: 'MP4' },
              { value: 'webm', label: 'WebM' },
            ]}
            value={container}
            onChange={(c) => (container = c)}
          />
        </div>
        <div class="option-row">
          <span class="option-label">{t('Resolution')}</span>
          <Segmented
            options={[
              { value: '720' as const, label: '720p', title: sizeTitle(720) },
              { value: '1080' as const, label: '1080p', title: sizeTitle(1080) },
              ...(kindFamily(resolveKind(doc)) === 'design'
                ? [{ value: 'page' as const, label: t('Page size'), title: sizeTitle('page') }]
                : []),
            ]}
            value={videoRes}
            onChange={(r) => (videoRes = r)}
          />
        </div>
        <div class="option-row">
          <span class="option-label">{t('Frame rate')}</span>
          <Segmented
            options={(['30', '60'] as const).map((f) => ({
              value: f,
              label: t('{n} fps', { n: f }),
            }))}
            value={videoFps}
            onChange={(f) => (videoFps = f)}
          />
        </div>
      {:else}
        <div class="option-row">
          <span class="option-label">{t('Export as')}</span>
          <Segmented
            options={[
              { value: 'gif' as const, label: 'GIF' },
              { value: 'apng' as const, label: 'APNG' },
              ...(canWriteWebp() ? [{ value: 'webp' as const, label: 'WebP' }] : []),
            ]}
            value={imageFormat}
            onChange={(f) => (imageFormat = f)}
          />
        </div>
        <div class="option-row">
          <span class="option-label">{t('Resolution')}</span>
          <Segmented
            options={(['360', '480', '720'] as const).map((r) => ({
              value: r,
              label: `${r}p`,
              title: sizeTitle(Number(r)),
            }))}
            value={gifRes}
            onChange={(r) => (gifRes = r)}
          />
        </div>
        <div class="option-row">
          <span class="option-label">{t('Frame rate')}</span>
          <Segmented
            options={(['10', '15'] as const).map((f) => ({
              value: f,
              label: t('{n} fps', { n: f }),
            }))}
            value={gifFps}
            onChange={(f) => (gifFps = f)}
          />
        </div>
      {/if}
      <!-- a video document's scenes have their own lengths (export/video/plan.ts) -->
      {#if !isVideo(doc)}
        <div class="option-row">
          <span class="option-label">{t('Seconds per page')}</span>
          <Segmented
            options={(['3', '5', '8', '10'] as const).map((s) => ({
              value: s,
              label: t('{n} s', { n: s }),
            }))}
            value={perPage}
            onChange={(s) => (perPage = s)}
          />
        </div>
      {/if}
      {#if format === 'video'}
        <label class="toggle-row">
          <span class="option-label">{t('Sound')}</span>
          <input
            type="checkbox"
            class="sr-only"
            checked={soundOn}
            onchange={(e) => (soundChoice = e.currentTarget.checked)}
            data-testid="export-sound"
          />
          <span aria-hidden="true" class="checkbox" class:on={soundOn}>
            <Icon icon={Check} size={12} strokeWidth={3} />
          </span>
        </label>
      {/if}
      {#if hasCaptions}
        <label class="toggle-row">
          <span class="option-label">{t('Captions')}</span>
          <input
            type="checkbox"
            class="sr-only"
            checked={captionsOn}
            onchange={(e) => (captionsChoice = e.currentTarget.checked)}
            data-testid="export-captions"
          />
          <span aria-hidden="true" class="checkbox" class:on={captionsOn}>
            <Icon icon={Check} size={12} strokeWidth={3} />
          </span>
        </label>
        {#if format === 'video'}
          <label class="toggle-row">
            <span class="option-label">{t('Subtitle file (.srt)')}</span>
            <input
              type="checkbox"
              class="sr-only"
              bind:checked={subtitleFile}
              data-testid="export-subtitles"
            />
            <span aria-hidden="true" class="checkbox" class:on={subtitleFile}>
              <Icon icon={Check} size={12} strokeWidth={3} />
            </span>
          </label>
        {/if}
      {/if}
      {#if summary}
        <p class="note" data-video-summary>
          {t('{time} long, {frames} frames', { time: summary.time, frames: summary.frames })}
          · {summary.size.width} × {summary.size.height}px
        </p>
        {#if format === 'gif' && imageFormat === 'gif' && summary.gifMb > 15}
          <p class="video-note">
            {t('This GIF may be large (about {size} MB). A video is much smaller.', {
              size: summary.gifMb,
            })}
          </p>
        {/if}
      {/if}
    </div>
  {/if}

  {#if !['gladoffice', 'html', 'svg', 'handouts', 'docx', 'hyperframes', 'remotion'].includes(format) && !animated}
    <div class="option-row quality-row">
      <span class="option-label">{t('Quality')}</span>
      <Segmented
        options={(['1', '2', '3'] as const).map((s) => ({
          value: s,
          label: `${s}x`,
          title: `${doc.width * Number(s)} × ${currentH * Number(s)}px`,
        }))}
        value={scale}
        onChange={(s) => (scale = s)}
      />
    </div>
  {/if}

  {#if format === 'html' && (kind === 'site' || kind === 'app') && editor.doc.pages.some((p) => p.autoLayout)}
    <label class="toggle-row spaced">
      <span class="option-label">{t('Exact layout')}</span>
      <input
        type="checkbox"
        class="sr-only"
        bind:checked={exactLayout}
        data-testid="export-exact-layout"
      />
      <span aria-hidden="true" class="checkbox" class:on={exactLayout}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
  {/if}

  {#if format === 'png'}
    <label class="toggle-row spaced">
      <span class="option-label">{t('Transparent background')}</span>
      <input type="checkbox" class="sr-only" bind:checked={transparent} />
      <span aria-hidden="true" class="checkbox" class:on={transparent}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
  {/if}

  {#if !['gladoffice', 'html', 'handouts', 'hyperframes', 'remotion'].includes(format) && multiPage}
    <div class="option-row pages-row">
      <span class="option-label">{isVideo(doc) ? t('Scenes') : t('Pages')}</span>
      <Segmented
        options={[
          { value: 'current', label: isVideo(doc) ? t('Current scene') : t('Current page') },
          { value: 'all', label: t('All ({count})', { count: doc.pages.length }) },
        ]}
        value={range}
        onChange={(r) => (range = r)}
      />
    </div>
  {/if}

  <!-- the progress, Export and a failure stay in view below the options (Modal's footer) -->
  {#snippet footer()}
    {#if frames}
      <!-- a video in the making: frames done of all, and Cancel -->
      <div class="progress-box" data-video-progress>
        <progress
          class="video-progress"
          aria-label={t('Exporting…')}
          max={frames.total || 1}
          value={frames.done}
        ></progress>
        <div class="option-row wide-gap">
          <span class="frame-count">
            {frames.realtime
              ? t('Recording in real time, frame {n} of {total}', {
                  n: frames.done,
                  total: frames.total,
                })
              : t('Frame {n} of {total}', { n: frames.done, total: frames.total })}
          </span>
          <button type="button" onclick={() => videoAbort?.abort()} class="cancel">
            {t('Cancel')}
          </button>
        </div>
      </div>
    {:else}
      <button
        type="button"
        disabled={exporting}
        aria-busy={exporting}
        onclick={handleExport}
        class="export"
      >
        {exporting ? (progress ?? t('Exporting…')) : t('Export')}
      </button>
    {/if}
    {#if failure}
      <p role="alert" class="failure">
        {failure}
        {#if canCopyEditorError()}
          <button
            type="button"
            class="report"
            onclick={() => copyEditorError(failureError ?? failure)}>{t('Report on GitHub')}</button
          >
        {/if}
      </p>
    {/if}
    {#if canCopyImage && (format === 'png' || format === 'jpeg')}
      <button
        type="button"
        disabled={exporting}
        onclick={() => void copyToClipboard()}
        class="copy-image"
      >
        <Icon icon={ClipboardCopy} size={14} />
        {t('Copy this page as an image')}
      </button>
    {/if}
  {/snippet}
</Modal>

<style>
  .format {
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    padding: 0.75rem;
    text-align: left;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    border-color: var(--color-ink-200);
    transition-duration: 150ms;
  }

  .selected {
    border-color: var(--color-brand-500);
    background-color: color-mix(in oklab, var(--color-brand-50) 50%, transparent);
  }

  @media (hover: hover) {
    .format:not(.selected):hover {
      border-color: var(--color-ink-300);
    }
  }

  .format :global(.format-icon) {
    color: var(--color-ink-400);
  }

  .selected :global(.format-icon) {
    color: var(--color-brand-600);
  }

  .format-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .format-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-ink-900);
  }

  .format-desc {
    margin-top: 0.125rem;
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .wide {
    grid-column: span 2 / span 2;
  }

  .formats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .developer-formats {
    margin-top: 0.75rem;
  }

  .dev-title {
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .html-options {
    margin-top: 1rem;
  }

  .html-options > :global(:not(:last-child)) {
    margin-block-start: 0;
    margin-block-end: 0.5rem;
  }

  .wide-gap {
    gap: 0.75rem;
  }

  .note {
    font-size: 11px;
    line-height: 1.625;
    color: var(--color-ink-400);
  }

  .export-code {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-brand-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-brand-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .export-code:hover {
      background-color: var(--color-brand-50);
    }
  }

  .motion-options {
    margin-top: 1rem;
  }

  .motion-options > :global(:not(:last-child)) {
    margin-block-start: 0;
    margin-block-end: 0.75rem;
  }

  .toggle-row {
    display: flex;
    cursor: pointer;
    align-items: center;
    justify-content: space-between;
    -webkit-user-select: none;
    user-select: none;
  }

  /* visually hidden; the class name also keeps it out of the E2E reachability checks */
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
  }

  .checkbox {
    display: flex;
    height: 18px;
    width: 18px;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-300);
    background-color: var(--color-surface);
    color: transparent;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .checkbox.on {
    border-color: var(--color-brand-600);
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  .video-note {
    font-size: 11px;
    line-height: 1.625;
    color: var(--color-ink-600);
  }

  .quality-row {
    margin-top: 1rem;
  }

  .spaced,
  .pages-row {
    margin-top: 0.75rem;
  }

  .progress-box > :global(:not(:last-child)) {
    margin-block-start: 0;
    margin-block-end: 0.5rem;
  }

  .frame-count {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .cancel {
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .cancel:hover {
      background-color: var(--color-ink-50);
    }
  }

  .export {
    width: 100%;
    border-radius: 0.75rem;
    background-color: var(--color-brand-600);
    padding-block: 0.625rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    color: var(--color-on-brand);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .export:hover {
      background-color: var(--color-brand-700);
    }
  }

  .failure {
    margin-top: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .report {
    margin-left: 0.25rem;
    cursor: pointer;
    text-decoration-line: underline;
  }

  .copy-image {
    margin-top: 0.5rem;
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .copy-image:hover {
      background-color: var(--color-ink-50);
    }
  }

  .option-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .option-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
  }

  /* the video's native progress bar, drawn in the editor's tokens */
  .video-progress {
    height: 0.5rem;
    width: 100%;
    overflow: hidden;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-100);
    display: block;
    border: 0;
    appearance: none;
    color: var(--color-brand-600);
  }
  .video-progress::-webkit-progress-bar {
    background: var(--color-ink-100);
  }
  .video-progress::-webkit-progress-value {
    border-radius: 9999px;
    background: var(--color-brand-600);
    transition: inline-size 0.15s;
  }
  .video-progress::-moz-progress-bar {
    border-radius: 9999px;
    background: var(--color-brand-600);
  }
  @media (prefers-reduced-motion: reduce) {
    .video-progress::-webkit-progress-value {
      transition: none;
    }
  }
</style>
