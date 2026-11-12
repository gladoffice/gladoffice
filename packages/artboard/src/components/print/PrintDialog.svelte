<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { ChevronLeft, ChevronRight, Printer } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import {
    defaultPaper,
    parseRange,
    PER_SHEET,
    PRINT_DEFAULTS,
    printedPages,
    sheetSize,
    sheetsOf,
    type PrintOptions,
  } from '../../export/print'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Modal from '../ui/Modal.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Switch from '../ui/Switch.svelte'
  import { errorToast } from '../overlays.svelte'
  import { ui } from '../uiState.svelte'
  import PrintSheets from './PrintSheets.svelte'
  import { printSheets } from './run'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'

  /**
   * File › Print and Ctrl/⌘+P (docs/spec/editors.md, Print): what to print, a preview of
   * each sheet, then the browser's print (whose "Save as PDF" keeps text as text).
   */
  const open = $derived(ui.dialog === 'print')
  const close = () => (ui.dialog = null)
  const deck = $derived(resolveKind(editor.doc) === 'deck')

  let o = $state<PrintOptions>({ ...PRINT_DEFAULTS })
  let shown = $state(0)
  let busy = $state(false)

  // each opening starts from the defaults, on the paper of the user's region
  $effect.pre(() => {
    if (!open) return
    untrack(() => {
      o = {
        ...PRINT_DEFAULTS,
        ...o,
        range: 'all',
        custom: '',
        paper: o.paper === PRINT_DEFAULTS.paper ? defaultPaper(navigator.language) : o.paper,
      }
      if (!deck) o.layout = 'slides'
      shown = 0
    })
  })

  const pages = $derived(printedPages(editor.doc, o, editor.pageIndex))
  const sheets = $derived(sheetsOf(editor.doc, pages, o))
  const badRange = $derived(
    o.range === 'custom' && parseRange(o.custom, editor.doc.pages.length) === null,
  )
  // an empty field is not an error yet: it is marked and explained once something is typed
  const rangeError = $derived(badRange && o.custom.trim() !== '')
  const rangeErrorId = $props.id()
  const current = $derived(Math.min(shown, Math.max(0, sheets.length - 1)))

  // the preview: one sheet, scaled into the box
  let innerWidth = $state(1024)
  // a phone gets a smaller preview, inside the dialog's padding
  const PREVIEW_W = $derived(Math.min(340, innerWidth - 100))
  const PREVIEW_H = $derived(innerWidth < 640 ? 260 : 400)
  const size = $derived(sheetSize(editor.doc, o))
  const k = $derived(Math.min(PREVIEW_W / (size.width * 96), PREVIEW_H / (size.height * 96)))

  const set = <K extends keyof PrintOptions>(key: K, value: PrintOptions[K]) => {
    o = { ...o, [key]: value }
    shown = 0
  }

  const print = async () => {
    if (!sheets.length || busy) return
    busy = true
    try {
      // the busy Print button paints before the sheets are laid out (docs/spec/editors.md,
      // Print); the dialog closes just before the browser's print, so the editor behind it
      // is what stays on screen
      await nextPaint()
      await printSheets($state.snapshot(editor.doc), $state.snapshot(o), sheets, close)
    } catch (error) {
      errorToast(t('Could not print'), error)
    } finally {
      busy = false
      close()
    }
  }

  const LABEL = 'mb-1.5 block text-xs font-medium text-ink-500'
</script>

<svelte:window bind:innerWidth />

