<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render password prompts in Svelte with shared focus and guarded submission. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { PasswordDialogProps } from './protection-props'
  import Dialog from './Dialog.svelte'
  import PasswordInput from './PasswordInput.svelte'
  import FieldError from './FieldError.svelte'
  let {
    title,
    body,
    label,
    placeholder,
    value,
    error,
    busy = false,
    submitLabel,
    cancelLabel,
    onChange,
    onSubmit,
    onCancel,
    lang,
    returnFocus,
  }: PasswordDialogProps & { lang: Lang } = $props()
  let pending = $state(false)
  let cancelled = $state(false)
  let failure = $state('')
  let disposed = false
  const disabled = $derived(busy || pending || cancelled)
  const message = $derived(
    error || (failure ? translate(lang, 'appPasswordFailed', { error: failure }) : ''),
  )
  onDestroy(() => {
    disposed = true
  })
  function cancel() {
    if (cancelled) return
    cancelled = true
    onCancel()
  }
  async function submit() {
    if (disabled || !value || disposed) return
    pending = true
    failure = ''
    try {
      await onSubmit()
    } catch (error) {
      if (!disposed && !cancelled) failure = error instanceof Error ? error.message : String(error)
    } finally {
      if (!disposed) pending = false
    }
  }
</script>

<Dialog label={title} class="gs-form pwd-dialog" onClose={cancel} {returnFocus}>
  <p class="modal-desc">{body}</p>
  <label class="fld" class:has-error={!!message}
    >{label}
    <PasswordInput
      {value}
      {placeholder}
      {lang}
      invalid={!!message}
      {disabled}
      onChange={(value) => {
        if (!disabled) {
          failure = ''
          onChange(value)
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault()
          void submit()
        }
      }}
    />
    {#if message}<FieldError>{message}</FieldError>{/if}
  </label>
  <div class="modal-actions">
    <button onclick={cancel}>{cancelLabel}</button><button
      class="btn-primary"
      disabled={disabled || !value}
      onclick={() => void submit()}>{submitLabel}</button
    >
  </div>
</Dialog>
