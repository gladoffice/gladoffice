<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Maximize, Minimize } from 'lucide'
  import type { Snippet } from 'svelte'
  import { t } from './strings'

  /** Large digits with their buttons, which can fill the screen */
  let {
    label,
    digits,
    over = false,
    small = false,
    note,
    actions,
    corner,
  }: {
    label: string
    digits: string
    /** its time is over */
    over?: boolean
    /** one of several */
    small?: boolean
    note?: Snippet
    actions: Snippet
    corner?: Snippet
  } = $props()

  let stage: HTMLElement | undefined = $state()
  let full = $state(false)
  const possible = document.fullscreenEnabled

  function toggle() {
    const done = full ? document.exitFullscreen() : stage?.requestFullscreen()
    done?.catch(() => {})
  }
</script>

<section
  bind:this={stage}
  class={['stage', { over, small, full }]}
  style="--letters: {digits.length}"
  aria-label={label}
  onfullscreenchange={() => (full = document.fullscreenElement === stage)}
>
  <div class="corner">
    {#if possible}
      <button
        type="button"
        class="tool-button quiet icon"
        aria-label={full ? t('leaveFullScreen') : t('fullScreen')}
        title={full ? t('leaveFullScreen') : t('fullScreen')}
        onclick={toggle}><Icon icon={full ? Minimize : Maximize} size={18} /></button
      >
    {/if}
    {#if !full}{@render corner?.()}{/if}
  </div>
  <p class="digits" role="timer" dir="ltr">{digits}</p>
  {@render note?.()}
  <div class="actions">{@render actions()}</div>
</section>

<style>
  .stage {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
    padding: 56px var(--space-5) var(--space-6);
    border: 1px solid var(--border);
    border-radius: var(--radius-12);
    background: var(--surface);
    text-align: center;
  }
  .corner {
    position: absolute;
    top: var(--space-3);
    inset-inline-end: var(--space-3);
    display: flex;
  }
  .digits {
    margin: 0;
    /* as wide as the stage allows: a figure is about 0.6 of its size */
    font-size: min(calc(100cqi / (var(--letters) * 0.62)), 128px);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.03em;
    line-height: 1;
    white-space: nowrap;
  }
  .small .digits {
    font-size: min(calc(100cqi / (var(--letters) * 0.62)), 64px);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-3);
  }
  .over {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 16%, var(--surface));
  }
  .over .digits {
    color: var(--accent);
    animation: over 1s ease-in-out 5;
  }
  @keyframes over {
    50% {
      opacity: 0.35;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .over .digits {
      animation: none;
    }
  }
  .full {
    justify-content: center;
    border: 0;
    border-radius: 0;
  }
  .full .digits {
    font-size: min(calc(100cqi / (var(--letters) * 0.62)), 60vh);
  }
</style>
