<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import i18next from 'i18next';
  import { htmlDir } from '@gladoffice/i18n';
  import type { DecorationSelectionProps } from './decoration-selection';

  let {
    documentKey,
    lang,
    regions,
    zoom,
    selectedId,
    canRemove,
    onSelect,
    onRemove,
  }: DecorationSelectionProps = $props();
  const t = $derived(i18next.getFixedT(lang));
  const selected = $derived(regions.find((region) => region.groupId === selectedId));
  let pending = $state(false);
  let error = $state('');
  let alive = true;
  let controller: AbortController | undefined;
  let runOwner: object | undefined;
  $effect(() => {
    const current = documentKey;
    if (!canRemove || (runOwner && current !== runOwner)) controller?.abort();
  });
  onMount(() => () => {
    alive = false;
    controller?.abort();
  });
  function clear() {
    controller?.abort();
    onSelect(null);
  }
  function keydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      clear();
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
      event.preventDefault();
      event.stopPropagation();
      void remove();
    }
  }
  async function remove() {
    if (!selected || !canRemove || pending) return;
    const id = selected.groupId;
    const owner = documentKey;
    const run = new AbortController();
    controller = run;
    runOwner = owner;
    pending = true;
    error = '';
    try {
      const ok = await onRemove(id, run.signal);
      if (ok && alive && !run.signal.aborted && documentKey === owner && selectedId === id)
        onSelect(null);
    } catch (cause) {
      if (alive && !run.signal.aborted)
        error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (alive) pending = false;
    }
  }
</script>

<div class="decoration-selection" data-testid="decoration-selection" dir={htmlDir(lang)}>
  {#each regions as region, index (`${region.groupId}:${index}`)}
    <button
      type="button"
      class="member"
      class:selected={selectedId === region.groupId}
      style:left={`${region.left * zoom}px`}
      style:top={`${region.top * zoom}px`}
      style:width={`${region.width * zoom}px`}
      style:height={`${region.height * zoom}px`}
      aria-label={t(
        region.kind === 'watermark' ? 'ribbon.layout.watermark' : 'ribbon.layout.headerFooter',
      )}
      aria-pressed={selectedId === region.groupId}
      disabled={pending}
      data-testid="decoration-member"
      data-decoration-id={region.groupId}
      onclick={(event) => {
        event.stopPropagation();
        error = '';
        onSelect(region.groupId);
      }}
      onkeydown={keydown}
    ></button>
  {/each}
  {#if selected}
    <div class="actions">
      <span
        >{t(
          selected.kind === 'watermark' ? 'ribbon.layout.watermark' : 'ribbon.layout.headerFooter',
        )}</span
      >
      <button
        type="button"
        disabled={!canRemove || pending}
        onclick={(event) => {
          event.stopPropagation();
          void remove();
        }}
        onkeydown={keydown}>{t('common.remove')}</button
      >
      <button
        type="button"
        onclick={(event) => {
          event.stopPropagation();
          clear();
        }}
        onkeydown={keydown}>{t('common.close')}</button
      >
      {#if error}<p role="alert">{error}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .decoration-selection {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .member {
    position: absolute;
    pointer-events: auto;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }
  .member:hover {
    outline: 1px dashed var(--color-border-brand);
  }
  .member.selected,
  .member:focus-visible {
    outline: 2px solid var(--color-border-brand);
    outline-offset: 2px;
  }
  .actions {
    position: absolute;
    inset-block-start: 8px;
    inset-inline-end: 8px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    max-inline-size: calc(100% - 16px);
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    pointer-events: auto;
    font: var(--text-sm)/1.4 var(--font-ui);
  }
  .actions button {
    min-block-size: var(--control-height);
    padding: 4px 8px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .actions button:focus-visible {
    outline: 2px solid var(--color-border-brand);
  }
  button:disabled {
    cursor: default;
    opacity: 0.5;
  }
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
</style>
