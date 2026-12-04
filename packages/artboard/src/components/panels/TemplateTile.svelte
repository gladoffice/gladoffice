<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts" module>
  /** the width the preview picture is drawn at, in px; the frame around it may be wider */
  export const TILE_PICTURE_WIDTH = 132
</script>

<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import type { Page, Template, TemplateMeta } from '../../types'
  import { locale, localized, t } from '../../i18n'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { getEditorConfig } from '../config'
  import { nearView } from '@gladoffice/ui/in-view'
  import { previewPage, useLibraryTemplate } from './templates'
  import { cardBadges } from '../../gallery/facets'
  import { cachedTemplate, fetchTemplate, templateLang } from '../../gallery/templateCache'
  import { tileFontsReady } from './tileFonts'

  /**
   * A template in the panel: its palette as a placeholder, a live render of its first page
   * while it is near the screen. Scrolled far away it goes back to the placeholder (the
   * template stays cached), so a long scroll does not pile up hundreds of live pages.
   * Switched to the user's content (`withContent`), where applying it would keep the
   * document's content, the render is the current page's own content in the template's
   * design (docs/spec/template-semantics.md, Preview); otherwise none is computed.
   * The render waits for its fonts, which every tile near the screen loads in one batch
   * once the canvas is done (tileFonts.ts; docs/spec/editors.md, Canvas performance).
   */
  let {
    meta,
    template: own,
    withContent = false,
    corner,
  }: {
    meta: TemplateMeta
    template?: Template
    withContent?: boolean
    /**
     * a control at the top-right corner of the preview picture (My templates' delete):
     * drawn over the tile, outside its button, in a box the picture's size and place
     */
    corner?: Snippet
  } = $props()

  /** one of the user's own templates comes whole; the library's load on demand */
  const { templates, onCreateDocument } = getEditorConfig()
  const libraryLoad = templates?.load
  const loadTemplate = $derived(own ? async () => own : libraryLoad)
  /** the language the tile shows the template's text in (its own: '') */
  const lang = $derived(templateLang(meta, locale.current))
  let template = $state.raw<Template | null>(untrack(() => own ?? cachedTemplate(meta.id, lang)))
  let near = $state(false)
  const loc = $derived(localized(meta, locale.current))
  const placeholder = $derived(
    meta.palette.length >= 2
      ? `linear-gradient(135deg, ${meta.palette.join(', ')})`
      : (meta.palette[0] ?? '#f1f3f8'),
  )

  const load = () => {
    const wanted = lang
    if (!template && loadTemplate)
      fetchTemplate(meta.id, wanted, loadTemplate)
        .then((tpl) => {
          if (wanted === lang) template = tpl
        })
        .catch(() => undefined)
  }

  // the current page in the template's design, redrawn a moment after the page changes
  let preview = $state.raw<Page | null>(null)
  $effect(() => {
    if (!withContent) {
      preview = null
      return
    }
    const tpl = template
    const doc = editor.doc
    const index = editor.pageIndex
    if (!tpl || !near || editor.masterView) return
    let alive = true
    const timer = setTimeout(
      () =>
        void previewPage(doc, index, tpl)
          .then((page) => {
            if (alive) preview = page
          })
          .catch(() => undefined),
      untrack(() => preview) ? 400 : 0,
    )
    return () => {
      alive = false
      clearTimeout(timer)
    }
  })
  const shown = $derived(
    preview
      ? { page: preview, width: editor.doc.width, height: editor.doc.height }
      : template
        ? { page: template.pages[0]!, width: template.width, height: template.height }
        : null,
  )
  /** the frame's shape: the page shown, else the template's size */
  const ratio = $derived(`${shown?.width ?? meta.width} / ${shown?.height ?? meta.height}`)
  const FRAME_MAX_HEIGHT = '220px'

  // the fonts of the first page shown, loaded with the other tiles' (see tileFonts.ts)
  let fontsIn = $state(false)
  $effect(() => {
    const page = shown?.page
    if (fontsIn || !page || !near) return
    let alive = true
    void tileFontsReady(page).then(() => {
      if (alive) fontsIn = true
    })
    return () => {
      alive = false
    }
  })

  // the UI language changed: show the template in the new one
  $effect(() => {
    const now = lang
    if (own) return
    untrack(() => {
      const cached = cachedTemplate(meta.id, now)
      if (cached === template) return
      template = cached
      if (near) load()
    })
  })

  // the one path the template library opened from the panel takes too (useLibraryTemplate)
  const use = () => {
    if (loadTemplate)
      void useLibraryTemplate(meta, loadTemplate, onCreateDocument, undefined, template)
  }
