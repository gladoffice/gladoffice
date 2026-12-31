<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { getEditor } from '../../store/editor.svelte'
  import { msg } from '../../i18n'
  import '../../i18n/en-late'
  import { sanitizeMarkup } from '../../io/svg-preserve'
  import { linkedInMarkup } from '../../io/svg-serialization'
  import type { ForeignNode } from '../../model/types'
  import { forAll, SetNodePropsCommand } from '../../store/commands'
  import { measureMarkupBBox } from '../../utils/svg-measure'
  const editor = getEditor()
  const { t } = editor

  let { node }: { node: ForeignNode } = $props()

  // the draft, until the stored markup changes
  const stored = $derived(node.markup)
  let markup = $derived(stored)
  let invalid = $derived.by(() => {
    void stored
    return false
  })

  /** Parse errors never reach the document. */
  function apply() {
    const parsed = new DOMParser().parseFromString(
      trustedHtml(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`),
      'image/svg+xml',
    )
    if (parsed.querySelector('parsererror')) {
      invalid = true
      return
    }
    invalid = false
    // The markup goes straight onto the canvas, so it is sanitised like an import.
    const safe = sanitizeMarkup(markup)
    if (safe.stripped[0]) {
      markup = safe.markup
      editor.showToast(msg(safe.stripped[0]))
    }
    const count = linkedInMarkup(safe.markup)
    if (count > linkedInMarkup(stored)) editor.showToast(msg('io.svg.linkedPictures', { count }))
    const command = SetNodePropsCommand(
      [node.id],
      forAll({ markup: safe.markup, bbox: measureMarkupBBox(safe.markup) }),
    )
    command.label = 'Edit markup'
    editor.document.execute(command)
  }
</script>

<section
  class="property-section shape-property-section foreign-properties"
  aria-labelledby="foreign-properties-heading"
>
  <h2 id="foreign-properties-heading">{t('props.foreign')}</h2>
  <div class="foreign-tag-row">
    <span>{t('props.foreign.tag')}</span>
    <output class="foreign-tag">{node.tag}</output>
  </div>
  <label class="wide-property-field is-stacked foreign-markup-field">
    <span>{t('props.foreign.markup')}</span>
    <textarea rows={8} spellcheck={false} bind:value={markup}></textarea>
  </label>
  {#if invalid}<p class="foreign-markup-error" role="alert">
      {t('props.foreign.invalidMarkup')}
    </p>{/if}
  <button class="foreign-apply" type="button" onclick={apply}>{t('props.foreign.apply')}</button>
</section>
