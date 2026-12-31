<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Page, Template } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { getEditorConfig } from '../config'
  import { errorToast } from '../overlays.svelte'
  import { layoutFrom, ownTemplate, suggestLayouts } from '../panels/templates'
  import PageChoices from './PageChoices.svelte'

  /**
   * The Layout menu's suggestions (docs/spec/editors/design-editing.md, Suggested layouts):
   * the slide's own content in the pages of the deck's template that hold all of it.
   */
  let { onPick }: { onPick: () => void } = $props()

  let template = $state.raw<Template | null>(null)
  let found = $state.raw<{ n: number; page: Page }[]>([])
  const config = getEditorConfig()
  const { doc, pageIndex } = editor
  ownTemplate(config)
    .then(async (own) => {
      if (!own) return
      found = await suggestLayouts(doc, pageIndex, own)
      template = own
    })
    // no suggestions; the layouts below still work
    .catch(() => {})
</script>

{#if template && found.length}
  {@const own = template}
  <div class="suggested" data-suggested-layouts>
    <PageChoices
      head={t('Suggested')}
      choices={found.map(({ n, page }) => ({
        page,
        width: doc.width,
        height: doc.height,
        name: own.pages[n]?.name || t('Page {n}', { n: n + 1 }),
        data: { 'data-suggested-layout': n + 1 },
      }))}
      onPick={(i) => {
        onPick()
        layoutFrom(own, found[i]!.n).catch((error: unknown) =>
          errorToast(t('Could not load template'), error),
        )
      }}
    />
  </div>
{/if}

<style>
  .suggested {
    border-bottom: 1px solid var(--color-ink-100);
  }
</style>
