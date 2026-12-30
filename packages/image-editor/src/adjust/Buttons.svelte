<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- An adjustment dialog's frame: its title, its fields, then Preview, Reset, Cancel and OK
     (docs/spec/image-editor.md, Adjustments). Enter and Escape in its fields act as OK
     and Cancel, as they do everywhere else in the dialog. -->
<script lang="ts">
  import '../late/words'
  import type { Snippet } from 'svelte'
  import DialogHeader from '../DialogHeader.svelte'
  import type { Key } from '../i18n'
  import type { ToolContext } from '../tools/context'
  import type { AdjustSession } from './registry'

  let {
    ctx,
    session,
    title,
    reset,
    ok,
    cancel,
    children,
  }: {
    ctx: ToolContext
    session: AdjustSession
    title: Key
    reset: () => void
    ok: () => void
    cancel: () => void
    children: Snippet
  } = $props()

  function onkeydown(e: KeyboardEvent) {
    // a Select counts as the select it replaced while its list is closed (the open list keeps them)
    if (
      !(e.target as Element).closest('input, [role="combobox"]:not([aria-expanded="true"])') ||
      (e.key !== 'Enter' && e.key !== 'Escape')
    )
      return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') ok()
    else cancel()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-adjust" {onkeydown} data-pe-adjust={title}>
  <DialogHeader title={ctx.t(title)} close={ctx.t('close')} onclose={cancel} />
  <div class="pe-adjust-body">
    {@render children()}
  </div>
  <div class="gladoffice-dialog-actions pe-adjust-actions">
    <label><input type="checkbox" bind:checked={session.preview} /> {ctx.t('preview')}</label>
    <button type="button" onclick={reset}>{ctx.t('reset')}</button>
    <button type="button" onclick={cancel}>{ctx.t('cancel')}</button>
    <button type="button" class="gladoffice-dialog-primary" onclick={ok} data-pe-adjust-ok
      >{ctx.t('ok')}</button
    >
  </div>
</div>

<style>
  .pe-adjust-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  /* Preview stays at the start of the actions' row */
  .pe-adjust-actions {
    align-items: center;
  }
  .pe-adjust-actions label {
    margin-inline-end: auto;
  }
</style>
