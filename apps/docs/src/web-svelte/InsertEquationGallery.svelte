<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { createInsertSession } from '../renderer/insert-session.svelte'
  import {
    BUILTIN_EQUATIONS,
    equationPreview,
    insertEquationFromLatex,
  } from '../renderer/insert-equation'
  let {
    editor,
    lang,
    onPick,
    onCustom,
    canEdit = true,
    documentKey,
    isCurrent = () => true,
  }: {
    editor: Editor
    lang: Lang
    onPick: () => void
    onCustom: () => void
    canEdit?: boolean
    documentKey?: unknown
    isCurrent?: () => boolean
  } = $props()
  const session = createInsertSession(
    () => editor,
    () => canEdit && isCurrent() && !!editor.schema.nodes.docProtected,
    () => documentKey,
  )
</script>

<div data-rb-panel="" class="equation-gallery">
  {#each BUILTIN_EQUATIONS as equation (equation.nameKey)}
    {@const preview = equationPreview(equation.latex)}
    <button
      class="equation-gallery-item"
      disabled={!session.writable}
      data-tip={translate(lang, equation.nameKey)}
      onclick={() => {
        if (session.valid()) {
          insertEquationFromLatex(session.target, equation.latex)
          onPick()
        }
      }}
    >
      <span class="equation-gallery-name">{translate(lang, equation.nameKey)}</span>
      {#if preview && 'mathml' in preview}<span class="equation-gallery-preview"
          >{@html trustedHtml(preview.mathml)}</span
        >{/if}
    </button>
  {/each}
  <button
    class="equation-gallery-custom"
    disabled={!session.writable}
    onclick={() => {
      if (session.valid()) onCustom()
    }}>{translate(lang, 'appInsertNewEquation')}</button
  >
</div>
