<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- "Linked to <document>" above a linked tab's editor (docs/spec/shell.md, Linked tabs). -->
<script lang="ts">
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { t } from '../i18n/runtime.svelte'
  import { activate, findTab, type Tab } from '../lib/workspace.svelte'

  let { tab }: { tab: Tab } = $props()
  const host = $derived(tab.link ? findTab(tab.link.hostId) : undefined)
</script>

{#if host}
  <div class="linked-row">
    <a
      class="linked-chip"
      href="#/{host.id}"
      data-linked-chip
      onclick={(event) => {
        if (!plainClick(event)) return
        event.preventDefault()
        activate(host.id)
      }}>{t('linkedTo', { document: host.title })}</a
    >
  </div>
{/if}

<style>
  .linked-row {
    flex: none;
    display: flex;
    padding: 3px 8px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }
  .linked-chip {
    max-width: 100%;
    overflow: hidden;
    padding: 1px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--text);
    font-size: 12px;
    line-height: 1.6;
    text-decoration: none;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  .linked-chip:hover {
    border-color: var(--accent);
  }
  .linked-chip:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>
