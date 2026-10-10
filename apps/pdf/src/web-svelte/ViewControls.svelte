<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { i18next } from '@/app/i18n';
  import './view-controls.css';
  let {
    lang,
    night,
    facing = false,
    onFacing,
    disabled,
    onNight,
  }: {
    lang: string;
    night: boolean;
    disabled: boolean;
    onNight(value: boolean): void;
    facing?: boolean;
    onFacing?(value: boolean): void;
  } = $props();
  const t = $derived(i18next.getFixedT(lang));
</script>

<div class="pdf-view-controls">
  {#if onFacing}
    <button
      type="button"
      data-testid="view-facing-pages"
      {disabled}
      aria-pressed={facing}
      onclick={() => onFacing?.(!facing)}>{t('view.facingPages')}</button
    >
  {/if}
  <button type="button" {disabled} aria-pressed={night} onclick={() => onNight(!night)}
    >{t('view.night')}</button
  >
</div>
