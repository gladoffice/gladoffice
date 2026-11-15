<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { transitionAnimation } from '../../../animation/keyframes'
  import { motionLevel } from '../../../animation/reduce'
  import type { TransitionEffect } from '../../../types'

  /**
   * A transition's thumbnail (docs/spec/editors.md, Animate panel): the old page under the
   * new one, which stands at 45 % of the transition, and plays it in full, again and
   * again, while `playing`. The keyframes are the show's own (ANIMATION_CSS, in the panel).
   */
  let { id, playing = false }: { id: TransitionEffect; playing?: boolean } = $props()

  const MS = 1000
  let run = $state(0)
  $effect(() => {
    if (!playing) return
    const timer = setInterval(() => run++, MS + 500)
    return () => clearInterval(timer)
  })
  const animation = $derived.by(() => {
    const css = transitionAnimation(id, MS, motionLevel(), String(run))
    if (css === 'none' || playing) return css
    // standing still at 45 %: a negative delay, paused
    return css.replace(/ both$/, ` -${MS * 0.45}ms both paused`)
  })
</script>

<div class="transition-thumb" aria-hidden="true" data-transition-thumb>
  <div class="page"></div>
  {#key run}
    <div class="incoming" style:animation>
      <div class="incoming-page"></div>
    </div>
  {/key}
</div>

<style>
  .transition-thumb {
    position: relative;
    aspect-ratio: 16 / 9;
    width: 100%;
    overflow: hidden;
    border-radius: 0.25rem;
    background-color: var(--color-ink-200);
  }

  .page {
    position: absolute;
    inset: 18%;
    border-radius: 0.25rem;
    background-color: var(--color-ink-300);
  }

  .incoming {
    position: absolute;
    inset: 0;
    background-color: var(--color-brand-500);
  }

  .incoming-page {
    position: absolute;
    inset: 18%;
    border-radius: 0.25rem;
    background-color: var(--color-brand-200);
  }
</style>
