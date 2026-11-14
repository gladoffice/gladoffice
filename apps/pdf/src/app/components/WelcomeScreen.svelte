<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { FilePlus2, FileText, FolderOpen } from 'lucide';
  import { newBlank, requestOpen } from '@/app/hooks/fileActions';
  import Icon from '@/web-svelte/Icon.svelte';
  import { t } from '@/web-svelte/reactive';
</script>

<!-- Shown while no document is open (a new PDF tab before it has content). -->
<div class="welcome-screen" data-testid="welcome">
  <Icon icon={FileText} size={56} strokeWidth={1.25} class="text-slate-400" />
  <div class="row">
    <button
      type="button"
      data-testid="welcome-new"
      onclick={() => void newBlank()}
      class="welcome-new"
    >
      <Icon icon={FilePlus2} size={16} />
      {t('welcome.new')}
    </button>
    <button type="button" data-testid="welcome-open" onclick={requestOpen} class="welcome-open">
      <Icon icon={FolderOpen} size={16} />
      {t('welcome.open')}
    </button>
  </div>
  <p class="text">{t('welcome.dropHint')}</p>
</div>

<style>
  .welcome-screen {
    display: flex;
    height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.5rem;
    background-color: color-mix(in oklab, var(--border) 60%, transparent);
    color: var(--text);
  }

  .row {
    display: flex;
    gap: 0.75rem;
  }

  .welcome-new {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: var(--radius-md);
    background-color: var(--accent);
    padding-inline: 1rem;
    padding-block: 0.5rem;
    font-size: var(--text-sm);
    line-height: calc(1.25 / 0.875);
    font-weight: 500;
    color: var(--surface);
    box-shadow:
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  @media (hover: hover) {
    .welcome-new:hover {
      background-color: var(--accent-dark);
    }
  }

  .welcome-open {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: var(--radius-md);
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding-inline: 1rem;
    padding-block: 0.5rem;
    font-size: var(--text-sm);
    line-height: calc(1.25 / 0.875);
    font-weight: 500;
    color: var(--text);
    box-shadow:
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  @media (hover: hover) {
    .welcome-open:hover {
      background-color: var(--surface-subtle);
    }
  }

  .text {
    font-size: var(--text-xs);
    line-height: calc(1 / 0.75);
    color: var(--text-muted);
  }
</style>
