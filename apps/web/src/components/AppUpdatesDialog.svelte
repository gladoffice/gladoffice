<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Updates and storage (docs/spec/desktop.md, Updates and storage): the desktop app's
  // place of the Install dialog. The version, a check for updates, the update setting,
  // Storage as in the Install dialog but measured and cleared by the app, and how to
  // uninstall this package. Loaded only when first opened.
  import { appCommand } from '@gladoffice/platform'
  import { showModalWhen } from '@gladoffice/ui/show-modal'
  import { htmlLang } from '@gladoffice/i18n'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { install, installClosed } from '../lib/install.svelte'
  import {
    checkForUpdates,
    runUpdateCommand,
    setUpdateMode,
    systemManaged,
    UPDATE_MODES,
    updateInfo,
    updateLine,
    watchUpdates,
    type UpdateInfo,
    type UpdateMode,
    type UpdatePackage,
  } from '../lib/desktop-updates'
  import { clearAllData } from '../lib/offline-files'
  import StorageSection, { type StorageStore } from './StorageSection.svelte'

  let dialog = $state<HTMLDialogElement>()
  let info = $state<UpdateInfo>()
  const line = $derived(info && updateLine(info.status, info.package))
  const working = $derived(
    info?.status.state === 'checking' || info?.status.state === 'downloading',
  )

  $effect(() => {
    if (showModalWhen(dialog, install.open, { close: true }))
      void updateInfo().then((answer) => (info = answer))
  })
  watchUpdates((status) => {
    if (info) info.status = status
  })

  async function check(): Promise<void> {
    if (!info) return
    info.status = { state: 'checking' }
    info.status = await checkForUpdates().catch(() => ({ state: 'failed' }) as const)
  }

  async function run(command: 'updates_install' | 'updates_open_download'): Promise<void> {
    const status = await runUpdateCommand(command).catch(() => undefined)
    if (status && info) info.status = status
  }

  function choose(mode: UpdateMode): void {
    if (!info) return
    info.mode = mode
    void setUpdateMode(mode)
  }

  /** the app's own folders (docs/spec/desktop.md, Updates and storage) */
  const storage: StorageStore = {
    async measure() {
      const usage = await appCommand<{ used: number; cached: number }>('app_storage')
      return { used: usage.used, downloads: usage.cached }
    },
    async clearDownloads() {
      const before = (await appCommand<{ cached: number }>('app_storage')).cached
      await appCommand('clear_web_cache')
      const after = (await appCommand<{ cached: number }>('app_storage')).cached
      const freed = Math.max(0, before - after)
      const size = new Intl.NumberFormat(htmlLang(currentLang()), {
        style: 'unit',
        unit: 'megabyte',
        unitDisplay: 'short',
        maximumFractionDigits: 0,
      }).format(Math.round(freed / (1024 * 1024)))
      return t('installClearedOffline', { size })
    },
    async clearAll() {
      // the AI key first, through the one keychain queue: a save still in flight cannot
      // write it back after the app's own clearing, and a key that stays is said (ai.md)
      const { forgetConfiguration } = await import('@gladoffice/ai-web/settings')
      const forgot = await forgetConfiguration()
      // the desktop's own words: the key is in the system keychain, not in site data
      if (forgot.warning) throw new Error(t('appClearAllKeyRemains'))
      await clearAllData()
      await appCommand('clear_app_data')
      location.replace(new URL(import.meta.env.BASE_URL, location.href).href)
    },
    downloadsLabel: (size) =>
      size ? t('appStorageClearCachedWithSize', { size }) : t('appStorageClearCached'),
  }

  const PACKAGE = { deb: '.deb', rpm: '.rpm', flatpak: 'Flatpak' } as const
  const REMOVE = {
    deb: 'sudo apt remove gladoffice',
    rpm: 'sudo dnf remove gladoffice',
    flatpak: 'flatpak uninstall com.gladoffice.GladOffice',
  } as const
  /** the kinds with uninstall steps of their own; a build of unknown kind shows the released ones */
  type Uninstalled = Exclude<UpdatePackage, 'other'>
  const UNINSTALL: Record<Exclude<Uninstalled, keyof typeof REMOVE>, string> = {
    nsis: 'appUninstall_nsis',
    // the Store's package uninstalls where the installer's does
    store: 'appUninstall_nsis',
    appimage: 'appUninstall_appimage',
    dmg: 'appUninstall_dmg',
  }
  const uninstallSteps = (pkg: UpdatePackage) =>
    pkg === 'other' ? (['nsis', 'deb', 'appimage', 'dmg'] as const) : ([pkg] as const)
  /** the text around the command, which is shown as code */
  const around = (pkg: keyof typeof REMOVE) =>
    t('appUninstall_command', { package: PACKAGE[pkg], command: '\u0000' }).split('\u0000')
