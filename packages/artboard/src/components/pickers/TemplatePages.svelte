<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Template } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import { getEditorConfig } from '../config'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { addPageFrom } from '../panels/templates'

  /**
   * The New slide menu's "From this template" (docs/spec/editors/presentation.md, New slide
   * menu): the pages of the template the deck was made from, each added after the current
   * slide in one undo step. Nothing when the deck has no template or it cannot load.
   */
  let { onPick }: { onPick: () => void } = $props()

  const library = getEditorConfig().templates
  const id = editor.doc.template
  let template = $state.raw<Template | null>(null)
  if (id && library?.index.some((summary) => summary.id === id))
    library
      .load(id, locale.current)
      .then((loaded) => (template = loaded))
      .catch(() => {})

  const THUMB = 128
</script>

{#if template?.pages.length}
  {@const shown = template}
  <div class="from-template" data-template-pages>
    <p class="head">{t('From this template')}</p>
    <div class="grid">
      {#each shown.pages as page, i (page.id)}
        <button
          type="button"
          class="page"
          data-template-page={i + 1}
          title={page.name || t('Page {n}', { n: i + 1 })}
          onclick={() => {
            void addPageFrom(shown, i, false)
            onPick()
          }}
        >
          <PageThumbnail
            {page}
            width={shown.width}
            height={shown.height}
            targetWidth={THUMB}
            defer
          />
        </button>
      {/each}
    </div>
  </div>
{/if}

<style>
  .from-template {
    border-bottom: 1px solid var(--color-ink-100);
    padding: 0.5rem;
  }

  .head {
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    max-height: 16rem;
    overflow-y: auto;
  }

  .page {
    cursor: pointer;
    overflow: hidden;
    border-radius: 0.375rem;
    border: 1px solid var(--color-ink-200);
    padding: 0;
  }

  @media (hover: hover) {
    .page:hover {
      border-color: var(--color-brand-300);
    }
  }
</style>
