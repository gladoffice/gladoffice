<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, tick } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { platformShortcuts, type Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import {
    readClipboardPayload,
    type ClipboardPayload,
  } from '@gladoffice/docs-core/editor/paste-actions'
  import { withRtfPictures } from '@gladoffice/docs-core/editor/paste-word'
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
  let pasteField = $state<HTMLTextAreaElement>()
  let form = $state<HTMLFormElement>()
  const flavors = $derived(payload ? availableFlavors(payload) : [])

  $effect(() => {
    pasteField?.focus()
  })

  onMount(() => {
    let alive = true
    void readClipboardPayload().then(async (read) => {
      if (!alive || payload) return
      payload = read
      flavor = availableFlavors(read)[0] ?? null
      await tick()
      if (alive) form?.querySelector<HTMLInputElement>('input:checked')?.focus()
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
  async function receivePaste(event: ClipboardEvent) {
    const data = event.clipboardData
    if (!data) return
    event.preventDefault()
    event.stopPropagation()
    payload = {
      html: withRtfPictures(data.getData('text/html'), data.getData('text/rtf')).html,
      text: data.getData('text/plain'),
      image: Array.from(data.files).find((file) => file.type.startsWith('image/')) ?? null,
    }
    flavor = availableFlavors(payload)[0] ?? null
    await tick()
    form?.querySelector<HTMLInputElement>('input:checked')?.focus()
  }
</script>

<Dialog
  {lang}
  label={translate(lang, 'ribbonPasteSpecialTitle')}
  class="protect-dialog paste-special-dialog"
  {onClose}
  {returnFocus}
>
  <form
    bind:this={form}
    onpaste={receivePaste}
    onsubmit={(event) => {
      event.preventDefault()
      confirm()
    }}
  >
    <p class="modal-desc">{translate(lang, 'ribbonPasteSpecialAs')}</p>
    {#if flavors.length === 0}
      <textarea
        bind:this={pasteField}
        aria-label={translate(lang, 'appPaste')}
        placeholder={translate(lang, 'ribbonPasteSpecialPasteHere').replace(
          '{key}',
          platformShortcuts('⌘V', lang),
        )}
        rows="2"></textarea>
    {/if}
    {#each flavors as value (value)}
      <label class="protect-check" ondblclick={() => confirm(value)}>
        <input type="radio" name="paste-special-flavor" {value} bind:group={flavor} />
        <span class="ctl" aria-hidden="true"></span>
        {translate(lang, pasteFlavorLabels[value])}
      </label>
    {/each}
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={onClose}>{translate(lang, 'ribbonCancel')}</button>
      <button type="submit" class="gladoffice-dialog-primary" disabled={!flavor || !editable}
        >{translate(lang, 'ribbonOk')}</button
      >
    </div>
  </form>
</Dialog>
