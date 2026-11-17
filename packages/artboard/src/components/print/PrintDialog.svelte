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
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
</script>

<svelte:window bind:innerWidth />

<Modal {open} onClose={close} title={t('Print')} width={760}>
  <div class="print-dialog" data-print-dialog>
    <!-- preview -->
    <div class="preview-column">
      <div
        class="print-preview"
        style:width="{PREVIEW_W + 20}px"
        style:height="{PREVIEW_H + 20}px"
        data-print-preview
      >
        {#if sheets.length}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users scroll the preview.) -->
          <div
            class="sheet"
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
          <p class="empty">{t('Nothing to print')}</p>
        {/if}
      </div>
      <div class="pager">
        <IconBtn
          label={t('Previous page')}
          data-command="dialog.print.Previous page"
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
          data-command="dialog.print.Next page"
          disabled={current >= sheets.length - 1}
          onclick={() => (shown = current + 1)}
        >
          <Icon icon={ChevronRight} size={14} />
        </IconBtn>
      </div>
    </div>

    <!-- options -->
    <div class="options">
      {#if deck}
        <div>
          <span class="field-label">{t('Layout')}</span>
          <Segmented
            options={[
              { value: 'slides', label: t('Full page'), command: 'dialog.print.Full page' },
              { value: 'notes', label: t('Notes pages'), command: 'dialog.print.Notes pages' },
              { value: 'outline', label: t('Outline'), command: 'dialog.print.Outline' },
              { value: 'handouts', label: t('Handouts'), command: 'dialog.print.Handouts' },
            ]}
            value={o.layout}
            onChange={(v) => set('layout', v)}
          />
        </div>
        {#if o.layout === 'handouts'}
          <div data-print-per-sheet>
            <span class="field-label">{t('Slides per page')}</span>
            <Segmented
              options={PER_SHEET.map((n) => ({ value: String(n), label: String(n) }))}
              value={String(o.perSheet)}
              onChange={(v) => set('perSheet', Number(v) as PrintOptions['perSheet'])}
            />
          </div>
        {/if}
      {/if}

      <div>
        <span class="field-label">{deck ? t('Slides') : t('Pages')}</span>
        <Segmented
          options={[
            { value: 'all', label: t('All'), command: 'dialog.print.All' },
            { value: 'current', label: t('Current'), command: 'dialog.print.Current' },
            { value: 'custom', label: t('Custom'), command: 'dialog.print.Custom' },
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
            class="print-range"
            class:range-error={rangeError}
          />
          {#if rangeError}
            <p id={rangeErrorId} class="range-alert" role="alert">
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
        <div class="paper-row">
          <div>
            <span class="field-label">{t('Paper')}</span>
            <Segmented
              options={[
                { value: 'a4', label: 'A4', command: 'dialog.print.A4' },
                { value: 'letter', label: t('Letter'), command: 'dialog.print.Letter' },
              ]}
              value={o.paper}
              onChange={(v) => set('paper', v)}
            />
          </div>
          <div>
            <span class="field-label">{t('Orientation')}</span>
            <Segmented
              options={[
                { value: 'portrait', label: t('Portrait'), command: 'dialog.print.Portrait' },
                { value: 'landscape', label: t('Landscape'), command: 'dialog.print.Landscape' },
              ]}
              value={o.orientation}
              onChange={(v) => set('orientation', v)}
            />
          </div>
        </div>
      {/if}

      <div>
        <span class="field-label">{t('Color')}</span>
        <Segmented
          options={[
            { value: 'color', label: t('Color'), command: 'dialog.print.Color' },
            { value: 'grayscale', label: t('Grayscale'), command: 'dialog.print.Grayscale' },
            { value: 'bw', label: t('Black and white'), command: 'dialog.print.Black and white' },
          ]}
          value={o.color}
          onChange={(v) => set('color', v)}
        />
      </div>

      {#if deck}
        <label class="switch-row">
          {t('Print hidden slides')}
          <Switch
            label={t('Print hidden slides')}
            on={o.hidden}
            onChange={(v) => set('hidden', v)}
          />
        </label>
      {/if}
      <label class="switch-row">
        {t('Frame slides')}
        <Switch
          label={t('Frame slides')}
          command="dialog.print.Frame slides"
          on={o.frame}
          onChange={(v) => set('frame', v)}
        />
      </label>

      <p class="hint">
        {t('To save a PDF with real text, choose “Save as PDF” as the printer.')}
      </p>

      <button
        type="button"
        data-print-go
        data-command="dialog.print.Print"
        disabled={!sheets.length || busy}
        aria-busy={busy}
        onclick={print}
        class="print-go"
      >
        <Icon icon={Printer} size={16} />
        {busy ? t('Working…') : t('Print')}
      </button>
    </div>
  </div>
</Modal>

<style>
  .print-dialog {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  @media (width >= 40rem) {
    .print-dialog {
      flex-direction: row;
    }
  }

  .preview-column {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
  }

  .print-preview {
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
  }

  .sheet {
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  .empty {
    padding-inline: 1.5rem;
    text-align: center;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .pager {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .options {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 0.75rem;
  }

  .print-range {
    margin-top: 0.5rem;
    height: 2rem;
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    border-color: var(--color-ink-200);
    color: var(--color-ink-900);
    outline-style: none;
  }

  .range-error {
    border-color: var(--color-danger);
  }

  .print-range:focus {
    border-color: var(--color-brand-400);
  }

  .range-alert {
    margin-top: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-danger);
  }

  .paper-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }

  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-800);
  }

  .hint {
    font-size: 0.75rem;
    line-height: 1.625;
    color: var(--color-ink-500);
  }

  .print-go {
    margin-top: auto;
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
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
    .print-go:hover {
      background-color: var(--color-brand-700);
    }
  }

  .field-label {
    margin-bottom: 0.375rem;
    display: block;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-500);
  }
</style>