</script>

<dialog
  id="app-updates-dialog"
  class="shell-dialog gladoffice-dialog install-dialog"
  aria-labelledby="app-updates-title"
  bind:this={dialog}
  onclose={installClosed}
>
  <div class="gladoffice-dialog-header">
    <h2 id="app-updates-title" class="gladoffice-dialog-title">{t('appUpdatesStorage')}</h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  <div class="shell-dialog-body">
    {#if info}
      <p class="app-version" id="app-updates-version">
        <bdi dir="ltr">GladOffice {info.version}</bdi>
      </p>
      <div class="app-updates-check">
        <button
          class="quiet-button"
          id="app-updates-check"
          disabled={working}
          aria-busy={working}
          onclick={() => void check()}>{t('appUpdatesCheck')}</button
        >
        {#if line}
          <p id="app-updates-status" aria-live="polite">
            {t(line.key, { version: line.version ?? '' })}
          </p>
          {#if line.button}
            {@const button = line.button}
            <button
              class="primary-button"
              id="app-updates-action"
              onclick={() => void run(button.command)}>{t(button.key)}</button
            >
          {/if}
        {/if}
      </div>
      {#if info.package === 'store'}
        <!-- the Microsoft Store updates its package (docs/spec/desktop.md) -->
        <p class="app-updates-note" id="app-updates-store">{t('appUpdatesStore')}</p>
      {:else if info.package === 'flatpak'}
        <p class="app-updates-note" id="app-updates-flatpak">
          {t('appUpdatesPackageSystem', { package: PACKAGE.flatpak })}
        </p>
      {:else}
        <fieldset class="app-updates-mode" id="app-updates-mode">
          <legend>{t('appUpdatesSetting')}</legend>
          {#each UPDATE_MODES as mode (mode)}
            <label>
              <input
                type="radio"
                name="app-updates-mode"
                value={mode}
                checked={info.mode === mode}
                onchange={() => choose(mode)}
              />
              {t(`appUpdatesMode_${mode}`)}
            </label>
          {/each}
          {#if info.package === 'deb' || info.package === 'rpm'}
            <p class="app-updates-note" id="app-updates-{info.package}">
              {t(systemManaged(info) ? 'appUpdatesPackageSystem' : 'appUpdatesPackageManual', {
                package: PACKAGE[info.package],
              })}
            </p>
          {:else if info.package === 'dmg'}
            <p class="app-updates-note" id="app-updates-dmg">{t('appUpdatesDmgManual')}</p>
          {/if}
        </fieldset>
      {/if}
      <StorageSection store={storage} open={install.open}>
        <details class="app-uninstall" id="app-uninstall">
          <summary>{t('installUninstall')}</summary>
          <ul>
            {#each uninstallSteps(info.package) as step (step)}
              <li data-step={step}>
                {#if step === 'deb' || step === 'rpm' || step === 'flatpak'}
                  {around(step)[0]}<code>{REMOVE[step]}</code>{around(step)[1]}
                {:else}
                  {t(UNINSTALL[step] as 'appUninstall_nsis')}
                {/if}
              </li>
            {/each}
          </ul>
        </details>
      </StorageSection>
    {/if}
  </div>
</dialog>

<style>
  .app-version {
    margin: 0;
    font-weight: 600;
  }
  .app-updates-check {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
    align-items: center;
    margin-top: 12px;
  }
  .app-updates-check p {
    margin: 0;
    color: var(--text-secondary);
  }
  .app-updates-check :is(.quiet-button, .primary-button) {
    padding: 7px 12px;
    font-size: 13px;
    cursor: pointer;
  }
  .app-updates-mode {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 16px 0 0;
    padding: 0;
    border: 0;
  }
  .app-updates-mode legend {
    margin-bottom: 6px;
    padding: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }
  .app-updates-mode label {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 13px;
    color: var(--text);
    cursor: pointer;
  }
  .app-updates-mode input {
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .shell-dialog p.app-updates-note {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--text-muted);
  }
  .app-uninstall {
    margin-top: 12px;
  }
  .app-uninstall summary {
    cursor: pointer;
  }
  .app-uninstall code {
    font-size: 12px;
  }
</style>
