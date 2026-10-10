<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render the References index prompt with the shared Svelte dialog. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import Dialog from './Dialog.svelte'
  let {
    initial,
    lang,
    disabled,
    onSubmit,
    onClose,
    returnFocus,
  }: {
    initial: string
    lang: Lang
    disabled: boolean
    onSubmit(term: string): void
    onClose(): void
    returnFocus: HTMLElement | null
  } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  let term = $state(untrack(() => initial))
  let input: HTMLInputElement
  onMount(() => input.select())
  function submit() {
    if (!disabled && term.trim()) onSubmit(term.trim())
  }
</script>

<Dialog label={t('ribbonMarkEntryTitle')} {onClose} {returnFocus}>
  <label
    ><input
      bind:this={input}
      aria-label={t('ribbonMarkEntryPh')}
      placeholder={t('ribbonMarkEntryPh')}
      bind:value={term}
      {disabled}
      onkeydown={(event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault()
          submit()
        }
      }}
    /></label
  >
  <div class="modal-actions">
    <button class="btn-ghost" onclick={onClose}>{t('appCancel')}</button><button
      class="btn-primary"
      disabled={disabled || !term.trim()}
      onclick={submit}>{t('appOk')}</button
    >
  </div>
</Dialog>
