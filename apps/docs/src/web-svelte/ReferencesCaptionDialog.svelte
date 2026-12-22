<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Block } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { nextCaptionNumber } from '@gladoffice/docs-core/editor/references'
  import { CAPTION_LABEL_KEYS } from './references-props'
  import { isComposing } from '@gladoffice/ui/composing'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import Dialog from './Dialog.svelte'
  let {
    editor,
    blocks,
    revision,
    lang,
    disabled,
    onInsert,
    onClose,
    returnFocus,
  }: {
    editor: Editor
    blocks: Block[]
    revision: number
    lang: Lang
    disabled: boolean
    onInsert(label: string, text: string): void
    onClose(): void
    returnFocus: HTMLElement | null
  } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  let labelKey = $state<(typeof CAPTION_LABEL_KEYS)[number]>('ribbonCaptionFigure')
  let text = $state('')
  const label = $derived(t(labelKey))
  const number = $derived.by(() => {
    void revision
    return editor.isDestroyed ? 1 : nextCaptionNumber(editor, blocks, label)
  })
  function submit() {
    if (!disabled) onInsert(label, text)
  }
</script>

<Dialog {lang} label={t('ribbonCaptionInsertTitle')} {onClose} {returnFocus}>
  <div class="select-field">
    {t('ribbonCaptionLabel')}
    <Select
      label={t('ribbonCaptionLabel')}
      bind:value={labelKey}
      {disabled}
      options={CAPTION_LABEL_KEYS.map((key) => ({ value: key, label: t(key) }))}
    />
  </div>
  <label
    >{t('ribbonCaption')}
    <input
      aria-label={t('ribbonCaption')}
      bind:value={text}
      {disabled}
      placeholder={t('ribbonCaptionPh', { label, n: number })}
      onkeydown={(event) => {
        if (event.key === 'Enter' && !isComposing(event)) {
          event.preventDefault()
          submit()
        }
      }}
    />
  </label>
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('ribbonCancel')}</button><button
      class="gladoffice-dialog-primary"
      {disabled}
      onclick={submit}>{t('ribbonInsert')}</button
    >
  </div>
</Dialog>
