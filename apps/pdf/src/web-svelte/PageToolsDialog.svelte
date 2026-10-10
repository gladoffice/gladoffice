<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import i18next from 'i18next';
  import { htmlDir } from '@gladoffice/i18n';
  import { PAPER_PRESETS, nupCell, nupSheet, pageGrid } from '@/engine/pdfdoc/page-tools-layout';
  import type { NupOptions } from '@/engine/pdfdoc/page-tools-layout';
  import type { GridCount } from '@/engine/pdfdoc/page-tools-grid';
  import type { PageToolRequest, PageToolsDialogProps } from '@/app/pages/page-tools-dialog';

  let {
    mode,
    lang,
    documentKey,
    pageCount,
    firstPageSize,
    canApply,
    onApply,
    onClose,
  }: PageToolsDialogProps = $props();
  const owner = untrack(() => documentKey);
  const id = $props.id();
  const t = $derived(i18next.getFixedT(lang));
  const allowed = $derived(canApply && documentKey === owner && pageCount > 0);
  const title = $derived(
    t(
      mode === 'size'
        ? 'ribbon.layout.pageSize'
        : mode === 'nup'
          ? 'ribbon.layout.nup'
          : 'ribbon.layout.splitGrid',
    ),
  );
  let paper = $state('A4');
  let orientation = $state('portrait');
  let perSheet = $state<number | undefined>(2);
  let direction = $state<NupOptions['direction']>('vertical');
  let separator = $state(false);
  let gridCount = $state<GridCount>(2);
  let pending = $state(false);
  let error = $state('');
  let dialog: HTMLDivElement;
  let controller: AbortController | undefined;
  let alive = true;
  const validCount = $derived(
    Number.isInteger(perSheet) && Number(perSheet) >= 2 && Number(perSheet) <= 16,
  );
  const valid = $derived(mode !== 'nup' || validCount);
  const count = $derived(mode === 'grid' ? gridCount : validCount ? Number(perSheet) : 2);
  const sheet = $derived(
    mode === 'grid'
      ? { ...firstPageSize, ...pageGrid(count) }
      : nupSheet(firstPageSize, { perSheet: count, direction, separator }),
  );
  const sequence = $derived(mode === 'grid' ? 'horizontal' : direction);

  $effect(() => {
    if (!allowed) controller?.abort();
  });
  function controls() {
    return [
      ...dialog.querySelectorAll<HTMLElement>(
        ':is(button,input,select,[tabindex="0"]):not(:disabled)',
      ),
    ];
  }
  onMount(() => {
    const previous = document.activeElement;
    void tick().then(() => {
      if (alive && document.activeElement === previous)
        controls()[0]?.focus({ preventScroll: true });
    });
    return () => {
      alive = false;
      controller?.abort();
      const current = document.activeElement;
      if (
        document.hasFocus() &&
        previous instanceof HTMLElement &&
        previous.isConnected &&
        (current === document.body || (current && dialog.contains(current)))
      )
        previous.focus({ preventScroll: true });
    };
  });
  function cancel() {
    controller?.abort();
    onClose();
  }
  function keydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
    if (event.key !== 'Tab') return;
    event.stopPropagation();
    const items = controls();
    const first = items[0],
      last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!allowed || !valid || pending) return;
    const preset = PAPER_PRESETS.find((item) => item.name === paper) ?? PAPER_PRESETS[1];
    const request: PageToolRequest =
      mode === 'size'
        ? {
            type: 'size',
            size:
              orientation === 'portrait'
                ? { width: preset.width, height: preset.height }
                : { width: preset.height, height: preset.width },
          }
        : mode === 'grid'
          ? { type: 'grid', count: gridCount }
          : { type: 'nup', options: { perSheet: Number(perSheet), direction, separator } };
    const run = new AbortController();
    controller = run;
    pending = true;
    error = '';
    try {
      const success = await onApply(request, run.signal);
      if (success && alive && !run.signal.aborted && allowed) onClose();
    } catch (cause) {
      if (alive && !run.signal.aborted)
        error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (alive) pending = false;
    }
  }
</script>

