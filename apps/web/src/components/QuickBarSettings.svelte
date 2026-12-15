<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Settings › Quick bar, in the desktop app only (docs/spec/desktop.md, The shortcut): the main
  // process keeps and registers the shortcut; this turns it on or off and records a new one.
  import { appCommand } from '@gladoffice/platform'
  import { IS_MAC, platformShortcuts } from '@gladoffice/i18n'
  import { currentLang } from '../i18n/runtime.svelte'
  import { acceleratorOf, macNotation } from '../quickbar/shortcut'
  import { settingsText as s } from '../settings/strings.svelte'

  interface QuickBarSettings {
    shortcut: string | null
    defaultShortcut: string
    /** false: the system refused the shortcut */
    registered: boolean
  }

  let settings = $state<QuickBarSettings>()
  let recording = $state(false)

  $effect(() => {
    void appCommand<QuickBarSettings>('quickbar_settings').then((answer) => (settings = answer))
  })

  async function set(shortcut: string | null): Promise<void> {
    recording = false
    // a setting that could not be stored: the section shows what the app still has
    settings = await appCommand<QuickBarSettings>('quickbar_set_shortcut', { shortcut }).catch(() =>
      appCommand<QuickBarSettings>('quickbar_settings'),
    )
  }

  function record(event: KeyboardEvent): void {
    if (event.key === 'Tab') return
    event.preventDefault()
    // Esc leaves the shortcut as it was; Settings stays open
    event.stopPropagation()
    if (event.key === 'Escape') return void (recording = false)
    const pressed = acceleratorOf(event, IS_MAC)
    if (pressed) void set(pressed)
  }

  const shown = (accelerator: string) => platformShortcuts(macNotation(accelerator), currentLang())
</script>

{#if settings}
  <section class="settings-section quickbar-settings" aria-labelledby="settings-quickbar">
    <h3 id="settings-quickbar">{s('settingsQuickBar')}</h3>
    <p class="settings-note">{s('settingsQuickBarNote')}</p>
    <label class="settings-choice"
      ><input
        type="checkbox"
        id="settings-quickbar-on"
        checked={!!settings.shortcut}
        onchange={(event) =>
          void set(event.currentTarget.checked ? settings!.defaultShortcut : null)}
      />{s('settingsQuickBarOn')}</label
    >
    {#if settings.shortcut}
      <div class="quickbar-shortcut">
        <span id="settings-quickbar-shortcut">{s('settingsQuickBarShortcut')}</span>
        <button
          type="button"
          class="quickbar-keys"
          aria-labelledby="settings-quickbar-shortcut"
          aria-describedby={settings.registered ? undefined : 'settings-quickbar-refused'}
          data-quickbar-shortcut
          onclick={() => (recording = true)}
          onkeydown={(event) => recording && record(event)}
          onblur={() => (recording = false)}
          >{recording ? s('settingsQuickBarPress') : shown(settings.shortcut)}</button
        >
        {#if settings.shortcut !== settings.defaultShortcut}
          <button
            type="button"
            class="quickbar-reset"
            onclick={() => void set(settings!.defaultShortcut)}>{s('settingsQuickBarReset')}</button
          >
        {/if}
      </div>
      {#if !settings.registered}
        <p class="settings-note" id="settings-quickbar-refused" role="alert">
          {s('settingsQuickBarRefused')}
        </p>
      {/if}
    {/if}
  </section>
{/if}

<style>
  /* the dialog's own section rules are scoped to it */
  .quickbar-settings {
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
  .quickbar-shortcut {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 6px 0;
  }
  .quickbar-keys,
  .quickbar-reset {
    padding: 5px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-6);
    background: var(--surface-subtle);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .quickbar-keys {
    min-width: 140px;
    font-variant-numeric: tabular-nums;
  }
</style>
