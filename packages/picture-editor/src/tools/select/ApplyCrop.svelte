<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Leaving Crop with a changed frame: "Apply the crop?" with Crop (the default, Enter), Don't crop and Cancel (Escape). -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { DialogProps } from '../context'

  type Answer = 'crop' | 'dontCrop' | 'cancel'
  let { ctx, close, answer }: DialogProps & { answer: (a: Answer) => void } = $props()

  let answered = false
  function reply(a: Answer) {
    if (answered) return
    answered = true
    answer(a)
  }
  export function ok() {
    reply('crop')
  }
  export function cancel() {
    reply('cancel')
  }
  // closed some other way (another dialog, the editor closing): stay in Crop
  onDestroy(cancel)

  let first = $state<HTMLButtonElement>()
  // Enter on the focused default button crops
  $effect(() => first?.focus())
  const click = (a: Answer) => () => {
    reply(a)
    close()
  }
</script>

<p class="question">{ctx.t('applyCropQuestion')}</p>
<div class="answers">
  <button type="button" class="pe-text-button pe-primary" bind:this={first} onclick={click('crop')} data-pe-crop-answer="crop">{ctx.t('crop')}</button>
  <button type="button" class="pe-text-button" onclick={click('dontCrop')} data-pe-crop-answer="dontCrop">{ctx.t('dontCrop')}</button>
  <button type="button" class="pe-text-button" onclick={click('cancel')} data-pe-crop-answer="cancel">{ctx.t('cancel')}</button>
</div>

<style>
  .question {
    margin: 0 0 12px;
  }
  .answers {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
</style>
