<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { onDestroy } from 'svelte'
  import { readQuery, writeQuery } from '../address'
  import Compare from './Compare.svelte'
  import Edit from './Edit.svelte'
  import { t } from './strings'
  import { textWork } from './work'

  /** Text: counted and changed in place, or two compared (docs/spec/tools.md, Text) */
  const views = ['edit', 'compare'] as const
  const uid = $props.id()
  let view = $state<(typeof views)[number]>(
    readQuery().get('view') === 'compare' ? 'compare' : 'edit',
  )
  const show = (next: typeof view) => {
    view = next
    writeQuery({ view: next === 'edit' ? undefined : next })
  }

  const work = textWork()
  onDestroy(work.dispose)
</script>

<div class="tool-tabs" role="tablist" aria-label={t('views')} {@attach tabList}>
  {#each views as each (each)}
    <button
      type="button"
      role="tab"
      id="{uid}-{each}"
      aria-selected={view === each}
      aria-controls="{uid}-{each}-panel"
      onclick={() => show(each)}>{t(each)}</button
    >
  {/each}
</div>
<!-- both stay, hidden, so that neither loses its text or what can be undone in it -->
<div role="tabpanel" id="{uid}-edit-panel" aria-labelledby="{uid}-edit" hidden={view !== 'edit'}>
  <Edit {work} />
</div>
<div
  role="tabpanel"
  id="{uid}-compare-panel"
  aria-labelledby="{uid}-compare"
  hidden={view !== 'compare'}
>
  <Compare {work} />
</div>
