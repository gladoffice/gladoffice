<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Settings › Video export (docs/spec/desktop.md, OpenH264 from Cisco): the Linux desktop
     app's opt-in switch for Cisco's OpenH264. Its label is Cisco's required text, never
     translated; on asks first, then downloads the codec from Cisco; off deletes it. Shown only where the app
     offers it. -->
<script lang="ts">
  import {
    OPENH264_CREDIT,
    desktopOpenH264,
    type OpenH264Status,
  } from '@gladoffice/platform/desktop-openh264'
  import { currentLang } from '../i18n/runtime.svelte'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { askConfirm } from '../lib/dialogs.svelte'
  import { settingsText as s } from '../settings/strings.svelte'
  import { appSitePath } from '../site-links'

  const host = desktopOpenH264()
  let status = $state<OpenH264Status | null>(null)
  let busy = $state(false)
  /** what Try again repeats: the action that failed (a turning off is retried as one) */
  let failed: (() => Promise<OpenH264Status>) | null = null

  async function run(work: () => Promise<OpenH264Status>): Promise<void> {
    busy = true
    try {
      status = await work()
      failed = null
    } catch (error) {
      failed = work
      status = status && { ...status, ready: false, error: String(error) }
    } finally {
      busy = false
    }
  }

  $effect(() => {
    if (!host) return
    void host.status().then((first) => {
      status = first
      // on, but the pinned file is not on disk (an app update pinned a newer one): the
      // switch is the user's consent, so it downloads, as a refresh that never gives consent
      if (first.available && first.on && !first.ready && !first.error) void run(host.refresh)
    })
  })

  async function toggle(input: HTMLInputElement): Promise<void> {
    if (!host) return
    if (!input.checked) return run(host.disable)
    // turning it on asks first; Cancel leaves it off and nothing is requested (owner, 2026-12-03)
    const download = await askConfirm({
      title: s('settingsOpenH264ConfirmTitle'),
      message: s('settingsOpenH264ConfirmText'),
      confirm: s('settingsOpenH264Download'),
    })
    if (download) return run(host.enable)
    input.checked = false
  }
</script>

{#if host && status?.available}
  <section class="settings-section" aria-labelledby="settings-video">
    <h3 id="settings-video">{s('settingsVideoExport')}</h3>
    <label class="settings-choice"
      ><input
        type="checkbox"
        id="settings-openh264"
        checked={status.on}
        disabled={busy}
        onchange={(event) => void toggle(event.currentTarget)}
      />{OPENH264_CREDIT}</label
    >
    <p class="settings-note">
      {s('settingsOpenH264Hint')}
      <a
        data-openh264-licence
        href={`${appSitePath('licenses', currentLang())}#openh264`}
        target="_blank"
        rel="noopener noreferrer"
        onclick={(event) => {
          // the webview opens no window of its own: the app opens the page in the browser
          if (!plainClick(event)) return
          event.preventDefault()
          void host?.licence(appSitePath('licenses', currentLang())).catch(() => undefined)
        }}>{s('settingsOpenH264Licence')}</a
      >
    </p>
    <!-- an error shows even when the switch could not be turned on at all -->
    {#if status.on || busy || status.error}
      <p class="settings-note" data-openh264-status aria-live="polite">
        {#if busy}
          {s('settingsOpenH264Downloading')}
        {:else if status.ready}
          {s('settingsOpenH264Ready', { version: status.version })}
        {:else if status.error}
          {s('settingsOpenH264Failed', { reason: status.error })}
          <button
            type="button"
            class="quiet-button settings-retry"
            data-openh264-retry
            onclick={() => void run(failed ?? host.enable)}>{s('settingsOpenH264Retry')}</button
          >
        {/if}
      </p>
    {/if}
  </section>
{/if}

<style>
  .settings-section {
    margin-top: 18px;
    padding-top: 14px;
    border-top: 1px solid var(--border-subtle);
  }
  h3 {
    margin: 0 0 6px;
    padding: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .settings-choice {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    font-size: 13px;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .settings-choice input {
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  :global(.shell-dialog) p.settings-note {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--text-muted);
  }
  .settings-retry {
    margin-left: 6px;
    padding: 3px 10px;
    font-size: 12px;
  }
</style>
