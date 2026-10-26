<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n/runtime.svelte'
  import { icon } from '../icons'
  let {
    name,
    first,
    last,
    onMove,
    onHide,
    onDrag,
  }: {
    name: string
    first: boolean
    last: boolean
    onMove: (direction: -1 | 1) => void
    onHide: (keyboard: boolean) => void
    onDrag: (event: DragEvent) => void
  } = $props()
</script>

<div class="home-section-tools">
  <button
    class="icon-button section-drag"
    draggable="true"
    aria-label={t('reorderHomeSection', { name })}
    title={t('reorderHomeSection', { name })}
    ondragstart={onDrag}
  >
    <svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"
      ><circle cx="9" cy="5" r="1.5" /><circle cx="15" cy="5" r="1.5" /><circle
        cx="9"
        cy="12"
        r="1.5"
      /><circle cx="15" cy="12" r="1.5" /><circle cx="9" cy="19" r="1.5" /><circle
        cx="15"
        cy="19"
        r="1.5"
      /></svg
    >
  </button>
  <button
    class="icon-button"
    aria-label={t('moveHomeSectionUp', { name })}
    title={t('moveHomeSectionUp', { name })}
    disabled={first}
    onclick={() => onMove(-1)}
    ><svg
      class="icon"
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
    onclick={(event) => onHide(event.detail === 0)}>{@html icon('close')}</button
  >
</div>
