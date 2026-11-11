<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import type { PictureDoc } from './doc'
  import type { Pixels } from './pixels'
  import PictureEditor from './PictureEditor.svelte'

  /** The Picture tab (docs/spec/picture-editor.md): the File row above the editor. */
  let {
    doc,
    lang,
    unsaved,
    canUndo,
    canRedo,
    onOpen,
    onSave,
    onSaveAs,
    onChange,
    openPicture,
    editor = $bindable(),
  }: {
    doc: PictureDoc
    lang: string
    unsaved: boolean
    canUndo: boolean
    canRedo: boolean
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    onChange: () => void
    openPicture: () => Promise<Pixels | null>
    editor?: { undo(): void; redo(): void; finishPending(): void }
  } = $props()
</script>

{#snippet head()}
  <div class="gladoffice-file-row pe-file-row">
    <FileMenu {lang} {onOpen} {onSave} {onSaveAs} />
    <QuickAccess
      {lang}
      canSave={unsaved}
      {canUndo}
      {canRedo}
      {onSave}
      onUndo={() => editor?.undo()}
      onRedo={() => editor?.redo()}
      separator={false}
    />
  </div>
{/snippet}

<div class="pe-tab">
  <PictureEditor bind:this={editor} {doc} lang={() => lang} {head} {onChange} {openPicture} />
</div>

<style>
  .pe-tab {
    position: absolute;
    inset: 0;
    display: flex;
  }
  .pe-file-row {
    display: flex;
    align-items: center;
    gap: 4px;
    border-bottom-color: transparent;
  }
</style>
