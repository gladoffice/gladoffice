<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import {
    Check,
    ClipboardCopy,
    Code2,
    FileBox,
    FileImage,
    FileText,
    Image,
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
  import { fontsSettled } from '../../fonts/loader'
  import { pageHeight } from '../../utils/pages'
  import { toBase64 } from '../../utils/base64'
  import type { DocKind, Page } from '../../types'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import { ui } from '../uiState.svelte'

  type Format = 'pptx' | 'png' | 'jpeg' | 'pdf' | 'html' | 'svg' | 'gladoffice'
  type Scale = '1' | '2' | '3'
  type Range = 'current' | 'all'

  const FORMATS: { id: Format; title: string; caption: string; icon: typeof Image }[] = [
    { id: 'png', title: 'PNG', caption: 'Best for sharing', icon: Image },
    { id: 'jpeg', title: 'JPG', caption: 'Smaller file', icon: FileImage },
    { id: 'pdf', title: 'PDF', caption: 'Print & multi-page', icon: FileText },
    { id: 'html', title: 'HTML', caption: 'Web page', icon: Code2 },
    { id: 'svg', title: 'SVG', caption: 'Editable vector', icon: PenTool },
    { id: 'gladoffice', title: 'Project file', caption: 'Re-editable .glad', icon: FileBox },
  ]

  /** what the HTML export becomes, by document kind */
  const HTML_CAPTION: Record<DocKind, string> = {
    deck: 'Presentation with animations',
    site: 'Website, page by page',
    app: 'Clickable app prototype',
    design: 'Web page',
  }

  const canCopyImage =
    typeof navigator !== 'undefined' && !!navigator.clipboard && 'ClipboardItem' in window

  let format = $state<Format>('png')
  let scale = $state<Scale>('2')
  let range = $state<Range>('current')
  let transparent = $state(false)
  let exporting = $state(false)
  let progress = $state<string | null>(null)
  /** why the last export failed, shown in the dialog until the next try */
  let failure = $state<string | null>(null)
  let kind = $state<DocKind>(resolveKind(editor.doc))

  const doc = $derived(editor.doc)
  const multiPage = $derived(doc.pages.length > 1)
  const currentH = $derived(pageHeight(doc, editor.page))

  const close = () => (ui.dialog = null)
  const config = getEditorConfig()
  // a deck exports to PowerPoint first, when the host can write it
  const formats = $derived(
    config.toPptx && resolveKind(doc) === 'deck'
      ? [
          {
            id: 'pptx' as const,
            title: 'PowerPoint',
            caption: 'Editable slides (.pptx)',
            icon: Presentation,
          },
          ...FORMATS,
        ]
      : FORMATS,
  )
  // …and starts on it
  if (untrack(() => config.toPptx && resolveKind(editor.doc) === 'deck')) format = 'pptx'

  // Website & App: the user's AI provider rebuilds the design as semantic, responsive code
  let generating = $state(false)
  const generateCode = async () => {
    if (!config.askAi || !config.onOpenCode || generating) return
    generating = true
    try {
      const { generateSemanticCode } = await import('../../export/semantic')
      const html = await generateSemanticCode(doc, kind, {
        complete: config.askAi,
        renderFirstPage: async () => {
          const blob = await rasterize(doc.pages[0], false, 'png')
          return { base64: toBase64(new Uint8Array(await blob.arrayBuffer())), mime: 'image/png' }
        },
      })
      config.onOpenCode(`${safeFileName(doc.name)}.html`, html)
      close()
    } catch (err) {
      toast(
        t('Could not generate code: {error}', {
          error: err instanceof Error ? err.message : String(err),
        }),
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
    format = f
    failure = null
    // PDFs are usually the whole document
    if (f === 'pdf' && multiPage) range = 'all'
  }

  /** hand an export to the host to save; false when the user closed the save dialog */
  const save = (blob: Blob, filename: string) => config.saveExport(blob, filename)

  const handleExport = async () => {
    if (exporting) return
    exporting = true
    progress = null
    failure = null
    let saved = true
    // the fonts the file does not carry (docs/spec/fonts.md, Exports), named in the notice
    let missingFonts: string[] = []
    let notice = ''
    const onMissingFonts = (families: string[]) => (missingFonts = families)
    try {
      const name = safeFileName(doc.name)
      const pageIndex = editor.pageIndex
      if (format === 'pptx') {
        if (!config.toPptx) return
        const { bytes, skipped } = await config.toPptx(doc)
        saved = await save(
          new Blob([bytes.slice()], {
            type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          }),
          `${name}.pptx`,
        )
        if (saved && skipped)
          toast(t('{count} elements could not be exported to PowerPoint', { count: skipped }))
      } else if (format === 'html') {
        // export code loads on demand
        const { exportHtml } = await import('../../export/html/bundle')
        saved = await save(
          await exportHtml(doc, kind, { onMissingFonts, uiLang: htmlLang(locale.current) }),
          `${name}-html.zip`,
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
        notice = 'Exported. Text in {fonts} is part of the page picture, not selectable text'
      } else {
        const ext = format === 'jpeg' ? '.jpg' : '.png'
        const clear = transparent && format === 'png'
        if (range === 'all' && multiPage) {
          // one set of picture fonts for every page: each font file is fetched once
          const fonts = pictureFonts()
          for (let i = 0; i < doc.pages.length; i++) {
            progress = t('Exporting page {n}/{total}…', { n: i + 1, total: doc.pages.length })
            saved = await save(
              await rasterize(doc.pages[i], clear, format, fonts),
              `${name}-${i + 1}${ext}`,
            )
            if (!saved) break
            // give the browser room to start each download
            if (i < doc.pages.length - 1) await new Promise((r) => setTimeout(r, 300))
          }
        } else {
          saved = await save(await rasterize(doc.pages[pageIndex], clear, format), `${name}${ext}`)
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
      console.error(err)
      // the dialog stays open: the reason stays beside the Export button
      failure = t('Export failed: {error}', {
        error: err instanceof Error ? err.message : String(err),
      })
    } finally {
      exporting = false
      progress = null
    }
  }

  const copyToClipboard = async () => {
    if (exporting) return
    exporting = true
    try {
      // ClipboardItem accepts a promise, which keeps the user activation alive
      // in Safari while the page renders
      const blob = rasterize(editor.page, transparent, 'png')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      toast(t('Copied — paste it anywhere'))
      close()
    } catch (err) {
      console.error(err)
      toast(t('Could not copy the image'))
    } finally {
      exporting = false
    }
  }

  const ROW = 'flex items-center justify-between'
  const LABEL = 'text-xs font-medium text-ink-700'
</script>

<Modal open={ui.dialog === 'export'} onClose={close} title={t('Export')}>
  <div class="grid grid-cols-2 gap-2">
    {#each formats as f (f.id)}
      {@const selected = format === f.id}
      <button
        type="button"
        title={t('Export as {format}', { format: t(f.title) })}
        onclick={() => pickFormat(f.id)}
        class="rounded-xl border p-3 text-left transition-colors {selected
          ? 'border-brand-500 bg-brand-50/50'
          : 'border-ink-200 hover:border-ink-300'}"
      >
        <div class="flex items-center gap-2">
          <Icon icon={f.icon} size={15} class={selected ? 'text-brand-600' : 'text-ink-400'} />
          <span class="text-[13px] font-semibold text-ink-900">{t(f.title)}</span>
        </div>
        <div class="mt-0.5 text-[11px] text-ink-400">
          {t(f.id === 'html' ? HTML_CAPTION[kind] : f.caption)}
        </div>
      </button>
    {/each}
  </div>

  {#if format === 'html'}
    <div class="mt-4 space-y-2">
      <div class="{ROW} gap-3">
        <span class={LABEL}>{t('Export as')}</span>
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
      <p class="text-[11px] leading-relaxed text-ink-400">
        {t(
          'A zip with HTML files, pictures, design tokens and a README — open index.html, or hand it to a developer or AI agent to build from.',
        )}
      </p>
      {#if config.askAi && config.onOpenCode && (kind === 'site' || kind === 'app')}
        <!-- .gladoffice-ai: hidden by the host until an AI provider is configured -->
        <button
          type="button"
          disabled={generating}
          onclick={() => void generateCode()}
          title={t('Responsive HTML and CSS written by your AI provider, opened as code')}
          class="gladoffice-ai flex w-full items-center justify-center gap-1.5 rounded-xl border border-brand-200 py-2 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-50 disabled:opacity-60"
        >
          <Icon icon={Sparkles} size={14} />
          {generating ? t('Generating code…') : t('Generate semantic code')}
        </button>
      {/if}
    </div>
  {/if}

  {#if format !== 'gladoffice' && format !== 'html' && format !== 'svg'}
    <div class="mt-4 {ROW}">
      <span class={LABEL}>{t('Quality')}</span>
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

  {#if format === 'png'}
    <label class="mt-3 flex cursor-pointer select-none items-center justify-between">
      <span class={LABEL}>{t('Transparent background')}</span>
      <input type="checkbox" class="sr-only" bind:checked={transparent} />
      <span
        aria-hidden="true"
        class="flex h-[18px] w-[18px] items-center justify-center rounded-md border transition-colors {transparent
          ? 'border-brand-600 bg-brand-600 text-on-brand'
          : 'border-ink-300 bg-surface text-transparent'}"
      >
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
  {/if}

  {#if format !== 'gladoffice' && format !== 'html' && multiPage}
    <div class="mt-3 {ROW}">
      <span class={LABEL}>{t('Pages')}</span>
      <Segmented
        options={[
          { value: 'current', label: t('Current page') },
          { value: 'all', label: t('All ({count})', { count: doc.pages.length }) },
        ]}
        value={range}
        onChange={(r) => (range = r)}
      />
    </div>
  {/if}

  <button
    type="button"
    disabled={exporting}
    onclick={handleExport}
    class="mt-4 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-700 disabled:cursor-default disabled:opacity-60"
  >
    {exporting ? (progress ?? t('Exporting…')) : t('Export')}
  </button>
  {#if failure}
    <p role="alert" class="mt-2 text-xs text-ink-600">{failure}</p>
  {/if}
  {#if canCopyImage && (format === 'png' || format === 'jpeg')}
    <button
      type="button"
      disabled={exporting}
      onclick={() => void copyToClipboard()}
      class="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-ink-200 py-2 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 disabled:opacity-60"
    >
      <Icon icon={ClipboardCopy} size={14} />
      {t('Copy this page as an image')}
    </button>
  {/if}
</Modal>
