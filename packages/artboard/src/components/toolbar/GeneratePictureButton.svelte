<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Generate a picture…, into the image element `id` or as a new one
     (docs/spec/generated-pictures.md): hidden until the user's provider makes pictures. -->
<script lang="ts">
  import { inView } from '@gladoffice/ui/in-view'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { errorToast } from '../overlays.svelte'

  let { id, command, look }: { id?: string; command: string; look: string } = $props()

  // the mark loads only where the button shows: without a provider the panel asks for nothing
  let seen = $state(false)

  const generate = () =>
    import('../../media/generate-picture')
      .then((m) => m.generatePicture(id))
      .catch((error: unknown) => errorToast((error as Error).message, error))
</script>

<button
  type="button"
  data-generate-picture
  data-command={command}
  class="gladoffice-ai gladoffice-ai-pictures {look}"
  onclick={generate}
  {@attach inView(() => (seen = true))}
  >{t('Generate a picture')}…{#if seen}{#await loadAiMark() then { default: AiMark }}<AiMark
        lang={locale.current}
      />{:catch}<!-- no mark -->{/await}{/if}</button
>
