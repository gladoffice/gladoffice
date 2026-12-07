<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { gladofficeLogo } from '../logo'
  import { githubMark, icon, movingIcon } from '../icons'
  import type { TopBarProps } from '../topbar'
  import LanguageMenu from './LanguageMenu.svelte'
  import InfoMenu from './InfoMenu.svelte'
  import BarMenu from './BarMenu.svelte'
  import BrandText from './BrandText.svelte'
  import { brandText } from '../wordmark'
  // the brand, AI settings and Download are links to their routes: the app handles only a
  // plain primary click, a Ctrl, ⌘ or middle click opens the route in a new tab
  import { plainClick } from '@gladoffice/ui/plain-click'

  let {
    labels,
    version,
    lang,
    languages,
    effectiveTheme = 'light',
    staticPage = false,
    siteLinks,
    section,
    search,
    tools,
    homeHref,
    homeFileHref,
    aiHref,
    aiOpen = false,
    aiReady = false,
    installHref,
    installFileHref,
    settingsHref,
    info,
    homeActive,
    onHome,
    onLanguage,
    onTheme,
    onAiSettings,
    onInstall,
    onSettings,
    afterTabs,
    tabs,
    status,
    dragRegion = false,
    windowControls,
    strip = $bindable(),
  }: TopBarProps = $props()

  /** a link that opens a dialog in place is a button, which Space presses too */
  const pressOnSpace = (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
    if (event.key !== ' ') return
    event.preventDefault()
    event.currentTarget.click()
  }
</script>

<!-- the desktop app drags its window by the bar's empty parts (shell.md, Header, The bar is
     the title bar); Tauri's own script reads the attribute -->
<header class="shell-bar" data-tauri-drag-region={dragRegion ? 'deep' : undefined}>
  {#if section}
    <!-- the style site: logo, slash and section are one link to the section's home, without
         the app's version tooltip -->
    <a
      class="brand brand-section"
      href={section.href}
      data-file-href={section.fileHref}
      aria-label={section.name}
      aria-current={section.current ? 'page' : undefined}
      ><span class="brand-logo">{@html trustedHtml(gladofficeLogo)}</span><span
        class="shell-section-slash"
        aria-hidden="true">/</span
      ><span class="shell-section">{section.label}</span></a
    >
  {:else}
    <a
      class="brand"
      role="button"
      onkeydown={pressOnSpace}
      href={homeHref}
      data-file-href={homeFileHref}
      aria-label={labels.brandHome}
      title="GladOffice {version}"
      aria-current={homeActive ? 'page' : undefined}
      onclick={(event) => plainClick(event) && onHome?.(event)}
      >{@html trustedHtml(gladofficeLogo)}</a
    >
  {/if}
  {#if search}
    <div class="shell-search">{@render search()}</div>
  {/if}
  <!-- the tabs and what follows them (the app's "+"), which stays right after the last tab and
       at the row's end when the tabs scroll -->
  <div class="tab-row">
    <div class="tab-strip" role="tablist" aria-label={labels.openTabs} bind:this={strip}>
      {@render tabs?.()}
    </div>
    {@render afterTabs?.()}
  </div>
  <div class="shell-tools">
    {@render status?.()}
    {#if siteLinks}
      <details class="site-navigation">
        <!-- svelte-ignore a11y_no_redundant_roles -->
        <summary
          class="icon-button site-navigation-button"
          role="button"
          aria-controls="site-navigation-list"
          aria-label={siteLinks.map((link) => brandText(link.label)).join(', ')}
        >
          <svg
            class="icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg
          >
        </summary>
      </details>
      <!-- beside the disclosure, not inside it: docs/spec/shell.md -->
      <nav class="site-nav" id="site-navigation-list">
        {#each siteLinks as link (link.href)}
          <a
            class={link.className}
            href={link.href}
            data-file-href={link.fileHref}
            data-label={brandText(link.label)}
            aria-current={link.current ? 'page' : undefined}
            ><!-- one grid item: the link is an inline grid with its hidden bold copy
            --><span
              ><BrandText text={link.label} /></span
            ></a
          >
        {/each}
      </nav>
    {/if}
    {@render tools?.()}
    <LanguageMenu {lang} {languages} label={labels.language} onChoose={onLanguage} />
    <button
      class="icon-button"
      id="theme-button"
      type="button"
      hidden={staticPage}
      data-light-label={labels.themeIsLight}
      data-dark-label={labels.themeIsDark}
      data-light-title={labels.switchToDark}
      data-dark-title={labels.switchToLight}
      aria-label={effectiveTheme === 'dark' ? labels.themeIsDark : labels.themeIsLight}
      title={effectiveTheme === 'dark' ? labels.switchToLight : labels.switchToDark}
      onclick={onTheme}
      >{@html trustedHtml(movingIcon('sun'))}{@html trustedHtml(movingIcon('moon'))}</button
    >
    {#if !staticPage}
      <!-- the one AI button: it opens and closes the agent dock, on its key tab until a usable
           configuration exists and on the assistant after, with a check (shell.md, Header,
           Agent dock) -->
      <a
        class="icon-button"
        class:ai-ready={aiReady}
        id="ai-button"
        role="button"
        onkeydown={pressOnSpace}
        href={aiHref}
        aria-label={labels.agentDock}
        aria-pressed={aiOpen}
        aria-controls={aiOpen ? 'agent-dock' : undefined}
        title={aiOpen ? labels.agentDockClose : labels.agentDockOpen}
        onclick={(event) => plainClick(event) && onAiSettings?.(event)}
        >{@html trustedHtml(movingIcon('ai'))}{#if aiReady}{@html trustedHtml(
            icon('check', 'ai-ready-check'),
          )}{/if}</a
      >
    {/if}
    {#if info}
      <InfoMenu label={labels.info} links={info} />
    {/if}
    {#if installHref}
      <a
        class="icon-button"
        id="download-button"
        role={onInstall ? 'button' : undefined}
        onkeydown={onInstall ? pressOnSpace : undefined}
        href={installHref}
        data-file-href={installFileHref}
        aria-label={labels.downloadStorage}
        title={labels.downloadStorage}
        onclick={(event) => plainClick(event) && onInstall?.(event)}
        >{@html trustedHtml(movingIcon('install'))}</a
      >
    {/if}
    {#if settingsHref}
      <a
        class="icon-button"
        id="settings-button"
        role="button"
        onkeydown={pressOnSpace}
        href={settingsHref}
        aria-label={labels.settings}
        title={labels.settings}
        onclick={(event) => plainClick(event) && onSettings?.(event)}
        >{@html trustedHtml(movingIcon('settings'))}</a
      >
    {/if}
    <a
      class="icon-button"
      id="github-link"
      href="https://github.com/gladoffice/gladoffice"
      target="_blank"
      rel="noopener noreferrer"
      aria-describedby={staticPage ? 'site-external-link-hint' : undefined}
      aria-label={labels.github}
      title={labels.github}>{@html trustedHtml(githubMark(true))}</a
    >
    <!-- where the icons no longer fit, all of them are in this one menu (shell.md, Header) -->
    <BarMenu
      {labels}
      {lang}
      {languages}
      {staticPage}
      {siteLinks}
      {info}
      aiHref={staticPage ? undefined : aiHref}
      {aiOpen}
      {aiReady}
      {installHref}
      {installFileHref}
      {onLanguage}
      {onTheme}
      {onAiSettings}
      {onInstall}
      {settingsHref}
      {onSettings}
    />
  </div>
  {@render windowControls?.()}
</header>
