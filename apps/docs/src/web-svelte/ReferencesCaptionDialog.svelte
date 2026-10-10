<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render caption insertion with stable label choices and the shared Svelte dialog. -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Block } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { nextCaptionNumber } from '../renderer/references-actions'
  import { CAPTION_LABEL_KEYS } from './references-props'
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

<Dialog label={t('ribbonCaptionInsertTitle')} {onClose} {returnFocus}>
  <label
    >{t('ribbonCaptionLabel')}
    <select aria-label={t('ribbonCaptionLabel')} bind:value={labelKey} {disabled}>
      {#each CAPTION_LABEL_KEYS as key (key)}<option value={key}>{t(key)}</option>{/each}
    </select>
  </label>
  <label
    >{t('ribbonCaption')}
    <input
      aria-label={t('ribbonCaption')}
      bind:value={text}
      {disabled}
      placeholder={t('ribbonCaptionPh', { label, n: number })}
      onkeydown={(event) => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault()
          submit()
        }
      }}
    />
  </label>
  <div class="modal-actions">
    <button class="btn-ghost" onclick={onClose}>{t('ribbonCancel')}</button><button
      class="btn-primary"
      {disabled}
      onclick={submit}>{t('ribbonInsert')}</button
    >
  </div>
</Dialog>
