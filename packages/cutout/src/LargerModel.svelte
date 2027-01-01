<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
  import { en, stringsFor, text, uiLang, type Key, type Strings } from './i18n'
  import { downloadLarger, LARGER_MODELS, largerState, removeLarger } from './larger'
  import type { LargerId, LargerState } from './larger'

  /**
   * A larger model's line (docs/spec/desktop.md, Larger AI models): in its tool, the offer with its
   * size until it is downloaded or put off; in Settings (`manage`), its name with Download or
   * Remove. Nothing where there is nothing to offer.
   */
  let {
    id,
    lang,
    manage = false,
    onReady,
  }: { id: LargerId; lang: () => string; manage?: boolean; onReady?: () => void } = $props()

  const code = $derived(uiLang(lang()))
  let strings = $state.raw<Strings>(en)
  $effect(() => void stringsFor(code).then((loaded) => (strings = loaded)))
  const t = (key: Key, params?: Record<string, string | number>) => text(strings, code, key, params)

  const laterKey = $derived(`gladoffice.larger-model.${id}`)
  let model = $state.raw<LargerState>({ state: 'none', bytes: 0 })
  let later = $state(false)
  let percent = $state<number | null>(null)
  let failed = $state(false)
  /** the end alone is announced: each percent would never stop */
  let said = $state('')
  let job: AbortController | undefined

  const look = async () => (model = await largerState(id))
  $effect(() => {
    later = readLocalPref(laterKey) === 'later'
    void look()
    return () => job?.abort()
  })

  const size = $derived(
    new Intl.NumberFormat(code, { style: 'unit', unit: 'megabyte' }).format(
      Math.ceil(model.bytes / 1e6),
    ),
  )
  const label = $derived(
    manage
      ? t('largerName', { tool: t(LARGER_MODELS[id].name), size })
      : t('largerOffer', { size }),
  )

  async function download() {
    const { signal } = (job = new AbortController())
    failed = false
    said = ''
    percent = 0
    await downloadLarger(id, (n, total) => (percent = Math.floor((n / total) * 100)), signal).then(
      () => {
        said = t('downloading', { percent: 100 })
        onReady?.()
      },
      () => (failed = !signal.aborted),
    )
    percent = null
    await look()
  }
</script>

<p class="said" role="status">{said}</p>
{#if manage ? model.state !== 'none' : model.state === 'offer' && !later}
  <div class="larger" data-larger-model={id}>
    <p>{label}</p>
    {#if percent !== null}
      <progress max="100" value={percent} aria-label={label}></progress>
      <p>{t('downloading', { percent })}</p>
      <button type="button" onclick={() => job?.abort()}>{t('cancel')}</button>
    {:else if model.state === 'offer'}
      {#if failed}<p role="alert">{t('upscaleDownloadFailed')}</p>{/if}
      <button type="button" data-larger-download onclick={download}
        >{t(failed ? 'retry' : 'largerDownload')}</button
      >
      {#if !manage}
        <button
          type="button"
          onclick={() => {
            writeLocalPref(laterKey, 'later')
            later = true
          }}>{t('largerLater')}</button
        >
      {/if}
    {:else}
      <button
        type="button"
        data-larger-remove
        onclick={() => {
          said = ''
          void removeLarger(id).then(look)
        }}>{t('largerRemove')}</button
      >
    {/if}
  </div>
{/if}

<style>
  .said {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .larger {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    margin: 8px 0;
  }
  p {
    margin: 0;
    color: var(--color-text-secondary);
  }
  button {
    font: inherit;
    padding: 5px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-6, 6px);
    background: var(--surface);
    color: var(--color-text-primary);
    cursor: pointer;
  }
</style>
