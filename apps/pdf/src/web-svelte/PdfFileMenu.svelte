<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import FileMenu from '@gladoffice/ui/FileMenu.svelte';
  import { i18next } from '@/app/i18n';
  import type { CjkPreference } from '@/app/preferences/cjk-region';
  import CjkRegionMenu from './CjkRegionMenu.svelte';

  let {
    lang,
    hasDoc,
    canNew,
    onNew,
    onOpen,
    onSave,
    onSaveAs,
    onPrint,
    onProperties,
    preference,
    onPreference,
  }: {
    lang: string;
    hasDoc: boolean;
    canNew: boolean;
    onNew(): void;
    onOpen(): void;
    onSave(): void;
    onSaveAs(): void;
    onPrint(): void;
    onProperties(): void;
    preference: CjkPreference;
    onPreference(preference: CjkPreference): void;
  } = $props();
  const t = $derived(i18next.getFixedT(lang));
  let root: HTMLDivElement;
  let cjkOpen = $state(false);

  function closeCjk(): void {
    cjkOpen = false;
    root.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')?.focus();
  }
</script>

<div class="pdf-file-menu" bind:this={root}>
  <FileMenu
    {lang}
    {onOpen}
    {onSave}
    {onSaveAs}
    canSave={hasDoc}
    canSaveAs={hasDoc}
    extraItems={[
      {
        label: t('welcome.new'),
        shortcut: '⌘N',
        disabled: !canNew,
        separatorBefore: true,
        onSelect: onNew,
      },
      {
        label: t('file.print'),
        shortcut: '⌘P',
        disabled: !hasDoc,
        separatorBefore: true,
        onSelect: onPrint,
      },
      { label: t('file.properties'), disabled: !hasDoc, onSelect: onProperties },
      {
        label: t('file.cjkRegion'),
        separatorBefore: true,
        onSelect: () => (cjkOpen = true),
      },
    ]}
  />
</div>

{#if cjkOpen}
  <CjkRegionMenu {lang} {preference} {onPreference} onClose={closeCjk} />
{/if}

<style>
  .pdf-file-menu {
    height: 100%;
  }
  .pdf-file-menu :global(.gladoffice-file-menu) {
    height: 100%;
  }
  .pdf-file-menu :global(.gladoffice-file-menu-panel) {
    left: auto;
    inset-inline-start: 0;
  }
  .pdf-file-menu :global(.gladoffice-file-menu-trigger) {
    height: 100%;
    border-radius: 0;
  }
</style>
