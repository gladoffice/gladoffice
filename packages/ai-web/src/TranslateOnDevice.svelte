<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Translate document on the device (docs/spec/translate-offline.md): the language it is written
     in, and what the models of the pair ask for first. -->
<script lang="ts" module>
  import type { Availability } from '@gladoffice/translate'

  /**
   * `choose`: a language is still to be chosen; `noRoute`: no model goes between the two;
   * `failed`: the list of models did not come
   */
  export type OnDevice = Availability | { state: 'choose' | 'noRoute' | 'failed' }
</script>

<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { routeOf } from '@gladoffice/translate'
  import { offlineTranslator } from '@gladoffice/translate/client'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { translateDocumentEnglish } from './translate-document-strings'

  let {
    id,
    t,
    languages,
    to,
    disabled,
    from = $bindable(),
    found = $bindable(),
  }: {
    id: string
    t: (key: keyof typeof translateDocumentEnglish, params?: Record<string, number>) => string
    languages: { value: string; label: string; lang: string }[]
    /** '' while none is chosen that the device has */
    to: string
    disabled: boolean
    from: string
    /** null while it is looked up */
    found: OnDevice | null
  } = $props()

  const chosen = $derived(!!to && languages.some(({ value }) => value === from))
  $effect(() => {
    const route = chosen ? routeOf(from as Lang, to as Lang) : null
    let current = true
    found = route ? null : { state: chosen ? 'noRoute' : 'choose' }
    if (route)
      offlineTranslator
        .availability(route)
        .catch(() => ({ state: 'failed' as const }))
        .then((answer) => {
          if (current) found = answer
        })
    return () => (current = false)
  })
</script>

<label for="{id}-from">{t('from')}</label>
<Select
  id="{id}-from"
  data-translate-from
  {disabled}
  options={languages}
  aria-describedby="{id}-device"
  bind:value={from}
/>
<p class="hint" id="{id}-device" data-translate-device={found?.state}>
  {#if found?.state === 'choose' || found?.state === 'noRoute' || found?.state === 'missing'}
    {t(found.state)}
  {:else}
    {t('deviceHint')}
    {#if found?.state === 'download'}
      {t('downloadFirst', { size: Math.ceil(found.bytes / 1e6) })}
    {/if}
  {/if}
</p>

<style>
  label {
    margin-top: 8px;
    font-weight: 500;
  }
  .hint {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
</style>