<Modal {open} onClose={close} title={t('Print')} width={760}>
  <div class="flex flex-col gap-4 sm:flex-row" data-print-dialog>
    <!-- preview -->
    <div class="flex shrink-0 flex-col items-center gap-2">
      <div
        class="flex items-center justify-center rounded-lg bg-ink-100"
        style:width="{PREVIEW_W + 20}px"
        style:height="{PREVIEW_H + 20}px"
        data-print-preview
      >
        {#if sheets.length}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users scroll the preview.) -->
          <div
            class="shadow"
            style:overflow-y={o.layout === 'outline' ? 'auto' : 'hidden'}
            style:overflow-x="hidden"
            tabindex={o.layout === 'outline' ? 0 : undefined}
            role="region"
            aria-label={t('Print')}
            style:width="{size.width * 96 * k}px"
            style:height="{size.height * 96 * k}px"
          >
            <div style:zoom={k}>
              <PrintSheets
                doc={editor.doc}
                options={o}
                sheets={[sheets[current]!]}
                first={current}
              />
            </div>
          </div>
        {:else}
          <p class="px-6 text-center text-xs text-ink-500">{t('Nothing to print')}</p>
        {/if}
      </div>
      <div class="flex items-center gap-1 text-xs text-ink-600">
        <IconBtn
          label={t('Previous page')}
          disabled={current <= 0}
          onclick={() => (shown = current - 1)}
        >
          <Icon icon={ChevronLeft} size={14} />
        </IconBtn>
        <span data-print-count>
          {t('Page {n} of {count}', { n: sheets.length ? current + 1 : 0, count: sheets.length })}
        </span>
        <IconBtn
          label={t('Next page')}
          disabled={current >= sheets.length - 1}
          onclick={() => (shown = current + 1)}
        >
          <Icon icon={ChevronRight} size={14} />
        </IconBtn>
      </div>
    </div>

    <!-- options -->
    <div class="flex min-w-0 flex-1 flex-col gap-3">
      {#if deck}
        <div>
          <span class={LABEL}>{t('Layout')}</span>
          <Segmented
            options={[
              { value: 'slides', label: t('Full page') },
              { value: 'notes', label: t('Notes pages') },
              { value: 'outline', label: t('Outline') },
              { value: 'handouts', label: t('Handouts') },
            ]}
            value={o.layout}
            onChange={(v) => set('layout', v)}
          />
        </div>
        {#if o.layout === 'handouts'}
          <div data-print-per-sheet>
            <span class={LABEL}>{t('Slides per page')}</span>
            <Segmented
              options={PER_SHEET.map((n) => ({ value: String(n), label: String(n) }))}
              value={String(o.perSheet)}
              onChange={(v) => set('perSheet', Number(v) as PrintOptions['perSheet'])}
            />
          </div>
        {/if}
      {/if}

      <div>
        <span class={LABEL}>{deck ? t('Slides') : t('Pages')}</span>
        <Segmented
          options={[
            { value: 'all', label: t('All') },
            { value: 'current', label: t('Current') },
            { value: 'custom', label: t('Custom') },
          ]}
          value={o.range}
          onChange={(v) => set('range', v)}
        />
        {#if o.range === 'custom'}
          <input
            value={o.custom}
            oninput={(e) => set('custom', e.currentTarget.value)}
            placeholder="1-3, 5"
            aria-label={t('Page range')}
            aria-invalid={rangeError}
            aria-describedby={rangeError ? rangeErrorId : undefined}
            data-print-range
            class="mt-2 h-8 w-full rounded-lg border bg-surface px-2 text-sm text-ink-900 outline-none focus:border-brand-400 {rangeError
              ? 'border-danger'
              : 'border-ink-200'}"
          />
          {#if rangeError}
            <p id={rangeErrorId} class="mt-1 text-xs text-danger" role="alert">
              {deck
                ? t('Enter slide numbers from 1 to {count}, such as 1-3, 5', {
                    count: editor.doc.pages.length,
                  })
                : t('Enter page numbers from 1 to {count}, such as 1-3, 5', {
                    count: editor.doc.pages.length,
                  })}
            </p>
          {/if}
        {/if}
      </div>

      {#if o.layout !== 'slides'}
        <div class="flex flex-wrap gap-3">
          <div>
            <span class={LABEL}>{t('Paper')}</span>
            <Segmented
              options={[
                { value: 'a4', label: 'A4' },
                { value: 'letter', label: t('Letter') },
              ]}
              value={o.paper}
              onChange={(v) => set('paper', v)}
            />
          </div>
          <div>
            <span class={LABEL}>{t('Orientation')}</span>
            <Segmented
              options={[
                { value: 'portrait', label: t('Portrait') },
                { value: 'landscape', label: t('Landscape') },
              ]}
              value={o.orientation}
              onChange={(v) => set('orientation', v)}
            />
          </div>
        </div>
      {/if}

      <div>
        <span class={LABEL}>{t('Color')}</span>
        <Segmented
          options={[
            { value: 'color', label: t('Color') },
            { value: 'grayscale', label: t('Grayscale') },
            { value: 'bw', label: t('Black and white') },
          ]}
          value={o.color}
          onChange={(v) => set('color', v)}
        />
      </div>

      {#if deck}
        <label class="flex items-center justify-between gap-3 text-sm text-ink-800">
          {t('Print hidden slides')}
          <Switch
            label={t('Print hidden slides')}
            on={o.hidden}
            onChange={(v) => set('hidden', v)}
          />
        </label>
      {/if}
      <label class="flex items-center justify-between gap-3 text-sm text-ink-800">
        {t('Frame slides')}
        <Switch label={t('Frame slides')} on={o.frame} onChange={(v) => set('frame', v)} />
      </label>

      <p class="text-xs leading-relaxed text-ink-500">
        {t('To save a PDF with real text, choose “Save as PDF” as the printer.')}
      </p>

      <button
        type="button"
        data-print-go
        disabled={!sheets.length || busy}
        aria-busy={busy}
        onclick={print}
        class="mt-auto flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-700"
      >
        <Icon icon={Printer} size={16} />
        {busy ? t('Working…') : t('Print')}
      </button>
    </div>
  </div>
</Modal>
