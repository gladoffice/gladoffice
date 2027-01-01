<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    infographicsOf,
    shrinking,
    tableToInfographic,
    type Infographic,
    type InfographicLayout,
  } from '../../agent/table-infographic'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import PageChoices from './PageChoices.svelte'

  /**
   * Make an infographic (docs/spec/editors/design-objects.md, A table as an infographic): the
   * layouts that hold all the selected table says, drawn with it; one takes its place.
   */
  let { id, onPick }: { id: string; onPick: () => void } = $props()

  const NAMES: Record<InfographicLayout, string> = {
    chart: 'Chart',
    figures: 'Figures|infographic',
    timeline: 'Timeline',
    cards: 'Cards|infographic',
  }

  const found = $derived(infographicsOf(editor.doc, editor.page, id))

  function pick({ layout }: Infographic) {
    onPick()
    let made: Infographic | undefined
    editor.stopTextEdit()
    editor.mapDocument((d) => {
      made = tableToInfographic(d, d.pages[editor.pageIndex]!, id, layout)
    })
    if (!made) return
    editor.select([made.element.id])
    editor.checkTextFit(shrinking(made.element).map((el) => el.id))
  }
</script>

{#if found.length}
  <PageChoices
    head={t('Make an infographic')}
    choices={found.map(({ layout, element }) => ({
      page: {
        id: layout,
        background: editor.page.background,
        elements: [{ ...element, x: 0, y: 0, rotation: 0 }],
      },
      width: element.width,
      height: element.height,
      name: t(NAMES[layout]),
      caption: true,
      data: { 'data-infographic': layout },
    }))}
    onPick={(i) => pick(found[i]!)}
  />
{:else}
  <p class="none">{t('No infographic suits this table.')}</p>
{/if}

<style>
  .none {
    padding: 0.75rem;
    font-size: 0.75rem;
    color: var(--color-ink-600);
  }
</style>
