<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import { TABS } from './tabs'

  /** Phones: panel switcher along the bottom edge. */
</script>

<nav
  class="flex shrink-0 items-stretch justify-around border-t border-ink-100 bg-surface pb-[env(safe-area-inset-bottom)]"
>
  {#each TABS as tab (tab.id)}
    {@const active = editor.activePanel === tab.id}
    <button
      type="button"
      aria-pressed={active}
      onclick={() => (editor.activePanel = active ? null : tab.id)}
      class="flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold {active
        ? 'text-brand-600'
        : 'text-ink-500'}"
    >
      <Icon icon={tab.icon} size={18} />
      {t(tab.label)}
    </button>
  {/each}
</nav>
