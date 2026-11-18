<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import type { ShellStrings } from '../i18n/en'

  /** a link the static pages resolve from their own place (docs/spec/site-pages.md) */
  export interface AboutLink {
    href: string
    fileHref?: string
  }
  /**
   * The static site pages render the same dialog on the server, in the page language,
   * with the build's version and their own links (docs/spec/shell.md, Top bar).
   */
  export interface AboutSite {
    strings: ShellStrings
    version: string
    links: Record<'about' | 'privacy' | 'licenses' | 'license' | 'notices', AboutLink>
  }
</script>

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  // About GladOffice (docs/spec/shell.md, About): the version, the About and Privacy
  // pages in the interface language (docs/spec/site-pages.md), the licences shipped with
  // the site and the source.
  import { releaseName, version } from '../brand'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { sitePagePath } from '../site-links'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { INSTALL_ROUTE } from '../install'
  import { appUpdatesEntry, install, installEntry, openInstall } from '../lib/install.svelte'
  import { offlineFilesSize, removeOfflineFiles } from '../lib/offline-files'
  import { formatBytes } from '../file-kind'
  import { format, htmlLang, type Params } from '@gladoffice/i18n'
  import type { ShellKey } from '../i18n/en'

  let { open = $bindable(false), site }: { open?: boolean; site?: AboutSite } = $props()
  const text = (key: ShellKey, params?: Params) =>
    site ? format(site.strings[key], params) : t(key, params)
  const shown = $derived(site?.version ?? version)
  /** the label around the version, which is isolated left to right (Arabic and Hebrew) */
  const versionLabel = $derived(text('versionLabel', { version: '\u0000' }).split('\u0000'))
  const link = (target: keyof AboutSite['links']): AboutLink =>
    site?.links[target] ?? {
      href:
        target === 'license'
          ? 'licenses/LICENSE'
          : target === 'notices'
            ? 'licenses/THIRD-PARTY-NOTICES.txt'
            : sitePagePath(target, currentLang()),
    }
  let dialog = $state<HTMLDialogElement>()

  // what the converter and OCR caches hold (docs/spec/shell.md, Offline files)
  let offlineBytes = $state(0)

  $effect(() => {
    if (open && dialog && !dialog.open) dialog.showModal()
  })

  // Install is a link to its address; a plain click opens it in place (shell.md, Install › Address)
  const openInstallFromAbout = (event: MouseEvent) => {
    if (!plainClick(event)) return
    event.preventDefault()
    dialog?.close()
    openInstall()
  }

  // a click on the backdrop closes it; a press that starts inside (selecting text) does not
  const outside = (event: MouseEvent) => {
    const box = dialog?.getBoundingClientRect()
    return (
      event.target === dialog &&
      !!box &&
      (event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom)
    )
  }
  let pressedOutside = false
  $effect(() => {
    if (open) void offlineFilesSize().then((bytes) => (offlineBytes = bytes))
  })
</script>

<!-- Escape closes it from the keyboard; the backdrop click is the pointer's way out -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<dialog
  id="about-dialog"
  class="shell-dialog gladoffice-dialog about-dialog"
  aria-labelledby="about-title"
  bind:this={dialog}
  onclose={() => (open = false)}
  onmousedown={(event) => (pressedOutside = outside(event))}
  onclick={(event) => {
    if (pressedOutside && outside(event)) dialog?.close()
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 id="about-title" class="gladoffice-dialog-title">{text('aboutGladOffice')}</h2>
    <button data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={text('close')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  <p class="about-version" id="about-version">
    {versionLabel[0]}<bdi dir="ltr">{shown}</bdi>{versionLabel[1]}
    {#if releaseName(shown)}<span class="about-release" id="about-release"
        >{releaseName(shown)}</span
      >{/if}
  </p>
  <p>{text('aboutText')}</p>
  <ul class="about-links">
    <li>
      <a
        id="about-page-link"
        href={link('about').href}
        data-file-href={link('about').fileHref}
        target="_blank"
        rel="noopener">{text('aboutPageLink')}</a
      >
    </li>
    <li>
      <a
        id="privacy-page-link"
        href={link('privacy').href}
        data-file-href={link('privacy').fileHref}
        target="_blank"
        rel="noopener">{text('privacyLink')}</a
      >
    </li>
    <li>
      <a
        href={link('license').href}
        data-file-href={link('license').fileHref}
        target="_blank"
        rel="noopener">{text('licenseLink')}</a
      >
    </li>
    <li>
      <a
        href={link('notices').href}
        data-file-href={link('notices').fileHref}
        target="_blank"
        rel="noopener">{text('thirdPartyNotices')}</a
      >
    </li>
    <li>
      <a
        href="https://github.com/gladoffice/gladoffice"
        target="_blank"
        rel="noopener noreferrer"
        aria-describedby={site ? 'site-external-link-hint' : undefined}>{text('sourceCode')}</a
      >
    </li>
    <li>
      <a
        id="licenses-page-link"
        href={link('licenses').href}
        data-file-href={link('licenses').fileHref}
        target="_blank"
        rel="noopener">{text('licensesLink')}</a
      >
    </li>
  </ul>
  <!-- the app's own entries; static pages have neither -->
  {#if !site && offlineBytes > 0}
    <p class="about-offline" id="about-offline">
      <span
        >{text('offlineFiles', { size: formatBytes(offlineBytes, htmlLang(currentLang())) })}</span
      >
      <button
        id="about-offline-remove"
        class="quiet-button"
        onclick={async () => {
          await removeOfflineFiles()
          offlineBytes = await offlineFilesSize()
        }}>{text('removeOfflineFiles')}</button
      >
    </p>
  {/if}
  {#if !site && installEntry()}
    <a
      id="about-install"
      class="quiet-button about-install"
      href={INSTALL_ROUTE}
      onclick={openInstallFromAbout}
      >{@html trustedHtml(icon('install'))}{text(
        install.installed ? 'installOfflineUse' : 'installNow',
      )}</a
    >
  {:else if !site && appUpdatesEntry()}
    <a
      id="about-app-updates"
      class="quiet-button about-install"
      href={INSTALL_ROUTE}
      onclick={openInstallFromAbout}>{text('appUpdatesTitle')}</a
    >
  {/if}
</dialog>
