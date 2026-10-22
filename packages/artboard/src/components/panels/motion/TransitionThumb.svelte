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

<div
  class="relative aspect-video w-full overflow-hidden rounded bg-ink-200"
  aria-hidden="true"
  data-transition-thumb
>
  <div class="absolute inset-[18%] rounded-sm bg-ink-300"></div>
  {#key run}
    <div class="absolute inset-0 bg-brand-500" style:animation>
      <div class="absolute inset-[18%] rounded-sm bg-brand-200"></div>
    </div>
  {/key}
</div>
