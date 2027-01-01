<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { parsePrintRange } from '../renderer/print-range'
  import { showToast } from '@gladoffice/ui/toast-bus'
  import Dialog from './Dialog.svelte'

  let {
    lang,
    onClose,
    setStatus,
    previewRoot,
    print,
  }: {
    lang: Lang
    onClose(): void
    setStatus(status: string): void
    previewRoot(): HTMLElement | null
    print(): Promise<{ ok: boolean; error?: string }>
  } = $props()
  const t = (key: StringKey, params?: Record<string, string | number>) =>
    translate(lang, key, params)
  /** a failed print: the status bar, and an error toast with Copy error details */
  function failed(message: string, error?: unknown) {
    setStatus(message)
    showToast(message, 'error', error)
  }
  let pageCount = $state(0)
  let page = $state(0)
  let rangeMode = $state<'all' | 'current' | 'custom'>('all')
  let customRange = $state('')
  let printing = $state(false)
  let pane: HTMLDivElement | undefined = $state()
  let host: HTMLDivElement | undefined = $state()
  let disposed = false
  let releaseJob: (() => void) | undefined
  const pages = () => [...(previewRoot()?.querySelectorAll<HTMLElement>('.pv-page') ?? [])]
  const current = $derived(Math.min(page, Math.max(0, pageCount - 1)))
  const ready = $derived(pageCount > 0)
  const selected = $derived(
    rangeMode === 'all'
      ? Array.from({ length: pageCount }, (_, i) => i)
      : rangeMode === 'current'
        ? [current]
        : parsePrintRange(customRange, pageCount),
  )
  const rangeInvalid = $derived(rangeMode === 'custom' && selected === null)
  // an empty field is not an error yet: it is marked and explained once something is typed
  const rangeError = $derived(rangeInvalid && ready && customRange.trim() !== '')
  const rangeErrorId = $props.id()

  onMount(() => {
    let last = -1
    const timer = window.setInterval(() => {
      const count = pages().length
      if (count === last) pageCount = count
      last = count
    }, 250)
    return () => {
      disposed = true
      window.clearInterval(timer)
      releaseJob?.()
    }
  })

  function applyZoom() {
    const pageEl = host?.firstElementChild as HTMLElement | null
    if (!pane || !host || !pageEl) return
    const w = pageEl.offsetWidth
    const h = pageEl.offsetHeight
    if (w > 0 && h > 0) {
      const k = Math.max(0.01, Math.min((pane.clientWidth - 36) / w, (pane.clientHeight - 36) / h))
      // not `zoom`, which lays the page out again at the small size: its lines broke elsewhere
      // than the printed page's and its last row was cut
      pageEl.style.transformOrigin = '0 0'
      pageEl.style.transform = `scale(${k})`
      host.style.width = `${w * k}px`
      host.style.height = `${h * k}px`
    }
  }
  $effect(() => {
    const target = host
    const index = current
    void pageCount
    if (!target) return
    untrack(() => {
      target.replaceChildren()
      const source = pages()[index]
      if (!source) return
      const clone = source.cloneNode(true) as HTMLElement
      clone.classList.remove('pv-print-skip')
      clone.querySelector('.pv-pageno')?.remove()
      // The copy is visual-only. Keep its native links/cells outside both the
      // browser tab sequence and the dialog's framework-free focus traversal.
      for (const control of clone.querySelectorAll<HTMLElement>(
        'a[href], button, input, textarea, select, [contenteditable], [tabindex]',
      ))
        control.tabIndex = -1
      target.append(clone)
      applyZoom()
    })
  })
  $effect(() => {
    if (!pane) return
    const observer = new ResizeObserver(applyZoom)
    observer.observe(pane)
    return () => observer.disconnect()
  })
  async function doPrint() {
    const root = previewRoot()
    const els = pages()
    if (!root || !selected?.length || selected.some((index) => !els[index]) || printing) return
    const selection = new Set(selected)
    printing = true
    els.forEach((el, i) => el.classList.toggle('pv-print-skip', !selection.has(i)))
    let released = false
    const release = () => {
      if (released) return
      released = true
      els.forEach((el) => el.classList.remove('pv-print-skip'))
    }
    releaseJob = release
    try {
      const result = await print()
      if (disposed) return
      if (result.ok) onClose()
      else if (result.error) failed(t('appPrintFailed', { error: result.error }))
    } catch (error) {
      if (!disposed)
        failed(
          t('appPrintFailed', { error: error instanceof Error ? error.message : String(error) }),
          error,
        )
    } finally {
      release()
      releaseJob = undefined
      if (!disposed) printing = false
    }
  }
</script>

<Dialog {lang} label={t('appPrintTitle')} class="print-dialog" {onClose}>
  <div class="print-dialog-body">
    <div class="print-preview-pane">
      {#if ready}
        <div class="print-preview-page" bind:this={pane}>
          <!-- the page is scaled from its left edge, where right to left it would not start -->
          <div class="print-preview-zoom" dir="ltr" bind:this={host}></div>
        </div>
        <div class="print-preview-nav">
          <button
            aria-label={t('appPrintPrevPage')}
            title={t('appPrintPrevPage')}
            disabled={current <= 0}
            onclick={() => (page = current - 1)}>‹</button
          >
          <span>{current + 1} / {pageCount}</span>
          <button
            aria-label={t('appPrintNextPage')}
            title={t('appPrintNextPage')}
            disabled={current >= pageCount - 1}
            onclick={() => (page = current + 1)}>›</button
          >
        </div>
      {:else}
        <div class="print-preview-empty">{t('appPrintRendering')}</div>
      {/if}
    </div>
    <div class="print-options">
      <fieldset>
        <legend>{t('appPrintRange')}</legend>
        {#each ['all', 'current', 'custom'] as mode}
          <label class="print-radio">
            <input type="radio" name="print-range" value={mode} bind:group={rangeMode} />
            {t(
              mode === 'all'
                ? 'appPrintRangeAll'
                : mode === 'current'
                  ? 'appPrintRangeCurrent'
                  : 'appPrintRangeCustom',
            )}
          </label>
        {/each}
        <input
          type="text"
          class={`print-range-input ${rangeError ? 'invalid' : ''}`}
          placeholder={t('appPrintRangeHint')}
          aria-label={t('appPrintRangeHint')}
          aria-invalid={rangeError}
          aria-describedby={rangeError ? rangeErrorId : undefined}
          bind:value={customRange}
          disabled={rangeMode !== 'custom'}
          onfocus={() => (rangeMode = 'custom')}
        />
        {#if rangeError}<p id={rangeErrorId} class="print-range-error" role="alert">
            {t('appPrintRangeError', { n: pageCount })}
          </p>{/if}
      </fieldset>
      <div class="print-page-count">
        {ready && selected?.length ? t('appPrintPageCount', { n: selected.length }) : ''}
      </div>
    </div>
  </div>
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('appCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      disabled={!ready || !selected?.length || printing}
      onclick={() => void doPrint()}>{printing ? t('appPrintProgress') : t('appPrintTitle')}</button
    >
  </div>
</Dialog>

<style>
  @media (max-width: 600px) {
    .print-dialog-body {
      flex-direction: column;
      height: auto;
      gap: 12px;
    }

    .print-preview-pane {
      flex: none;
      height: clamp(180px, 34dvh, 280px);
    }

    .print-options {
      width: 100%;
      overflow: visible;
    }

    .print-options fieldset {
      min-width: 0;
    }
  }
</style>
