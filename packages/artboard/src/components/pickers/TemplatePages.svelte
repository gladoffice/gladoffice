<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Template } from '../../types'
  import { t } from '../../i18n'
  import { getEditorConfig } from '../config'
  import { addPageFrom, ownTemplate } from '../panels/templates'
  import PageChoices from './PageChoices.svelte'

  /**
   * The New slide menu's "From this template" (docs/spec/editors/presentation.md, New slide
   * menu): the pages of the template the deck was made from, each added after the current
   * slide in one undo step. Nothing when the deck has no template or it cannot load.
   */
  let { onPick }: { onPick: () => void } = $props()

  let template = $state.raw<Template | null>(null)
  ownTemplate(getEditorConfig())
    .then((own) => (template = own))
    .catch(() => {})
</script>

{#if template?.pages.length}
  {@const shown = template}
  <div class="from-template" data-template-pages>
    <PageChoices
      head={t('From this template')}
      choices={shown.pages.map((page, i) => ({
        page,
        width: shown.width,
        height: shown.height,
        name: page.name || t('Page {n}', { n: i + 1 }),
        data: { 'data-template-page': i + 1 },
      }))}
      onPick={(i) => {
        void addPageFrom(shown, i, false)
        onPick()
      }}
    />
  </div>
{/if}

<style>
  .from-template {
    border-bottom: 1px solid var(--color-ink-100);
  }
</style>
