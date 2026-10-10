<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: port Paste Special to Svelte with lifecycle and read-only guards. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import {
    readClipboardPayload,
    type ClipboardPayload,
  } from '@gladoffice/docs-core/editor/paste-actions'
  import {
    applyPasteSpecial,
    availableFlavors,
    pasteFlavorLabels,
    type PasteFlavor,
  } from '../renderer/paste-special'
  import Dialog from './Dialog.svelte'

  let {
    editor,
    lang,
    onClose,
    returnFocus,
  }: {
    editor: Editor
    lang: Lang
    onClose: () => void
    returnFocus?: HTMLElement | null
  } = $props()
  let payload = $state<ClipboardPayload | null>(null)
  let flavor = $state<PasteFlavor | null>(null)
  let editable = $state(false)
  const flavors = $derived(payload ? availableFlavors(payload) : [])

  onMount(() => {
    let alive = true
    void readClipboardPayload().then((read) => {
      if (!alive) return
      payload = read
      flavor = availableFlavors(read)[0] ?? null
    })
    return () => {
      alive = false
    }
  })
  $effect(() => {
    const current = editor
    const refresh = () => {
      editable = !current.isDestroyed && current.isEditable
    }
    const destroyed = () => {
      editable = false
    }
    refresh()
    current.on('update', refresh)
    current.on('destroy', destroyed)
    return () => {
      current.off('update', refresh)
      current.off('destroy', destroyed)
    }
  })
  function confirm(choice = flavor) {
    if (payload && choice && applyPasteSpecial(editor, payload, choice)) onClose()
  }
</script>

<Dialog
  label={translate(lang, 'ribbonPasteSpecialTitle')}
  class="protect-dialog paste-special-dialog"
  {onClose}
  {returnFocus}
>
  <form
    onsubmit={(event) => {
      event.preventDefault()
      confirm()
    }}
  >
    <p class="modal-desc">{translate(lang, 'ribbonPasteSpecialAs')}</p>
    {#if payload && flavors.length === 0}<p class="fld-hint">
        {translate(lang, 'ribbonPasteSpecialEmpty')}
      </p>{/if}
    {#each flavors as value (value)}
      <label class="protect-check" ondblclick={() => confirm(value)}>
        <input type="radio" name="paste-special-flavor" {value} bind:group={flavor} />
        <span class="ctl" aria-hidden="true"></span>
        {translate(lang, pasteFlavorLabels[value])}
      </label>
    {/each}
    <div class="modal-actions">
      <button type="button" onclick={onClose}>{translate(lang, 'ribbonCancel')}</button>
      <button type="submit" class="primary" disabled={!flavor || !editable}
        >{translate(lang, 'ribbonOk')}</button
      >
    </div>
  </form>
</Dialog>
