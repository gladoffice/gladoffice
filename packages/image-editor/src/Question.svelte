<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The editor's centred question (docs/spec/image-editor.md): a title, an optional message and
     two answers, the primary last and focused; Enter chooses the primary, Escape answers no.
     Escape with unapplied edits in the Edit image modal ("Discard your changes?", Keep editing
     the primary) and the rasterize question of a shape layer (Rasterize the primary). -->
<script lang="ts">
  import DialogHeader from './DialogHeader.svelte'
  import type { DialogProps } from './tools/context'

  let {
    ctx,
    close,
    done,
    kind,
    title,
    message = '',
    yes,
    no,
    primary = 'no',
  }: DialogProps & {
    /** true: the yes answer */
    done: (yes: boolean) => void
    /** names the question for its `data-pe-<kind>-question` hook */
    kind: string
    title: string
    message?: string
    yes: string
    no: string
    /** the answer that is the primary button (last, focused, Enter) */
    primary?: 'yes' | 'no'
  } = $props()

  const headingId = $props.id()
  const main = $derived(primary === 'yes')
  let focused = $state<HTMLButtonElement>()
  $effect(() => focused?.focus({ preventScroll: true }))

  export function ok() {
    done(main)
  }
  export function cancel() {
    done(false)
  }
  const answer = (value: boolean) => (done(value), close())
</script>

<div class="pe-question" role="alertdialog" aria-labelledby={headingId} {...{ [`data-pe-${kind}-question`]: '' }}>
  <DialogHeader id={headingId} {title} close={ctx.t('close')} onclose={() => answer(false)} />
  {#if message}<p class="pe-question-message">{message}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => answer(!main)} data-pe-question-other>{main ? no : yes}</button>
    <button type="button" class="gladoffice-dialog-primary" bind:this={focused} onclick={() => answer(main)} data-pe-question-primary>{main ? yes : no}</button>
  </div>
</div>

<style>
  .pe-question-message {
    margin: 0;
    max-width: 36em;
  }
</style>