</script>

<button
  {@attach nearView(
    (n) => {
      near = n
      if (n) load()
    },
    { rootMargin: '400px' },
  )}
  type="button"
  title={loc.description ?? loc.name}
  disabled={!!editor.masterView}
  onclick={use}
  class="template-tile"
  data-command="panel.templates.apply"
>
  <div class="frame" style:aspect-ratio={ratio} style:max-height={FRAME_MAX_HEIGHT}>
    <div class="tile-render">
      {#if shown && near && fontsIn}
        <PageThumbnail
          page={shown.page}
          width={shown.width}
          height={shown.height}
          targetWidth={TILE_PICTURE_WIDTH}
          defer
        />
      {:else}
        <div class="placeholder" style:background={placeholder}></div>
      {/if}
    </div>
    <!-- the gallery card's page badges -->
    <span class="badges">
      {#each cardBadges(meta, ['pages']) as badge (badge.text)}
        <span class="badge">{t(badge.text, badge.params)}</span>
      {/each}
    </span>
  </div>
  <div class="name">{loc.name}</div>
</button>
{#if corner}
  <!-- the frame's box, and in its centre the picture's (as .tile-render centres it) -->
  <div class="corner-frame" style:aspect-ratio={ratio} style:max-height={FRAME_MAX_HEIGHT}>
    <div
      class="corner-picture"
      data-tile-picture
      style:--picture-width="{TILE_PICTURE_WIDTH}px"
      style:aspect-ratio={ratio}
    >
      {@render corner()}
    </div>
  </div>
{/if}

<style>
  .template-tile {
    display: flex;
    min-width: 0;
    flex-direction: column;
    text-align: left;
  }

  .frame {
    position: relative;
    width: 100%;
    overflow: hidden;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-ink-50);
    transition-property: box-shadow;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .template-tile:hover .frame {
      box-shadow:
        0 0 0 1px var(--color-brand-300),
        0 4px 16px -4px var(--ab-drop-25);
    }
  }

  /* over the frame, in the tile's positioned box (My templates' .template): the corner
     control's box is the picture's, not the frame's, which is wider in a wide panel */
  .corner-frame {
    position: absolute;
    top: 0;
    inset-inline-start: 0;
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }

  .corner-picture {
    position: relative;
    flex-shrink: 0;
    width: min(var(--picture-width), 100%);
    max-height: 100%;
  }

  .corner-picture > :global(*) {
    pointer-events: auto;
  }

  .tile-render {
    display: flex;
    height: 100%;
    width: 100%;
    align-items: center;
    justify-content: center;
  }

  .placeholder {
    height: 100%;
    width: 100%;
  }

  .badges {
    position: absolute;
    right: 0.25rem;
    bottom: 0.25rem;
    display: flex;
    gap: 0.25rem;
  }

  /* a plain scrim, no backdrop blur: ~60 blurred badges doubled every frame while the
     thumbnails drew (docs/spec/editors/design-editing.md, Canvas performance) */
  .badge {
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-scrim) 75%, transparent);
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 9px;
    line-height: 1;
    font-weight: 600;
    color: var(--color-on-scrim);
  }

  .name {
    margin-top: 0.25rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--color-ink-500);
  }

  /* a tile's render lays out on its own: drawing it never lays out the editor around it
     (docs/spec/editors.md, Canvas performance). Its size is its box's (the aspect ratio);
     Chromium makes it a layout boundary only as the child of a plain block, not of a flex
     box, hence the block box around it */
  .tile-render {
    contain: strict;
  }
</style>
