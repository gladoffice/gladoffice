<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The AI option of Content-aware fill and the Spot healing brush (docs/spec/image-editor.md,
     Tools › Content-aware fill, AI mode): off by default; one choice for both tools; absent from a build without the model. -->
<script lang="ts">
  import { aiFillShipped } from '@gladoffice/cutout/folder'
  import { filesInApp } from '@gladoffice/heavy-files/in-app'
  import { fillMode } from '../../fill-mode'
  import { lateText, type LateKey } from '../../late/strings.svelte'

  let { lang = 'en', disabled = false }: { lang?: string; disabled?: boolean } = $props()
  // late strings: English at once, the reader's language when loaded
  const t = (key: LateKey) => lateText(lang, key)
</script>

{#if aiFillShipped()}
  <label title={t(filesInApp() ? 'aiFillHintInApp' : 'aiFillHint')}
    ><input type="checkbox" checked={fillMode.ai} {disabled} onchange={(e) => (fillMode.ai = e.currentTarget.checked)} data-pe-ai-fill />
    {t('aiFill')}</label
  >
{/if}
