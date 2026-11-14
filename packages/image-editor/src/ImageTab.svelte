<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import FileMenu, { type FileMenuItem } from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import type { PictureDoc } from './doc'
  import type { Pixels } from './pixels'
  import ImageEditor from './ImageEditor.svelte'
  import type { ToolContext } from './tools/context'

  /** The Picture tab (docs/spec/image-editor.md): the File row above the editor. */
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
    onHistory,
    openPicture,
    fileItems = [],
    start,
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
    /** whether Undo and Redo can run (they follow a pending operation) */
    onHistory: (can: { undo: boolean; redo: boolean }) => void
    openPicture: () => Promise<Pixels | null>
    /** the File menu's own rows (Open from picture library) */
    fileItems?: FileMenuItem[]
    /** a new, blank image: the start card (docs/spec/image-editor.md, Start card) */
    start?: { open(): void }
    editor?: {
      undo(): void
      redo(): void
      finishPending(): void
      editing(): boolean
      openDialog: ToolContext['dialog']
    } | undefined
  } = $props()
</script>

{#snippet head(menus: Snippet)}
  <div class="gladoffice-file-row pe-file-row">
    <FileMenu {lang} {onOpen} {onSave} {onSaveAs} extraItems={fileItems} />
    <!-- Edit, Select, Image and Filter beside File (docs/spec/image-editor.md, Menus beside File) -->
    {@render menus()}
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
  <ImageEditor bind:this={editor} {doc} lang={() => lang} {head} {onChange} {onHistory} {openPicture} {start} />
</div>

<style>
  .pe-tab {
    position: absolute;
    inset: 0;
    display: flex;
  }
  .pe-file-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    border-bottom-color: transparent;
  }
</style>
