<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /** A website page without auto layout: convert it (editors.md, Auto layout and breakpoints) */
  import { t } from '../../i18n'
  import { toast } from '../overlays.svelte'
  import { GHOST_BTN } from '../toolbar/shared'
  import { convertOpenPage } from './actions'
</script>

<button
  type="button"
  data-convert-page
  data-command="responsive.page-layout.Make page responsive"
  title={t('Lay out this page with auto layout so it adapts to tablet and phone')}
  class={GHOST_BTN}
  onclick={() => {
    if (!convertOpenPage()) toast(t('This page could not be converted without moving its design.'))
  }}
>
  {t('Make page responsive')}
</button>
