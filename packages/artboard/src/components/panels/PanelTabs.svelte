<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import { shownTabs } from './tabs'

  /** Phones: panel switcher along the bottom edge; it scrolls when the tabs do not fit. */
</script>

<nav
  data-panel-tabs
  class="artboard-scroll flex shrink-0 items-stretch justify-around overflow-x-auto border-t border-ink-100 bg-surface pb-[env(safe-area-inset-bottom)]"
>
  {#each shownTabs() as tab (tab.id)}
    {@const active = editor.activePanel === tab.id}
    <button
      type="button"
      aria-pressed={active}
      onclick={() => (editor.activePanel = active ? null : tab.id)}
      class="flex min-w-16 flex-auto shrink-0 flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-semibold whitespace-nowrap {active
        ? 'text-brand-600'
        : 'text-ink-500'}"
    >
      <span class="relative">
        <Icon icon={tab.icon} size={18} />
        {#if tab.id === 'comments' && editor.page?.comments?.length}
          <span
            data-comment-count
            class="absolute -right-2.5 -top-1.5 rounded-full bg-brand-600 px-1 text-[9px] leading-tight text-on-brand"
            >{editor.page.comments.length}</span
          >
        {/if}
      </span>
      {t(tab.label)}
    </button>
  {/each}
</nav>
