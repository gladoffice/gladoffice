<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Install GladOffice (docs/spec/shell.md, Install): the desktop app and the web app,
  // full or light, side by side; the browser's own prompt where it offers one, else the
  // reader's install steps. Loaded only when first opened.
  import { htmlLang } from '@gladoffice/i18n'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { detectPlatform, guideFor, guideOrder } from '../install'
  import {
    desktopLinks,
    desktopOrder,
    FEATURE_ROWS,
    planSizes,
    roundedMegabytes,
    shownColumns,
    type Column,
    type DesktopSystem,
    type OfflineMode,
  } from '../install-offer'
  import { install, promptInstall } from '../lib/install.svelte'
  import { clearAllData, clearOfflineDownloads, offlineDownloadsSize } from '../lib/offline-files'
  import { hasUnsavedWork } from '../lib/workspace.svelte'
  import {
    cancelFullDownload,
    chooseOfflineMode,
    loadPlan,
    notNow,
    offline,
    startFullDownload,
  } from '../lib/offline-mode.svelte'
  import { meteredHere } from '../prefetch'

  let dialog = $state<HTMLDialogElement>()
  const detected = detectPlatform(navigator)
  const [mine, ...others] = guideOrder(guideFor(detected))
  const systems = desktopOrder(detected.system)
  const columns = shownColumns()
  const webColumns = ['full', 'light'] as const
  const systemName: Record<DesktopSystem, string> = {
    linux: 'Linux',
    windows: 'Windows',
    macos: 'macOS',
  }
  /** the install steps, shown when a button finds no install prompt */
  let showSteps = $state(false)
  /** full was pressed on a metered connection, before the browser's prompt */
  let askBeforeInstall = $state(false)
  let steps = $state<HTMLElement>()

  $effect(() => {
    if (install.open && dialog && !dialog.open) {
      dialog.showModal()
      void loadPlan()
      void measureStorage()
    }
  })

  /** Storage (docs/spec/shell.md, Install › Storage) */
  let storageUsed = $state<number>()
  let downloadsBytes = $state(0)
  let cleared = $state<string>()
  let confirmClearAll = $state(false)
  const uninstallSteps = ['chromium', 'android', 'ios', 'safari', 'desktop'] as const

  async function measureStorage(): Promise<void> {
    downloadsBytes = await offlineDownloadsSize()
    try {
      storageUsed = (await navigator.storage?.estimate())?.usage
    } catch {
      storageUsed = undefined
    }
  }

  async function clearDownloads(): Promise<void> {
    const freed = await clearOfflineDownloads()
    const wasFull = install.installed && offline.mode === 'full'
    if (wasFull) chooseOfflineMode('light')
    const size = megabytes(roundedMegabytes(freed))
    cleared = t(wasFull ? 'installClearedOfflineLight' : 'installClearedOffline', { size })
    await measureStorage()
  }

  async function clearEverything(): Promise<void> {
    if (hasUnsavedWork()) return
    await clearAllData()
    location.replace(new URL(import.meta.env.BASE_URL, location.href).href)
  }

  const sizes = $derived(offline.plan ? planSizes(offline.plan) : undefined)
  const megabytes = (bytes: number) =>
    new Intl.NumberFormat(htmlLang(currentLang()), {
      style: 'unit',
      unit: 'megabyte',
      unitDisplay: 'short',
      maximumFractionDigits: 0,
    }).format(bytes)
  const sizeOf = (mode: OfflineMode) =>
    sizes ? megabytes(roundedMegabytes(sizes[mode])) : undefined
  const exactMegabytes = (bytes: number) => megabytes(Math.round(bytes / (1024 * 1024)))

  async function installAs(mode: OfflineMode, confirmed = false): Promise<void> {
    askBeforeInstall = false
    if (!install.prompt) {
      // Safari, Firefox, iOS, or a Chromium that offered no prompt: the steps; the
      // choice waits for the installed app
      chooseOfflineMode(mode, { start: false })
      showSteps = true
      queueMicrotask(() => steps?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
      return
    }
    if (mode === 'full' && !confirmed && meteredHere()) {
      askBeforeInstall = true
      return
    }
    if (!(await promptInstall())) return
    chooseOfflineMode(mode, { confirm: confirmed })
    if (mode === 'light') dialog?.close()
  }

  /** the table's and the legend's marks (docs/spec/shell.md, Install › Layout) */
  const markIcon = { offline: 'check', onUse: 'cloudCheck' } as const
  const markLabel = (mark: 'offline' | 'onUse') =>
    t(mark === 'offline' ? 'installMarkOffline' : 'installMarkOnUse')
  const columnName = (column: Column) => t(`installColumn_${column}`)
</script>

<dialog
  id="install-dialog"
  class="shell-dialog install-dialog"
  aria-labelledby="install-title"
  bind:this={dialog}
  onclose={() => (install.open = false)}
>
  <div class="ai-dialog-heading">
    <h2 id="install-title">{t('installTitle')}</h2>
    <button class="icon-button" aria-label={t('close')} onclick={() => dialog?.close()}
      >{@html icon('close')}</button
    >
  </div>
  <div class="shell-dialog-body">
    {#if !install.installed}
      <p>{t('installIntro')}</p>
    {/if}
    <div class="install-table-wrap">
      <table class="install-table" id="install-table">
        <thead>
          <tr>
            <td></td>
            {#each columns as column (column)}
              <th scope="col" data-column={column}>{columnName(column)}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          <tr class="install-actions">
            <th scope="row"><span class="visually-hidden">{t('installGetIt')}</span></th>
            <td data-column="desktop">
              <div class="install-desktop">
                {#each systems as system (system)}
                  {@const links = desktopLinks(system)}
                  <div class="install-system" data-system={system}>
                    {#if links.length === 0}
                      <button class="quiet-button install-soon" disabled
                        >{systemName[system]}<small>{t('installMacSoon')}</small></button
                      >
                    {:else if links.length === 1}
                      <a
                        class="quiet-button"
                        href={links[0]!.href}
                        target="_blank"
                        rel="noopener noreferrer">{systemName[system]}</a
                      >
                    {:else}
                      <span class="install-system-name">{systemName[system]}</span>
                      <span class="install-formats">
                        {#each links as link (link.href)}
                          <a
                            class="quiet-button"
                            href={link.href}
                            aria-label="{systemName[system]} {link.format}"
                            target="_blank"
                            rel="noopener noreferrer">{link.format}</a
                          >
                        {/each}
                      </span>
                    {/if}
                    {#if system === 'windows'}
                      <small class="install-note">{t('installWindowsNote')}</small>
                    {/if}
                  </div>
                {/each}
              </div>
            </td>
            {#each webColumns as mode (mode)}
              <td data-column={mode}>
                {#if install.installed && offline.mode === mode}
                  <span class="install-current" id="install-current-{mode}"
                    >{@html icon('check')}{t('installCurrent')}</span
                  >
                {:else if install.installed}
                  <button
                    id="install-switch-{mode}"
                    class="quiet-button"
                    aria-describedby="install-col-{mode}"
                    onclick={() => chooseOfflineMode(mode)}
                    >{mode === 'light'
                      ? t('installSwitchLight')
                      : sizeOf(mode)
                        ? t('installSwitchFullWithSize', { size: sizeOf(mode)! })
                        : t('installSwitchFull')}</button
                  >
                  <span id="install-col-{mode}" class="visually-hidden">{columnName(mode)}</span>
                {:else}
                  <button
                    id="install-{mode}"
                    class={mode === 'full' ? 'primary-button' : 'quiet-button'}
                    aria-describedby="install-col-{mode}"
                    onclick={() => void installAs(mode)}
                    >{@html icon('install')}{sizeOf(mode)
                      ? t('installWithSize', { size: sizeOf(mode)! })
                      : t('installNow')}</button
                  >
                  <span id="install-col-{mode}" class="visually-hidden">{columnName(mode)}</span>
                {/if}
              </td>
            {/each}
          </tr>
          {#each FEATURE_ROWS as row (row.id)}
            <tr data-row={row.id}>
              <th scope="row">{t(`installRow_${row.id}`)}</th>
              {#each columns as column (column)}
                {@const mark = row.marks[column]}
                <td data-column={column} class="install-mark {mark}"
                  ><span role="img" aria-label={markLabel(mark)} title={markLabel(mark)}
                    >{@html icon(markIcon[mark])}</span
                  ></td
                >
              {/each}
            </tr>
          {/each}
          <tr data-row="ai">
            <th scope="row">{t('installRow_ai')}</th>
            <td class="install-online" colspan={columns.length}>{t('installNeedsInternet')}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="install-legend">
      {#each ['offline', 'onUse'] as const as mark (mark)}
        <span class="install-mark {mark}"
          ><span title={markLabel(mark)}>{@html icon(markIcon[mark])}</span>{markLabel(mark)}</span
        >
      {/each}
    </p>

    {#if askBeforeInstall || offline.status === 'metered'}
      <div class="install-panel" id="install-metered" role="alert">
        <p>{t('installMetered', { size: sizeOf('full') ?? '' })}</p>
        <div class="install-panel-buttons">
          <button
            class="primary-button"
            onclick={() =>
              askBeforeInstall
                ? void installAs('full', true)
                : startFullDownload({ confirm: true })}>{t('installDownload')}</button
          >
          <button
            class="quiet-button"
            onclick={() => {
              askBeforeInstall = false
              notNow()
            }}>{t('installNotNow')}</button
          >
        </div>
      </div>
    {:else if offline.mode === 'full' && offline.status === 'downloading'}
      <div class="install-panel" id="install-progress">
        <progress max={offline.total} value={offline.received}></progress>
        <p aria-live="polite">
          {t('installDownloading', {
            received: exactMegabytes(offline.received),
            total: exactMegabytes(offline.total),
          })}
        </p>
        <div class="install-panel-buttons">
          <button class="quiet-button" id="install-cancel" onclick={cancelFullDownload}
            >{t('cancel')}</button
          >
        </div>
      </div>
    {:else if offline.mode === 'full' && offline.status === 'done'}
      <p class="install-panel install-done" id="install-done">✓ {t('installAllOffline')}</p>
    {:else if offline.mode === 'full' && offline.status === 'failed'}
      <div class="install-panel" id="install-failed" role="alert">
        <p>{t('installDownloadFailed')}</p>
        <div class="install-panel-buttons">
          <button class="quiet-button" onclick={() => startFullDownload()}>{t('tryAgain')}</button>
        </div>
      </div>
    {/if}

    {#if showSteps}
      <section
        class="install-guide"
        id="install-guide-mine"
        data-guide={mine}
        aria-labelledby="install-mine"
        bind:this={steps}
      >
        <h3 id="install-mine">{t('installYourBrowser')} · {t(`guideTitle_${mine}`)}</h3>
        <p>{t(`guideSteps_${mine}`)}</p>
      </section>
      <details class="install-others">
        <summary>{t('installOtherBrowsers')}</summary>
        <dl>
          {#each others as guide (guide)}
            <dt data-guide={guide}>{t(`guideTitle_${guide}`)}</dt>
            <dd>{t(`guideSteps_${guide}`)}</dd>
          {/each}
        </dl>
      </details>
    {/if}

    <section class="install-storage" id="install-storage" aria-labelledby="install-storage-title">
      <h3 id="install-storage-title">
        {t('installStorage')}{#if storageUsed !== undefined}<span class="install-storage-used"
            >{t('installStorageUsed', { size: megabytes(roundedMegabytes(storageUsed)) })}</span
          >{/if}
      </h3>
      <div class="install-panel-buttons">
        <button
          class="quiet-button"
          id="install-clear-offline"
          onclick={() => void clearDownloads()}
          >{downloadsBytes > 0
            ? t('installClearOfflineWithSize', {
                size: megabytes(roundedMegabytes(downloadsBytes)),
              })
            : t('installClearOffline')}</button
        >
        <button
          class="quiet-button danger-button"
          id="install-clear-all"
          aria-expanded={confirmClearAll}
          aria-controls="install-clear-all-confirm"
          onclick={() => (confirmClearAll = !confirmClearAll)}>{t('installClearAll')}</button
        >
      </div>
      {#if cleared}
        <p class="install-cleared" id="install-cleared" aria-live="polite">{cleared}</p>
      {/if}
      {#if confirmClearAll}
        <div class="install-panel" id="install-clear-all-confirm" role="alert">
          <p><strong>{t('installClearAllTitle')}</strong></p>
          <ul>
            <li>{t('installClearAllSettings')}</li>
            <li>{t('installClearAllRecent')}</li>
            <li>{t('installClearAllKeys')}</li>
            <li class="install-danger-text">{t('installClearAllRecovery')}</li>
            <li>{t('installClearAllOffline')}</li>
          </ul>
          <p>{t('installClearAllKept')}</p>
          {#if hasUnsavedWork()}
            <p class="install-danger-text" id="install-clear-all-unsaved">
              {t('installClearAllUnsaved')}
            </p>
          {/if}
          <div class="install-panel-buttons">
            <button class="quiet-button" onclick={() => (confirmClearAll = false)}
              >{t('cancel')}</button
            >
            {#if !hasUnsavedWork()}
              <button
                class="quiet-button danger-button"
                id="install-clear-all-confirm-button"
                onclick={() => void clearEverything()}>{t('installClearAllConfirm')}</button
              >
            {/if}
          </div>
        </div>
      {/if}
      {#if install.installed}
        <details class="install-others" id="install-uninstall">
          <summary>{t('installUninstall')}</summary>
          <p>{t('installUninstallIntro')}</p>
          <ul>
            {#each uninstallSteps as step (step)}
              <li data-step={step}>{t(`installUninstall_${step}`)}</li>
            {/each}
          </ul>
        </details>
      {/if}
    </section>
  </div>
</dialog>

<style>
  .install-table-wrap {
    margin-top: 16px;
    overflow-x: auto;
    border: 1px solid var(--border);
    border-radius: 10px;
  }
  .install-table {
    width: 100%;
    min-width: 500px;
    table-layout: fixed;
    border-collapse: collapse;
    /* the dialog breaks long words anywhere; labels here break between words only */
    overflow-wrap: normal;
    font-size: 13px;
    line-height: 1.4;
  }
  .install-table :is(th, td) {
    padding: 8px 10px;
    border-bottom: 1px solid var(--border-subtle);
    text-align: center;
    vertical-align: middle;
  }
  .install-table tbody tr:last-child :is(th, td) {
    border-bottom: 0;
  }
  .install-table thead th {
    background: var(--surface-subtle);
    color: var(--text);
    font-weight: 600;
  }
  .install-table thead td,
  .install-table tbody th {
    width: 25%;
  }
  .install-table thead td {
    background: var(--surface-subtle);
  }
  .install-table tbody th {
    position: sticky;
    inset-inline-start: 0;
    z-index: 1;
    background: var(--surface);
    color: var(--text);
    font-weight: 500;
    text-align: start;
  }
  .install-actions td {
    vertical-align: top;
  }
  .install-actions :is(.quiet-button, .primary-button) {
    gap: 6px;
    padding: 7px 10px;
    font-size: 12.5px;
    line-height: 1.3;
    white-space: normal;
  }
  .install-actions a {
    color: var(--text);
    text-decoration: none;
  }
  .install-desktop {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: stretch;
  }
  .install-system {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .install-system > .quiet-button {
    width: 100%;
  }
  .install-system-name {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .install-formats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .install-formats .quiet-button {
    flex: 1 1 auto;
  }
  .install-soon {
    flex-direction: column;
    gap: 0;
    cursor: not-allowed;
    opacity: 0.65;
  }
  .install-soon small,
  .install-note {
    font-size: 11px;
    font-weight: 400;
    color: var(--text-muted);
  }
  .install-note {
    text-align: start;
  }
  .install-actions a,
  .install-actions button:not(:disabled) {
    cursor: pointer;
  }
  .install-current {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    padding: 7px 0;
    color: var(--success);
    font-weight: 600;
  }
  .install-current :global(.icon) {
    width: 16px;
    height: 16px;
  }
  .install-mark :global(.icon) {
    width: 16px;
    height: 16px;
    flex: none;
    vertical-align: middle;
  }
  .install-mark.offline {
    color: var(--success);
  }
  .install-mark.onUse {
    color: var(--text-muted);
  }
  .install-online {
    color: var(--text-secondary);
  }
  .shell-dialog p.install-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    line-height: 1.5;
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--text-muted);
  }
  .install-legend .install-mark {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    color: var(--text-muted);
  }
  .install-legend .install-mark.offline :global(.icon) {
    color: var(--success);
  }
  .install-legend .install-mark :global(.icon) {
    width: 14px;
    height: 14px;
  }
  .install-panel {
    margin-top: 14px;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-subtle);
  }
  .install-panel p {
    margin: 0;
  }
  .install-panel progress {
    width: 100%;
    margin-bottom: 6px;
    accent-color: var(--accent);
  }
  .install-panel-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }
  .install-panel-buttons :is(.quiet-button, .primary-button) {
    padding: 7px 12px;
    font-size: 13px;
  }
  .shell-dialog p.install-done {
    color: var(--success);
  }
  .install-others {
    margin-top: 12px;
  }
  .install-storage {
    margin-top: 20px;
    padding-top: 14px;
    border-top: 1px solid var(--border-subtle);
  }
  .install-storage h3 {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    align-items: baseline;
    margin: 0;
    font-size: 14px;
  }
  .install-storage-used {
    color: var(--text-muted);
    font-size: 12px;
    font-weight: 400;
  }
  .install-storage ul {
    margin: 8px 0;
    padding-inline-start: 20px;
    font-size: 13px;
    line-height: 1.6;
    color: var(--text-secondary);
  }
  .install-storage .install-panel p {
    margin: 0;
  }
  .install-storage .install-panel p + ul,
  .install-storage .install-panel ul + p {
    margin-top: 8px;
  }
  .install-storage details p {
    margin: 8px 0 0;
  }
  .install-panel-buttons .danger-button {
    border-color: var(--danger);
    background: transparent;
    color: var(--danger);
  }
  .install-danger-text,
  .shell-dialog p.install-danger-text {
    color: var(--danger);
    font-weight: 600;
  }
  .shell-dialog p.install-cleared {
    margin: 8px 0 0;
    color: var(--success);
  }
  @media (max-height: 720px) {
    .install-table-wrap {
      margin-top: 10px;
    }
    .install-table :is(th, td) {
      padding: 5px 10px;
    }
    .install-desktop {
      gap: 4px;
    }
    .install-actions :is(.quiet-button, .primary-button) {
      padding: 5px 10px;
    }
  }
  @media (max-width: 600px) {
    .install-table {
      min-width: 440px;
      font-size: 12px;
    }
    .install-table thead td,
    .install-table tbody th {
      width: 24%;
    }
  }
</style>
