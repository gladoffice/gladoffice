<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { shownName, t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'

  /** Slide Master view's own strip: what is being edited, and the way back. */
  const name = $derived(shownName(editor.doc.pages[editor.pageIndex]?.name ?? ''))
</script>

<div
  data-master-view
  class="flex h-9 shrink-0 items-center gap-3 border-b border-ink-100 bg-brand-50 px-3 text-xs"
>
  <span class="font-semibold text-brand-700">{t('Slide Master')}</span>
  <span class="min-w-0 truncate text-ink-600">{name}</span>
  <span class="hidden text-ink-400 sm:inline"
    >{t('Changes reach the slides when you close the view.')}</span
  >
  <button
    type="button"
    data-close-master-view
    onclick={() => editor.closeMasterView()}
    class="ms-auto flex items-center gap-1.5 rounded-lg bg-brand-600 px-2.5 py-1 font-semibold text-on-brand hover:bg-brand-700"
  >
    <Icon icon={X} size={13} />
    {t('Close Master View')}
  </button>
</div>
