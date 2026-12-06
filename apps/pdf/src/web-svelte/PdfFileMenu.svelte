<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import FileMenu from '@gladoffice/ui/FileMenu.svelte';
  import { t } from '@/app/i18n.svelte';
  import type { CjkPreference } from '@/app/preferences/cjk-region';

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
    {onNew}
    {canNew}
    {onOpen}
    {onSave}
    {onSaveAs}
    canSave={hasDoc}
    canSaveAs={hasDoc}
    extraItems={[
      {
        label: t('file.print'),
        command: 'file.print',
        shortcut: '⌘P',
        disabled: !hasDoc,
        separatorBefore: true,
        onSelect: onPrint,
      },
      {
        label: t('file.properties'),
        command: 'file.properties',
        disabled: !hasDoc,
        onSelect: onProperties,
      },
      {
        label: t('file.cjkRegion'),
        command: 'file.cjkRegion',
        separatorBefore: true,
        onSelect: () => (cjkOpen = true),
      },
    ]}
  />
</div>

{#if cjkOpen}
  <!-- loaded when first opened: its Select (and the shared list) stay out of the first open
       (docs/spec/shell.md, Selects are our own) -->
  {#await import('./CjkRegionMenu.svelte') then cjk}
    <cjk.default {preference} {onPreference} onClose={closeCjk} />
  {/await}
{/if}
