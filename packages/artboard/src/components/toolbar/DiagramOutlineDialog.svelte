<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Outline… of a mind map or a flowchart (docs/spec/diagrams.md, Editing): the whole outline
     typed as text; its button is one undo step. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { isFlowchart, type DiagramLayout } from '@gladoffice/diagram-core'
  import { isComposing } from '@gladoffice/ui/composing'
  import DiagramMermaid from '@gladoffice/ui/svelte/DiagramMermaid.svelte'
  import { t } from '../../i18n'
  import Modal from '../ui/Modal.svelte'

  let {
    text,
    layout,
    valid,
    onClose,
    onApply,
  }: {
    text: string
    layout: DiagramLayout
    /** false for a text no diagram can be made of */
    valid: (text: string) => boolean
    onClose: () => void
    onApply: (text: string) => void
  } = $props()

  let value = $state(untrack(() => text))
  const hintId = $props.id()

  const allowed = $derived(valid(value))

  function apply() {
    if (!allowed) return
    if (value !== text) onApply(value)
    onClose()
  }
</script>

<Modal open {onClose} title={t('Outline')} width={520}>
  <form
    class="diagram-outline"
    data-diagram-outline
    onsubmit={(e) => {
      e.preventDefault()
      apply()
    }}
  >
    <!-- svelte-ignore a11y_autofocus -->
    <textarea
      data-diagram-outline-text
      data-command="dialog.diagramOutline.text"
      dir="auto"
      rows="14"
      autofocus
      aria-label={t('Outline')}
      aria-describedby={hintId}
      bind:value
      onkeydown={(e) => {
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || isComposing(e)) return
        e.preventDefault()
        apply()
      }}></textarea>
    <p id={hintId}>
      {isFlowchart(layout)
        ? t(
            'One step a line; two spaces before a line make it an answer of the decision above. (Text) is a start or an end, a line that ends in ? is a decision, [Yes] before a text labels the arrow to it, and -> Text after it draws an arrow to that step.',
          )
        : t('One text a line. Two spaces before a line put it below the line above.')}
    </p>
    <DiagramMermaid {layout} text={value} valid={allowed} label={(english) => t(english)} />
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={onClose} data-command="dialog.diagramOutline.Cancel"
        >{t('Cancel')}</button
      >
      <button
        type="submit"
        disabled={!allowed}
        data-diagram-outline-apply
        class="gladoffice-dialog-primary">{t('Apply')}</button
      >
    </div>
  </form>
</Modal>

<style>
  textarea {
    box-sizing: border-box;
    width: 100%;
    max-height: 60vh;
    resize: vertical;
    padding: 8px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 13px;
    line-height: 1.5;
    white-space: pre;
    overflow: auto;
  }
  p {
    margin-top: 8px;
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.4;
  }
</style>
