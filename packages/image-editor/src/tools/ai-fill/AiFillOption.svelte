<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The AI option of Content-aware fill and the Spot healing brush (docs/spec/image-editor.md,
     Tools › Content-aware fill, AI mode): off by default; one choice for both tools; absent from a build without the model. -->
<script lang="ts">
  import { uiLang } from '@gladoffice/i18n/lazy-strings'
  import { aiFillShipped } from '@gladoffice/cutout/folder'
  import { filesInApp } from '@gladoffice/heavy-files/in-app'
  import { fillMode } from '../../fill-mode'
  import { aiFillEn, aiFillStringsFor, aiFillText, type AiFillKey } from './strings'

  let { lang = 'en', disabled = false }: { lang?: string; disabled?: boolean } = $props()
  // its own strings: English at once, the reader's language when loaded
  let own = $state(aiFillEn)
  $effect(() => {
    void aiFillStringsFor(lang).then((strings) => (own = strings))
  })
  const t = (key: AiFillKey) => aiFillText(own, uiLang(lang), key)
</script>

{#if aiFillShipped()}
  <label title={t(filesInApp() ? 'aiFillHintInApp' : 'aiFillHint')}
    ><input type="checkbox" checked={fillMode.ai} {disabled} onchange={(e) => (fillMode.ai = e.currentTarget.checked)} data-pe-ai-fill />
    {t('aiFill')}</label
  >
{/if}
