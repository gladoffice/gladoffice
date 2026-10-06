<script lang="ts">
  import { untrack } from 'svelte'
  import { msg, t } from '../../i18n'
  import { sanitizeMarkup } from '../../io/svg-preserve'
  import type { ForeignNode } from '../../model/types'
  import { SetNodePropsCommand } from '../../store/commands'
  import { useDocumentStore } from '../../store/document'
  import { showToast } from '../../store/toasts'
  import { measureMarkupBBox } from '../../utils/svg-measure'

  let { node }: { node: ForeignNode } = $props()

  // The parent remounts this section whenever the stored markup changes.
  let markup = $state(untrack(() => node.markup))
  let invalid = $state(false)

  /** Parse errors never reach the document. */
  function apply() {
    const parsed = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`,
      'image/svg+xml',
    )
    if (parsed.querySelector('parsererror')) {
      invalid = true
      return
    }
    invalid = false
    // The markup goes straight onto the canvas, so it is sanitised like an import.
    const safe = sanitizeMarkup(markup)
    if (safe.stripped) {
      markup = safe.markup
      showToast(msg('io.svg.scriptStripped'), 'warning')
    }
    const command = SetNodePropsCommand([node.id], {
      markup: safe.markup,
      bbox: measureMarkupBBox(safe.markup),
    })
    command.label = 'Edit markup'
    useDocumentStore.getState().execute(command)
  }
</script>

<section class="property-section shape-property-section foreign-properties" aria-labelledby="foreign-properties-heading">
  <h2 id="foreign-properties-heading">{t('props.foreign')}</h2>
  <div class="foreign-tag-row">
    <span>{t('props.foreign.tag')}</span>
    <output class="foreign-tag">{node.tag}</output>
  </div>
  <label class="wide-property-field is-stacked foreign-markup-field">
    <span>{t('props.foreign.markup')}</span>
    <textarea rows={8} spellcheck={false} bind:value={markup}></textarea>
  </label>
  {#if invalid}<p class="foreign-markup-error" role="alert">{t('props.foreign.invalidMarkup')}</p>{/if}
  <button class="foreign-apply" type="button" onclick={apply}>{t('props.foreign.apply')}</button>
</section>
