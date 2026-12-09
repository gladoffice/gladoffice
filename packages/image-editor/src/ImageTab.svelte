<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import FileMenu, { type FileMenuItem } from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import LibraryButton from '@gladoffice/ui/svelte/LibraryButton.svelte'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import type { FrontSignal } from '@gladoffice/platform/front'
  import type { PictureDoc } from './doc'
  import ImageEditor from './ImageEditor.svelte'
  import { PACKS } from './packs'
  import { libraryPack } from './packs/library'
  import type { ToolContext } from './tools/context'
  import type { CommandSearchSource } from '@gladoffice/ui/command-search'

  /** The Image tab (docs/spec/image-editor.md): the File row above the editor. */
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
    library,
    openLibrary,
    libraryHref,
    start,
    onBusy,
    front,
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
    openPicture: () => Promise<File | null>
    /** the File menu's own rows (Open from image library) */
    fileItems?: FileMenuItem[]
    /** the library button's label and tooltip (Insert from image library) */
    library?: { label: string; tooltip: string }
    /**
     * the host's image library to insert here (Insert from image library and the library
     * button; docs/spec/image-editor.md, Image library); without it neither shows
     */
    openLibrary?: () => void
    /** the library button's address, so it is a link (docs/spec/shell.md, Links to routes) */
    libraryHref?: string | undefined
    /** a new, blank image: the start card (docs/spec/image-editor.md, Start card) */
    start?: { open(): void; library?(): void; libraryHref?: string }
    /** a long action closing the tab would stop (`EditorContext.onBusy`) */
    onBusy?: (message: string | null) => void
    /** whether the tab is in front (`EditorContext.front`) */
    front?: FrontSignal | undefined
    editor?:
      | {
          undo(): void
          redo(): void
          editing(): boolean
          held(): boolean
          enqueue<T>(
            command: () => T | Promise<T>,
            press?: boolean,
            signal?: AbortSignal,
          ): Promise<T>
          command(id: string): void
          openDialog: ToolContext['dialog']
          /** the command search's adapter (docs/spec/command-search.md) */
          search?(): Promise<CommandSearchSource>
        }
      | undefined
  } = $props()
</script>

{#snippet head(menus: Snippet)}
  <div class="gladoffice-file-row pe-file-row">
    <FileMenu {lang} {onOpen} {onSave} {onSaveAs} extraItems={fileItems} />
    <QuickAccess
      {lang}
      canSave={unsaved}
      {canUndo}
      {canRedo}
      {onSave}
      onUndo={() => editor?.undo()}
      onRedo={() => editor?.redo()}
      search={() => editor!.search!()}
      separator={false}
    />
    <!-- the library button after Quick access (docs/spec/shell.md, Editor families › Library button) -->
    {#if library && openLibrary}
      <LibraryButton
        label={library.label}
        tooltip={library.tooltip}
        data="pe-library-button"
        command="image.library"
        href={libraryHref}
        onclick={(event) => {
          // a modified click on the link is the browser's (a new tab)
          if (libraryHref) {
            if (!plainClick(event)) return
            event.preventDefault()
          }
          editor?.command('libraryInsert')
        }}
      >
        {#snippet icon()}<path d="M18 22H4a2 2 0 0 1-2-2V6" /><path
            d="m22 13-1.3-1.3a2.4 2.4 0 0 0-3.4 0L11 18"
          /><circle cx="12" cy="8" r="2" /><rect
            width="16"
            height="16"
            x="6"
            y="2"
            rx="2"
          />{/snippet}
      </LibraryButton>
    {/if}
    <!-- Edit, Select, Image and Filter after File and Quick access (docs/spec/image-editor.md, Menus beside File) -->
    {@render menus()}
  </div>
{/snippet}

<div class="pe-tab">
  <ImageEditor
    bind:this={editor}
    {doc}
    lang={() => lang}
    {head}
    {onChange}
    {onHistory}
    {openPicture}
    {start}
    {onBusy}
    {front}
    packs={openLibrary ? [...PACKS, libraryPack(openLibrary)] : PACKS}
  />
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
    /* the SVG family's row gap; quick access keeps its place after File (shell.md, Quick access) */
    gap: var(--space-3);
    --file-row-gap: var(--space-3);
    border-bottom-color: transparent;
  }
</style>
