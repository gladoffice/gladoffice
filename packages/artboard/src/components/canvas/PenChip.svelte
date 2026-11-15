<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'

  /** while a pen, highlighter or the eraser is armed: what is going on, and a way out */
</script>

<div class="pen-chip" role="status" data-pen-chip>
  <span>{t('Drawing · Esc to stop')}</span>
  <button type="button" class="stop" onclick={() => ui.putToolsDown()}>
    {t('Stop')}
  </button>
</div>

<style>
  .pen-chip {
    position: absolute;
    inset-inline-start: 50%;
    top: 0.75rem;
    z-index: 20;
    display: flex;
    translate: -50% 0;
    align-items: center;
    gap: 0.5rem;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-block: 0.25rem;
    padding-inline-start: 0.75rem;
    padding-inline-end: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .pen-chip:where(:global(:dir(rtl)), :global([dir='rtl']), :global([dir='rtl'] *)) {
    translate: 50% 0;
  }

  .stop {
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-100);
    padding-inline: 0.625rem;
    padding-block: 0.125rem;
    font-weight: 600;
    color: var(--color-ink-800);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .stop:hover {
      background-color: var(--color-ink-200);
    }
  }
</style>
