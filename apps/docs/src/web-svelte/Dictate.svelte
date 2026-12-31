<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Mic } from 'lucide'
  import { dictation } from '../renderer/dictation.svelte'

  let {
    lang,
    canEdit,
    target,
    onAlert,
    onError,
  }: {
    lang: Lang
    canEdit: boolean
    target: () => Editor
    onAlert?: (message: string) => void
    onError?: (error: unknown) => void
  } = $props()
  // the ribbon's tab may change while the dictation goes on, so it takes the functions along
  function press(event: MouseEvent & { currentTarget: HTMLElement }) {
    if (dictation.on) dictation.stop()
    else void dictation.start({ lang, target, onAlert, onError }, event.currentTarget)
  }
</script>

<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    <button
      class="rb-big"
      class:active={dictation.on}
      aria-pressed={dictation.on}
      disabled={!canEdit}
      data-tip={translate(lang, 'ribbonDictateTip')}
      data-command="home.dictate"
      aria-label={translate(lang, 'ribbonDictate')}
      onclick={press}
    >
      <span class="rb-big-icon"><Icon icon={Mic} size={20} /></span><span
        >{translate(lang, 'ribbonDictate')}</span
      >
    </button>
  </div>
  <div class="ribbon-group-label">{translate(lang, 'ribbonGroupVoice')}</div>
</div>
