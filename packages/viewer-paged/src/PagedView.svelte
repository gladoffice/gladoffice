<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The DjVu & XPS viewer's content (docs/spec/viewers.md, Fixed-page documents › Page view):
   * the pages in one vertical scroll, drawn by the format-blind page view.
   */
  import { untrack } from 'svelte'
  import { text } from './i18n'
  import type { PagedDocument } from './paged'
  import { PageView } from './view'
  import type { PagedUi } from './viewer.svelte'

  let { ui, doc }: { ui: PagedUi; doc: PagedDocument } = $props()

  $effect(() => {
    void ui.strings
    void ui.lang
    ui.view?.relabel()
  })
</script>

<div
  class="pv"
  {@attach (node) => {
    // built once: the strings are read later, on use, so the view is not rebuilt with the language
    const view = untrack(
      () =>
        new PageView(node, doc, {
          label: () => text(ui.strings, ui.lang, 'document'),
          pageLabel: (page) => text(ui.strings, ui.lang, 'pageLabel', { page }),
          failed: () => text(ui.strings, ui.lang, 'pageFailed'),
          onChange(state) {
            ui.page = state.page
            ui.fit = state.fit
          },
        }),
    )
    ui.view = view
    return () => {
      ui.view = undefined
      view.destroy()
    }
  }}
></div>

<style>
  .pv {
    position: absolute;
    inset: 0;
    background: var(--surface-subtle);
  }
  .pv :global(.pv-scroll) {
    position: absolute;
    inset: 0;
    overflow: auto;
    outline: none;
  }
  .pv :global(.pv-scroll:focus-visible) {
    /* a full-bleed surface: the shared ring, inset (docs/spec/shell.md, UI consistency) */
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .pv :global(.pv-inner) {
    position: relative;
  }
  .pv :global(.pv-page) {
    position: absolute;
    overflow: hidden;
    box-shadow: var(--pdf-page-shadow);
  }
  .pv :global(.pv-failed) {
    margin: var(--space-4);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
</style>