<div class="page-tools-overlay">
  <div
    bind:this={dialog}
    role="dialog"
    aria-modal="true"
    aria-labelledby={`${id}-title`}
    aria-describedby={`${id}-hint`}
    tabindex="-1"
    dir={htmlDir(lang)}
    data-testid="page-tools-dialog"
    class="page-tools-dialog"
    onkeydown={keydown}
  >
    <h2 id={`${id}-title`}>{title}</h2>
    <p id={`${id}-hint`}>
      {t(
        mode === 'size'
          ? 'pageTools.paperHint'
          : mode === 'nup'
            ? 'pageTools.nupHint'
            : 'pageTools.gridHint',
        { count: pageCount },
      )}
    </p>
    <form onsubmit={submit}>
      <fieldset disabled={pending || !allowed}>
        {#if mode === 'size'}
          <label
            >{t('dialogs.insert.size')}
            <select bind:value={paper} data-testid="page-tools-paper">
              {#each PAPER_PRESETS as preset}
                <option value={preset.name}
                  >{preset.name === 'Letter'
                    ? t('pageTools.letter')
                    : preset.name === 'Legal'
                      ? t('pageTools.legal')
                      : preset.name}</option
                >
              {/each}
            </select>
          </label>
          <label
            >{t('pageTools.orientation')}
            <select bind:value={orientation}>
              <option value="portrait">{t('pageTools.portrait')}</option>
              <option value="landscape">{t('pageTools.landscape')}</option>
            </select>
          </label>
        {:else if mode === 'nup'}
          <label
            >{t('pageTools.perSheet')}
            <input
              type="number"
              min="2"
              max="16"
              step="1"
              bind:value={perSheet}
              aria-invalid={!validCount}
              aria-describedby={!validCount ? `${id}-count-error` : undefined}
              data-testid="page-tools-count"
            />
          </label>
          {#if !validCount}<p id={`${id}-count-error`} class="error" role="alert">
              {t('pageTools.countError')}
            </p>{/if}
          <label
            >{t('pageTools.direction')}
            <select bind:value={direction}>
              <option value="horizontal">{t('pageTools.horizontal')}</option>
              <option value="vertical">{t('pageTools.vertical')}</option>
            </select>
          </label>
          <label class="checkbox"
            ><input type="checkbox" bind:checked={separator} />{t('pageTools.separator')}</label
          >
        {:else}
          <label
            >{t('pageTools.perPage')}
            <select bind:value={gridCount}>
              {#each [2, 4, 9] as cells}<option value={cells}
                  >{t('pageTools.splitCount', { count: cells })}</option
                >{/each}
            </select>
          </label>
        {/if}
      </fieldset>
      {#if mode !== 'size'}
        <div
          class="preview"
          role="img"
          aria-label={t('pageTools.preview')}
          style:aspect-ratio={`${sheet.width} / ${sheet.height}`}
          style:grid-template-columns={`repeat(${sheet.cols}, minmax(0, 1fr))`}
          style:grid-template-rows={`repeat(${sheet.rows}, minmax(0, 1fr))`}
          class:separators={mode === 'grid' || separator}
        >
          {#each Array.from({ length: count }, (_, index) => index) as index}
            {@const cell = nupCell(index, sheet, sequence)}
            <span
              data-page={index + 1}
              style:grid-column={cell.col + 1}
              style:grid-row={cell.row + 1}>{index + 1}</span
            >
          {/each}
        </div>
        <p class="forms-hint">{t('pageTools.formsHint')}</p>
      {/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" onclick={cancel}>{t('common.cancel')}</button>
        <button
          type="submit"
          class="primary"
          disabled={!allowed || !valid || pending}
          data-testid="page-tools-submit"
          >{t(mode === 'size' ? 'common.apply' : 'pageTools.openResult')}</button
        >
      </div>
    </form>
  </div>
</div>

<style>
  .page-tools-overlay {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: grid;
    place-items: center;
    padding: 12px;
    background: var(--color-bg-overlay);
  }
  .page-tools-dialog {
    box-sizing: border-box;
    inline-size: min(420px, 100%);
    min-inline-size: 0;
    max-block-size: calc(100dvh - 24px);
    overflow: auto;
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    font: var(--text-md)/1.5 var(--font-ui);
  }
  h2 {
    margin: 0 0 8px;
    font-size: var(--text-lg);
  }
  p {
    margin: 0 0 12px;
    overflow-wrap: anywhere;
  }
  fieldset {
    display: grid;
    gap: 12px;
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  label {
    display: grid;
    gap: 4px;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  select,
  input,
  button {
    box-sizing: border-box;
    min-inline-size: 0;
    max-inline-size: 100%;
    min-block-size: var(--control-height);
    font: inherit;
    color: inherit;
  }
  select,
  input {
    inline-size: 100%;
    padding: 4px 8px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .checkbox {
    display: flex;
    align-items: start;
    gap: 8px;
  }
  .checkbox input {
    inline-size: 16px;
    min-block-size: 16px;
    flex: none;
    margin-block-start: 3px;
  }
  .preview {
    display: grid;
    direction: ltr;
    inline-size: min(160px, 100%);
    max-block-size: 240px;
    margin: 16px auto;
    border: 1px solid var(--border-strong);
    background: var(--surface-subtle);
  }
  .preview span {
    display: grid;
    place-items: center;
    min-inline-size: 0;
    min-block-size: 0;
    font-size: var(--text-sm);
  }
  .separators span {
    border: 1px solid var(--border-strong);
  }
  .forms-hint {
    color: var(--text-secondary);
  }
  .error {
    color: var(--danger);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    margin-block-start: 16px;
  }
  button {
    padding: 5px 12px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  button:hover {
    background: var(--hover);
  }
  button.primary {
    color: var(--color-btn-primary-text);
    background: var(--color-btn-primary);
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  :is(button, input, select):focus-visible {
    outline: 2px solid var(--color-border-brand);
    outline-offset: 2px;
  }
</style>
