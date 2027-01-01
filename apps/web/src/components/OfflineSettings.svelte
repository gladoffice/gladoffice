<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Settings › Offline use, in the desktop app only (docs/spec/desktop.md, Offline mode): the
  // main process keeps our sites' files; this shows the two downloads and the no-network switch.
  import { appCommand, onOfflineStatus } from '@gladoffice/platform'
  import { htmlLang } from '@gladoffice/i18n'
  import { currentLang } from '../i18n/runtime.svelte'
  import { formatBytes } from '../file-kind'
  import { settingsText as s } from '../settings/strings.svelte'

  type Tier = 'essentials' | 'everything'
  interface Status {
    essentials: { bytes: number; kept: number }
    everything: { bytes: number; kept: number }
    noNetwork: boolean
    running: Tier | null
    received: number
    missing: number
    failed: number
  }

  const TIERS = ['essentials', 'everything'] as const
  const LABELS = {
    essentials: 'settingsOfflineEssentials',
    everything: 'settingsOfflineEverything',
  } as const

  let status = $state<Status>()
  let stopped = $state('')
  const size = (bytes: number) => formatBytes(bytes, htmlLang(currentLang()))

  const progress = ({ received, missing }: Status) =>
    s('settingsOfflineProgress', { received: size(received), missing: size(missing) })
  const keptOf = ({ kept, bytes }: Status[Tier]) =>
    s('settingsOfflineSize', { kept: size(kept), size: size(bytes) })
  /** what a screen reader hears: where a download begins and ends, not each file */
  let said = $state('')
  function show(next: Status) {
    const before = status?.running ?? null
    if (next.running !== before)
      said = next.running ? progress(next) : before ? keptOf(next[before]) : ''
    status = next
  }

  $effect(() => {
    void appCommand<Status>('offline_status').then(show)
    return onOfflineStatus((answer) => show(answer as Status))
  })

  async function download(tier: Tier): Promise<void> {
    stopped = ''
    await appCommand('offline_download', { tier }).catch((error: unknown) => {
      // the main process answers codes, never words for the user
      const code = error instanceof Error ? error.message : String(error)
      const space = /^no-space:(\d+)$/.exec(code)
      stopped = space
        ? s('settingsOfflineNoSpace', { size: size(Number(space[1])) })
        : s('settingsOfflineStopped')
    })
  }
</script>

{#if status}
  <section class="settings-section offline-settings" aria-labelledby="settings-offline">
    <h3 id="settings-offline">{s('settingsOffline')}</h3>
    <p class="settings-note">{s('settingsOfflineNote')}</p>
    {#each TIERS as tier (tier)}
      <div class="offline-tier" data-tier={tier}>
        <span>{s(LABELS[tier])}<br /><small>{keptOf(status[tier])}</small></span>
        <button
          type="button"
          class="quiet-button"
          disabled={!!status.running || status.noNetwork || status[tier].kept >= status[tier].bytes}
          onclick={() => void download(tier)}>{s('settingsOfflineDownload')}</button
        >
      </div>
    {/each}
    <p class="visually-hidden" role="status">{said}</p>
    {#if status.running}
      <div class="offline-progress">
        <progress max={status.missing} value={status.received} aria-labelledby="settings-offline"
        ></progress>
        <span>{progress(status)}</span>
        <button type="button" class="quiet-button" onclick={() => void appCommand('offline_pause')}
          >{s('settingsOfflinePause')}</button
        >
      </div>
    {/if}
    {#if status.failed}
      <p class="settings-note" role="alert">{s('settingsOfflineFailed', { n: status.failed })}</p>
    {/if}
    {#if stopped}
      <p class="settings-note" role="alert">{stopped}</p>
    {/if}
    {#if status.everything.kept}
      <button
        type="button"
        class="quiet-button"
        id="settings-offline-remove"
        onclick={() => void appCommand('offline_remove')}>{s('settingsOfflineRemove')}</button
      >
    {/if}
    {#await Promise.all( [import('@gladoffice/cutout/LargerModel.svelte'), import('@gladoffice/cutout/larger')] ) then [{ default: LargerModel }, { LARGER_MODELS }]}
      {#each Object.keys(LARGER_MODELS) as id (id)}
        <LargerModel id={id as keyof typeof LARGER_MODELS} lang={currentLang} manage />
      {/each}
    {/await}
    <label class="settings-choice"
      ><input
        type="checkbox"
        id="settings-offline-no-network"
        checked={status.noNetwork}
        onchange={(event) =>
          void appCommand('offline_set_no_network', { on: event.currentTarget.checked })}
      />{s('settingsOfflineNoNetwork')}</label
    >
    <p class="settings-note">{s('settingsOfflineNoNetworkNote')}</p>
  </section>
{/if}

<style>
  /* the dialog's own section rules are scoped to it */
  .offline-settings {
    margin-top: 18px;
    padding-top: 14px;
    border-top: 1px solid var(--border-subtle);
    font-size: 13px;
    color: var(--text-secondary);
  }
  h3 {
    margin: 0 0 6px;
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }
  .settings-note {
    margin: 4px 0;
    font-size: 12px;
    color: var(--text-muted);
  }
  .settings-choice {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    cursor: pointer;
  }
  .settings-choice input {
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .offline-tier,
  .offline-progress {
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    margin: 8px 0;
  }
  .offline-tier small {
    color: var(--text-muted);
  }
  .offline-progress progress {
    flex: 1;
  }
  .offline-settings button {
    cursor: pointer;
  }
</style>
