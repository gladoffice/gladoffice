<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { t } from '../i18n/runtime.svelte'
  import { movingIcon } from '../icons'
  let {
    name,
    first,
    last,
    onMove,
    onHide,
  }: {
    name: string
    first: boolean
    last: boolean
    onMove: (direction: -1 | 1) => void
    onHide: (keyboard: boolean) => void
  } = $props()
</script>

<div class="home-section-tools">
  <button
    class="icon-button"
    aria-label={t('moveHomeSectionUp', { name })}
    title={t('moveHomeSectionUp', { name })}
    disabled={first}
    onclick={() => onMove(-1)}
    ><svg
      class="icon"
      data-icon-motion="arrow-up"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d="m6 14 6-6 6 6" /></svg
    ></button
  >
  <button
    class="icon-button"
    aria-label={t('moveHomeSectionDown', { name })}
    title={t('moveHomeSectionDown', { name })}
    disabled={last}
    onclick={() => onMove(1)}
    ><svg
      class="icon"
      data-icon-motion="arrow-down"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d="m6 10 6 6 6-6" /></svg
    ></button
  >
  <button
    class="icon-button"
    aria-label={t('hideHomeItem', { name })}
    title={t('hideHomeItem', { name })}
    onclick={(event) => onHide(event.detail === 0)}>{@html trustedHtml(movingIcon('close'))}</button
  >
</div>
