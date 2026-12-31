<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  // the SVG family's toolbar buttons, menu buttons and menus (shell.md, Editor families)
  import { menuBarStyles } from '@gladoffice/ui/menu-bar-styles'

  /**
   * A viewer's tab (docs/spec/viewers.md, The viewer frame): the File row with Open and
   * Save As, the viewer's own buttons after File in the shared toolbar, and its content
   * filling the tab below.
   */
  let {
    kind,
    lang,
    actions,
    saves = false,
    saveAs = true,
    onOpen,
    onSave,
    onSaveAs,
  }: {
    /** the viewer's kind: its accent colours the File button and the viewer's accents */
    kind: string
    lang: string
    /** the viewer puts its own buttons in the row */
    actions: boolean
    /** the viewer changes its file in place */
    saves?: boolean
    /** Save As has a format to offer */
    saveAs?: boolean
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
  } = $props()
</script>

<div
  class="vk-tab"
  style:--accent="var(--kind-{kind}-accent)"
  style:--accent-dark="var(--kind-{kind}-accent-hover)"
  {@attach menuBarStyles}
  {@attach (node) => keepFocus(node)}
>
  <div class="gladoffice-file-row vk-file-row">
    <FileMenu
      {lang}
      {onOpen}
      {onSave}
      {onSaveAs}
      canSaveAs={saveAs}
      viewer={saves ? 'saves' : true}
    />
    {#if actions}<div class="gladoffice-toolbar" data-viewer-actions></div>{/if}
  </div>
  <div class="vk-content" data-viewer-content></div>
</div>

<style>
  .vk-tab {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    color: var(--text);
    /* one UI font for every viewer's chrome (docs/spec/shell.md, UI consistency); a
       viewer's document content sets its own */
    font-family: var(--font-ui);
    font-size: var(--text-md);
  }
  .vk-file-row {
    gap: var(--space-2);
    border-bottom-color: var(--border);
  }
  .vk-content {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
</style>
