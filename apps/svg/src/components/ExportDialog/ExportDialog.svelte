<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { untrack } from 'svelte'
  import { on } from 'svelte/events'
  import { exportAnimatedSvg } from '../../io/animated-svg-export'
  import { exportLottie } from '../../io/lottie-export'
  import { exportPng, frameSize, frameSvg } from '../../io/png-export'
  import { exportStaticSvg } from '../../io/svg-export'
  import type { Project } from '../../model/types'
  import { getEditor } from '../../store/editor.svelte'

  type ExportFormat = 'animated-svg' | 'static-svg' | 'png' | 'lottie'
  type BackgroundMode = 'project' | 'transparent' | 'custom'

  const FORMAT_DETAILS: Record<
    ExportFormat,
    { extension: string; mimeType: string; labelKey: string }
  > = {
    'animated-svg': {
      extension: '.svg',
      mimeType: 'image/svg+xml',
      labelKey: 'export.animatedSvg',
    },
    'static-svg': { extension: '.svg', mimeType: 'image/svg+xml', labelKey: 'export.staticSvg' },
    png: { extension: '.png', mimeType: 'image/png', labelKey: 'export.png' },
    lottie: { extension: '.json', mimeType: 'application/json', labelKey: 'export.lottie' },
  }

  const FORMATS = Object.keys(FORMAT_DETAILS) as ExportFormat[]

  const PNG_SCALES = [1, 2, 3]

  function filenameStem(name: string, untitled: string): string {
    const cleaned = name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
    return cleaned || untitled
  }

  function filenameWithExtension(filename: string, extension: string, untitled: string): string {
    const stem = filename.trim().replace(/\.(json|svg|png)$/i, '')
    return `${filenameStem(stem, untitled)}${extension}`
  }

  function escapeHtml(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  }

  interface PreviewColors {
    scheme: 'light' | 'dark'
    text: string
    background: string
  }

  /** The JSON source preview is chrome: it takes the editor's theme tokens. */
  function jsonPreview(contents: string, colors: PreviewColors): string {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html{color-scheme:${colors.scheme}}body{margin:0;padding:20px;color:${colors.text};background:${colors.background};font:12px/1.55 ui-monospace,monospace;white-space:pre-wrap}pre{margin:0}</style></head><body><pre>${escapeHtml(contents)}</pre></body></html>`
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
    project,
    currentTime,
    onClose,
  }: { project: Project; currentTime: number; onClose(): void } = $props()

  const editor = getEditor()
  const { t, translateMessage } = editor

  function byteSize(bytes: number): string {
    if (bytes < 1024) return t('export.size.bytes', { size: bytes })
    if (bytes < 1024 * 1024) return t('export.size.kilobytes', { size: (bytes / 1024).toFixed(1) })
    return t('export.size.megabytes', { size: (bytes / (1024 * 1024)).toFixed(1) })
  }

  // Design mode has no animation on screen, so it opens on the static export.
  let format = $state<ExportFormat>(editor.mode.mode === 'design' ? 'static-svg' : 'animated-svg')
  let loop = $state(true)
  let filename = $state(untrack(() => `${filenameStem(project.name, t('export.untitled'))}.svg`))
  let pngScale = $state(1)
  let backgroundMode = $state<BackgroundMode>('project')
  let customBackground = $state(untrack(() => project.background))
  let busy = $state(false)

  const lottieExport = $derived(exportLottie(project))
  const pngBackground = $derived(
    backgroundMode === 'transparent'
      ? null
      : backgroundMode === 'custom'
        ? customBackground
        : project.background,
  )
  const contents = $derived.by(() => {
    if (format === 'animated-svg') return exportAnimatedSvg(project, { loop })
    if (format === 'static-svg') return exportStaticSvg(project, currentTime)
    if (format === 'png') return frameSvg(project, currentTime, pngBackground)
    return JSON.stringify(lottieExport.lottie, null, 2)
  })
  // A status message stays until the exported contents change.
  let status = $derived.by(() => {
    void contents
    return ''
  })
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
  const preview = $derived(
    format === 'lottie' ? jsonPreview(contents, previewColors) : svgPreview(contents),
  )
  const size = $derived(new Blob([contents]).size)
  const pngSize = $derived(frameSize(project, pngScale))

  $effect(() =>
    on(window, 'keydown', (event) => {
      if (event.key === 'Escape' && !busy) onClose()
    }),
  )

  function chooseFormat(nextFormat: ExportFormat) {
    format = nextFormat
    filename = filenameWithExtension(
      filename,
      FORMAT_DETAILS[nextFormat].extension,
      t('export.untitled'),
    )
  }

  /** Through the shell: its save picker, a download, or the desktop dialog. */
  async function save() {
    if (busy) return
    busy = true
    const name = filenameWithExtension(filename, details.extension, t('export.untitled'))
    try {
      const bytes =
        format === 'png'
          ? await exportPng(project, {
              timeMs: currentTime,
              scale: pngScale,
              background: pngBackground,
            })
          : new TextEncoder().encode(contents)
      const written = await editor.host.exportFile({ name, bytes, mimeType: details.mimeType })
      status = written ? t('export.saved', { name }) : ''
    } catch {
      status = t('export.saveFailed')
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
    class="export-dialog"
    bind:this={dialogElement}
    role="dialog"
    aria-modal="true"
    aria-labelledby="export-dialog-title"
  >
    <header class="export-dialog-header">
      <div>
        <h1 id="export-dialog-title">{t('export.title')}</h1>
        <p>{t('export.description')}</p>
      </div>
      <button
        class="export-dialog-close"
        type="button"
        aria-label={t('export.close')}
        onclick={onClose}
        {@attach (button) => button.focus()}>{t('export.closeButton')}</button
      >
    </header>

    <div class="export-dialog-tabs" role="tablist" aria-label={t('export.format')}>
      {#each FORMATS as option (option)}
        <button
          type="button"
          role="tab"
          aria-selected={format === option}
          class={format === option ? 'is-active' : undefined}
          disabled={busy}
          onclick={() => chooseFormat(option)}>{t(FORMAT_DETAILS[option].labelKey)}</button
        >
      {/each}
    </div>

    <div class="export-dialog-body">
      <div class="export-dialog-options">
        <label class="export-filename-field">
          <span>{t('export.filename')}</span>
          <input type="text" bind:value={filename} spellcheck="false" disabled={busy} />
        </label>

        {#if format === 'png'}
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
            <span>{t('export.png.background')}</span>
            <div class="export-video-background">
              <select bind:value={backgroundMode} disabled={busy}>
                <option value="project">{t('export.png.backgroundProject')}</option>
                <option value="transparent">{t('export.png.backgroundTransparent')}</option>
                <option value="custom">{t('export.png.backgroundCustom')}</option>
              </select>
              {#if backgroundMode === 'custom'}
                <input
                  type="color"
                  aria-label={t('export.png.backgroundColorAria')}
                  bind:value={customBackground}
                  disabled={busy}
                />
              {/if}
            </div>
          </div>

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
          <label class={['export-loop-option', format !== 'animated-svg' && 'is-disabled']}>
            <input type="checkbox" bind:checked={loop} disabled={format !== 'animated-svg'} />
            <span><strong>{t('export.loop')}</strong><small>{t('export.loopHint')}</small></span>
          </label>

          <div class="export-file-meta">
            <span>{t('export.fileSize')}</span>
            <output>{byteSize(size)}</output>
          </div>
          {#if format === 'lottie' && lottieExport.warnings.length > 0}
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
          <span>{t(format === 'lottie' ? 'export.source' : 'export.live')}</span>
        </div>
        <iframe title={t('export.previewAria')} sandbox="" srcdoc={preview}></iframe>
      </div>
    </div>

    <footer class="export-dialog-footer">
      <span class="export-dialog-status" role="status">{status}</span>
      <div>
        <button
          class="export-action-secondary"
          type="button"
          disabled={format === 'png'}
          onclick={() => {
            void copyText(contents)
              .then(() => {
                status = t('export.copied')
              })
              .catch(() => {
                status = t('export.copyFailed')
              })
          }}>{t('export.copy')}</button
        >
        <button
          class="export-action-primary"
          type="button"
          disabled={busy}
          onclick={() => void save()}>{t('export.download')}</button
        >
      </div>
    </footer>
  </section>
</div>
