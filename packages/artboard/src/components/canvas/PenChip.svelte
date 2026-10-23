<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'

  /** while a pen, highlighter or the eraser is armed: what is going on, and a way out */
</script>

<div
  class="absolute start-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-ink-100 bg-surface py-1 ps-3 pe-1 text-xs text-ink-700 shadow-lg rtl:translate-x-1/2"
  role="status"
  data-pen-chip
>
  <span>{t('Drawing · Esc to stop')}</span>
  <button
    type="button"
    class="rounded-full bg-ink-100 px-2.5 py-0.5 font-semibold text-ink-800 transition-colors hover:bg-ink-200"
    onclick={() => ui.putToolsDown()}
  >
    {t('Stop')}
  </button>
</div>
