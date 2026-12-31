<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '@gladoffice/ui/dialog-frame.css'
  import '@gladoffice/ui/gallery-dialog.css'
  import { modal, wholeWindow } from '@gladoffice/ui/modal'
  import { untrack } from 'svelte'
  import TemplateGallery from '../../gallery/TemplateGallery.svelte'
  import { catalogCategories, loadCatalog } from '../../gallery/catalogSearch'
  import type { GalleryFilters } from '../../gallery/galleryUrl'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import type { TemplateMeta } from '../../types'
  import { resolveKind } from '../../export/html/kind'
  import { getEditorConfig } from '../config'
  import { host } from '../host.svelte'
  import { ui } from '../uiState.svelte'
  import { loadMyTemplates, myTemplates } from '../panels/myTemplates.svelte'
  import LibraryPreview from './LibraryPreview.svelte'
  import {
    editorLibrary,
    interleaveCategories,
    MY_TEMPLATES,
    NO_CATALOGUE,
    startFilters,
    videosFirst,
  } from './scope'

  /**
   * The template library over the editor (docs/spec/editors/design.md, Template library in
   * the editor): the Home gallery's own view, scoped to this editor's kinds, and its preview
   * with this document's choices. Opened by `ui.templateLibrary`; loaded on first use.
   */
  const config = getEditorConfig()
  const kind = $derived(resolveKind(editor.doc))
  const deck = $derived(kind === 'deck')

  $effect(() => {
    if (deck) void loadMyTemplates(config.storage)
  })
  // without a hosted catalogue a deck still has its own templates (File › Open template file…)
  const own = $derived(deck ? myTemplates.list : [])
  const base = $derived(config.templates ?? (own.length ? NO_CATALOGUE : null))
  const library = $derived(base ? editorLibrary(base, kind, own) : null)
  const here = $derived({ width: editor.doc.width, height: editor.doc.height })

  let filters = $state.raw<GalleryFilters>(
    startFilters(
      untrack(() => kind),
      untrack(() => here),
    ),
  )
  let preview = $state.raw<{ meta: TemplateMeta; lang?: string } | null>(null)

  // each opening starts where the editor's library starts, or on the template it names
  let opened = $state.raw<typeof ui.templateLibrary>(null)
  $effect(() => {
    const open = ui.templateLibrary
    if (open === opened) return
    untrack(() => {
      opened = open
      if (!open) return
      filters = startFilters(kind, here)
      preview = null
      const id = open.id
      const lib = library
      if (open.meta) {
        preview = { meta: open.meta, lang: open.lang }
        return
      }
      if (!id || !lib) return
      const category = lib.index.find((m) => m.id === id)?.category
      if (!category) return
      void loadCatalog(lib, [category]).then((metas) => {
        const meta = metas.find((m) => m.id === id)
        if (meta && ui.templateLibrary === open) preview = { meta, lang: open.lang }
      })
    })
  })

  // My templates emptied (its last one deleted): every template again, never a category
  // with nothing to load
  $effect(() => {
    if (filters.category === MY_TEMPLATES && !myTemplates.list.length)
      untrack(() => (filters = { ...filters, category: undefined }))
  })

  const close = () => {
    if (preview) preview = null
    else ui.templateLibrary = null
  }
  /** Design's All view takes the categories in turn (owner decision, 2026-12-05); Video's its own first */
  const arrange = $derived(
    kind === 'design' && library
      ? (list: TemplateMeta[]) => interleaveCategories(list, catalogCategories(library))
      : kind === 'video'
        ? videosFirst
        : undefined,
  )
</script>

{#if ui.templateLibrary && library}
  <dialog
    use:modal={close}
    use:wholeWindow
    aria-label={t('Template library')}
    class="gladoffice-dialog gallery-dialog editor-template-library"
    data-template-library
  >
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close gallery-dialog-close"
      aria-label={t('Close')}
      data-command="library.Close"
      onclick={() => (ui.templateLibrary = null)}
    ></button>
    <div class="gladoffice-artboard gallery-dialog-body" data-theme={host.theme}>
      <TemplateGallery
        {library}
        onPreview={(meta) => (preview = { meta })}
        bind:filters
        stylePicker={editor.stylePicker ?? undefined}
        {here}
        links={false}
        {arrange}
      />
    </div>
    {#if preview}
      {#key preview.meta.id}
        <LibraryPreview
          meta={preview.meta}
          {library}
          lang={preview.lang}
          stylePicker={editor.stylePicker ?? undefined}
          onClose={() => (preview = null)}
          onDone={() => (ui.templateLibrary = null)}
          onLink={(patch) => {
            preview = null
            filters = { ...filters, ...patch }
          }}
        />
      {/key}
    {/if}
  </dialog>
{/if}
