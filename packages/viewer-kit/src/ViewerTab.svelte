<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'

  /**
   * A viewer's tab (docs/spec/viewers.md, The viewer frame): the File row with Open and
   * Save As, the viewer's own buttons after File, and its content filling the tab below.
   */
  let {
    lang,
    actions,
    saveAs = true,
    onOpen,
    onSaveAs,
  }: {
    lang: string
    /** the viewer puts its own buttons in the row */
    actions: boolean
    /** Save As has a format to offer */
    saveAs?: boolean
    onOpen: () => void
    onSaveAs: () => void
  } = $props()
</script>

<div class="vk-tab">
  <div class="gladoffice-file-row vk-file-row">
    <!-- a viewer never edits its file: no New, Save or Rename -->
    <FileMenu {lang} {onOpen} onSave={() => {}} {onSaveAs} canSaveAs={saveAs} viewer />
    {#if actions}<div class="vk-actions" data-viewer-actions></div>{/if}
  </div>
  <div class="vk-content" data-viewer-content></div>
</div>

<style>
  .vk-tab {
    /* the viewers have no hue of their own: neutral chrome for the File button and accents
       (docs/spec/viewers.md, Kinds) */
    --accent: var(--text-secondary);
    --accent-dark: var(--text);
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    color: var(--text);
  }
  .vk-file-row {
    gap: var(--space-2);
    border-bottom-color: var(--border);
  }
  .vk-actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .vk-content {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
</style>
