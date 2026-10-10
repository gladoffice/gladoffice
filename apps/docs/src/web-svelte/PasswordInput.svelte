<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render password fields in Svelte and dispose caret restoration. -->
<script lang="ts">
  import { flushSync, onDestroy, onMount } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { PasswordInputProps } from './protection-props'
  import Icon from './PasswordIcon.svelte'
  let {
    value,
    onChange,
    onKeyDown,
    autoFocus,
    disabled,
    maxLength,
    invalid,
    hideReveal,
    placeholder,
    lang,
  }: PasswordInputProps & { lang: Lang } = $props()
  let show = $state(false)
  let input: HTMLInputElement
  let frame: number | undefined
  let disposed = false
  function toggle() {
    if (disabled || hideReveal || disposed) return
    const start = input.selectionStart ?? value.length
    const end = input.selectionEnd ?? value.length
    if (frame !== undefined) cancelAnimationFrame(frame)
    flushSync(() => {
      show = !show
    })
    const restore = () => {
      if (!disposed && input.isConnected && document.activeElement === input)
        input.setSelectionRange(start, end)
    }
    restore()
    frame = requestAnimationFrame(restore)
  }
  onMount(() => {
    if (autoFocus && !disabled) input.focus()
  })
  onDestroy(() => {
    disposed = true
    if (frame !== undefined) cancelAnimationFrame(frame)
  })
</script>

<span class="pwd-wrap">
  <input
    bind:this={input}
    type={show && !hideReveal ? 'text' : 'password'}
    class:invalid
    aria-invalid={invalid || undefined}
    {disabled}
    maxlength={maxLength}
    {placeholder}
    {value}
    oninput={(event) => {
      if (!disabled && !disposed) onChange(event.currentTarget.value)
    }}
    onkeydown={onKeyDown}
  />
  {#if !hideReveal}
    <button
      type="button"
      class="pwd-eye"
      tabindex="-1"
      {disabled}
      aria-label={translate(lang, show ? 'appPwdHide' : 'appPwdShow')}
      onmousedown={(event) => event.preventDefault()}
      onclick={toggle}><Icon kind={show ? 'EyeOff' : 'Eye'} /></button
    >
  {/if}
</span>
