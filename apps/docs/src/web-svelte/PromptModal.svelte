<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, untrack, type Snippet } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import type { PromptModalProps } from '../renderer/field-prompt-props'
  import Dialog from './Dialog.svelte'
  import { isComposing } from '@gladoffice/ui/composing'

  let {
    title,
    placeholder,
    initial = '',
    multiline = false,
    rows = 4,
    allowEmpty = false,
    onSubmit,
    onClose,
    canSubmit = true,
    valid,
    documentKey,
    returnFocus,
    lang,
    inputLabel,
    spellcheck,
    selectOnOpen = true,
    okKey = 'appOk',
    cancelKey = 'appCancel',
    below,
  }: PromptModalProps & {
    lang: Lang
    inputLabel?: string
    rows?: number
    valid?: (value: string) => boolean
    spellcheck?: boolean
    selectOnOpen?: boolean
    okKey?: StringKey
    cancelKey?: StringKey
    /** under the field, with what is typed and whether it can be submitted */
    below?: Snippet<[string, boolean]>
  } = $props()
  let value = $state(untrack(() => initial))
  let finished = $state(false)
  let disposed = false
  let control = $state<HTMLInputElement | HTMLTextAreaElement>()
  const sourceDocument = untrack(() => documentKey)
  const opener = untrack(() => returnFocus ?? (document.activeElement as HTMLElement | null))
  const allowed = $derived(
    !finished &&
      canSubmit &&
      Object.is(sourceDocument, documentKey) &&
      (allowEmpty || !!value.trim()) &&
      (!valid || valid(value)),
  )
  onMount(() => () => {
    disposed = true
  })
  $effect(() => {
    const element = control
    untrack(() => {
      if (!element) return
      element.focus({ preventScroll: true })
      if (selectOnOpen) element.select()
    })
  })
  function close() {
    if (finished || disposed) return
    finished = true
    onClose()
  }
  function submit() {
    if (disposed || !allowed) return
    finished = true
    if (value !== initial) onSubmit(value.trim())
    onClose()
  }
  function keydown(event: KeyboardEvent) {
    if (isComposing(event) || event.key !== 'Enter') return
    if (!multiline || event.ctrlKey || event.metaKey) {
      event.preventDefault()
      event.stopPropagation()
      submit()
    }
  }
</script>

<Dialog {lang} label={title} onClose={close} returnFocus={returnFocus ?? opener}>
  <label>
    {#if inputLabel}{inputLabel}{/if}
    {#if multiline}
      <textarea
        bind:this={control}
        class="prompt-textarea"
        {rows}
        bind:value
        {placeholder}
        {spellcheck}
        aria-label={inputLabel ?? title}
        onkeydown={keydown}></textarea>
    {:else}
      <input
        bind:this={control}
        bind:value
        {placeholder}
        {spellcheck}
        aria-label={inputLabel ?? title}
        onkeydown={keydown}
      />
    {/if}
  </label>
  {@render below?.(value, allowed)}
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={close}>{translate(lang, cancelKey)}</button>
    <button type="button" class="gladoffice-dialog-primary" disabled={!allowed} onclick={submit}
      >{translate(lang, okKey)}</button
    >
  </div>
</Dialog>
