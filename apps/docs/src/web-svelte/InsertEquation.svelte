<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { isComposing } from '@gladoffice/ui/composing'
  import { latexErrorText } from '@gladoffice/ui/svelte/latex-error'
  import { untrack } from 'svelte'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    editedEquationBlockJson,
    editedInlineEquationAttrs,
  } from '@gladoffice/docs-core/editor/equation'
  import { createInsertSession, type InsertDialogProps } from '../renderer/insert-session.svelte'
  import {
    equationPreview,
    insertEquationFromLatex,
    insertInlineEquationFromLatex,
    type MathEditTarget,
  } from '../renderer/insert-equation'
  import Dialog from './Dialog.svelte'
  let {
    editor,
    lang,
    onClose,
    canEdit = true,
    documentKey,
    returnFocus,
    editTarget,
  }: InsertDialogProps & { editTarget?: MathEditTarget } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
  const session = createInsertSession(
    () => editor,
    () => canEdit,
    () => documentKey,
  )
  const original = untrack(() => editTarget)
  let latex = $state(original?.latex ?? '')
  let inline = $state(original?.kind === 'inline')
  const preview = $derived(equationPreview(latex))
  const supported = $derived(
    !!session.target.schema.nodes[inline ? 'docInlineMath' : 'docProtected'],
  )
  const canInsert = $derived(
    session.writable && supported && preview !== null && 'mathml' in preview,
  )
  function insert() {
    if (!session.valid() || !supported || !preview || !('mathml' in preview)) return
    const target = session.target
    if (original) {
      const node = target.state.doc.nodeAt(original.pos)
      if (original.kind === 'inline' && node?.type.name === 'docInlineMath') {
        target.view.dispatch(
          target.state.tr.setNodeMarkup(
            original.pos,
            undefined,
            editedInlineEquationAttrs(node.attrs, latex),
          ),
        )
      } else if (
        original.kind === 'block' &&
        node?.type.name === 'docProtected' &&
        node.attrs.formulaDisplay
      ) {
        target.view.dispatch(
          target.state.tr.replaceWith(
            original.pos,
            original.pos + node.nodeSize,
            target.schema.nodeFromJSON(editedEquationBlockJson(node.attrs, latex, original.index)),
          ),
        )
      } else return
    } else if (inline) insertInlineEquationFromLatex(target, latex)
    else insertEquationFromLatex(target, latex)
    onClose()
  }
</script>

<Dialog {lang} label={t('appInsertEquation')} class="equation-modal" {onClose} {returnFocus}>
  <label
    >LaTeX<input
      bind:value={latex}
      placeholder={t('appLatexPlaceholder')}
      onkeydown={(event) => {
        if (event.key === 'Enter' && !isComposing(event)) {
          event.preventDefault()
          insert()
        }
      }}
    /></label
  >
  <div class="equation-preview" role="status">
    {#if preview === null}<span class="equation-preview-hint">{t('appLatexPreviewHint')}</span>
    {:else if 'error' in preview}<span class="equation-preview-error"
        >{latexErrorText(preview.error, latex, lang)}</span
      >
    {:else}<span>{@html trustedHtml(preview.mathml)}</span>{/if}
  </div>
  {#if !original}<label class="equation-inline-toggle"
      ><input type="checkbox" bind:checked={inline} />{t('appInlineEquationToggle')}</label
    >{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('appCancel')}</button><button
      class="gladoffice-dialog-primary"
      disabled={!canInsert}
      onclick={insert}>{t(original ? 'appUpdate' : 'appInsert')}</button
    >
  </div>
</Dialog>
