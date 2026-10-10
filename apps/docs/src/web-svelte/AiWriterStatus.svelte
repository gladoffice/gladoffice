<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { DocsAgentWriter } from '../renderer/ai/agent-writer.svelte'

  let { writer, lang }: { writer: DocsAgentWriter; lang: Lang } = $props()
  let deciding = $state(false)
  const view = $derived(writer.view)

  async function decide(keep: boolean) {
    if (deciding) return
    deciding = true
    try {
      await writer.decide(keep)
    } finally {
      deciding = false
    }
  }
</script>

{#if view.status === 'writing'}
  <div class="ai-writer-card" role="status">
    <span class="ai-writer-text"
      >{translate(lang, 'aiWritingDocument', { blocks: view.blocks })}</span
    >
    <button type="button" class="ai-writer-secondary" onclick={() => writer.stop()}>
      {translate(lang, 'aiStop')}
    </button>
  </div>
{:else if view.status === 'partial'}
  <div class="ai-writer-card" role="group" aria-label={translate(lang, 'aiPartialTitle')}>
    <div class="ai-writer-text">
      <strong>{translate(lang, 'aiPartialTitle')}</strong>
      <span>{translate(lang, 'aiPartialBody', { blocks: view.blocks })}</span>
    </div>
    <button
      type="button"
      class="ai-writer-secondary"
      disabled={deciding}
      onclick={() => decide(false)}
    >
      {translate(lang, 'aiPartialDiscard')}
    </button>
    <button
      type="button"
      class="ai-writer-primary"
      disabled={deciding}
      onclick={() => decide(true)}
    >
      {translate(lang, 'aiPartialAdopt')}
    </button>
  </div>
{/if}

<style>
  .ai-writer-card {
    position: fixed;
    inset-inline: 16px;
    bottom: calc(var(--statusbar-height, 24px) + 16px);
    z-index: 40;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: fit-content;
    max-width: min(560px, calc(100vw - 32px));
    margin-inline: auto;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-8);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .ai-writer-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .ai-writer-text span {
    color: var(--text-secondary);
  }
  .ai-writer-card button {
    flex: none;
    padding: 4px 12px;
    border-radius: var(--radius-6);
    font: inherit;
    cursor: pointer;
  }
  .ai-writer-secondary {
    border: 1px solid var(--border);
    background: transparent;
    color: var(--text);
  }
  .ai-writer-secondary:hover:not(:disabled) {
    background: var(--hover);
  }
  .ai-writer-primary {
    border: 1px solid transparent;
    background: var(--color-btn-primary);
    color: var(--color-btn-primary-text);
  }
  .ai-writer-primary:hover:not(:disabled) {
    background: var(--color-btn-primary-hover);
  }
  .ai-writer-card button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .ai-writer-card button:focus-visible {
    outline: 2px solid var(--color-border-brand);
    outline-offset: 1px;
  }
</style>
