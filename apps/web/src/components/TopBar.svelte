<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { gladofficeLogo } from '../logo'
  import { githubMark, icon } from '../icons'
  import type { TopBarProps } from '../topbar'
  import LanguageMenu from './LanguageMenu.svelte'
  import BrandText from './BrandText.svelte'
  import { brandText } from '../wordmark'
  // the brand, AI settings and About are links to their routes: the app handles only a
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
    aboutHref,
    aboutFileHref,
    homeActive,
    onHome,
    onLanguage,
    onTheme,
    onAiSettings,
    onAbout,
    tabs,
    status,
    agent,
    dragRegion = false,
    windowControls,
    strip = $bindable(),
  }: TopBarProps = $props()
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
      onkeydown={(event) => {
        if (event.key === ' ') {
          event.preventDefault()
          event.currentTarget.click()
        }
      }}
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
  <div class="tab-strip" role="tablist" aria-label={labels.openTabs} bind:this={strip}>
    {@render tabs?.()}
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
        {#each siteLinks as link, index (link.href)}
          {#snippet siteLink()}
            <a
              class={link.className}
              href={link.href}
              data-file-href={link.fileHref}
              data-label={brandText(link.label)}
              aria-current={link.current ? 'page' : undefined}
              ><!-- one grid item: the link is an inline grid with its hidden bold copy
              --><span><BrandText text={link.label} /></span></a
            >
          {/snippet}
          {#if link.menu}
            <!-- the WAI disclosure-navigation pattern: the link stays a link, the button beside
                 it opens its pages (knowledge-site.md, Rules › Knowledge menu); CSS opens it
                 on hover and focus, the page script adds the button and Escape -->
            <span class="site-nav-group"
              >{@render siteLink()}<button
                type="button"
                class="site-nav-more"
                aria-expanded="false"
                aria-controls="site-nav-menu-{index}"
                aria-label={brandText(link.label)}
                ><svg
                  class="icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg
                ></button
              ><ul class="site-nav-sub" id="site-nav-menu-{index}">
                {#each link.menu as item (item.href)}<li><a href={item.href}>{item.label}</a></li>{/each}
              </ul></span
            >
          {:else}
            {@render siteLink()}
          {/if}
        {/each}
        <!-- on a phone the bar's About, theme switch and GitHub link move into this menu
             (shell.md, Top bar); the bar's own controls are hidden there by CSS -->
        <a
          class="site-nav-tool"
          href={aboutHref}
          data-file-href={aboutFileHref}
          data-about
          aria-haspopup="dialog"
          >{@html trustedHtml(icon('info'))}<span>{labels.aboutGladOffice}</span></a
        >
        <button class="site-nav-tool" type="button" data-theme-item hidden={staticPage}
          >{@html trustedHtml(icon('moon', 'theme-to-dark'))}{@html trustedHtml(
            icon('sun', 'theme-to-light'),
          )}<span class="theme-to-dark">{labels.switchToDark}</span><span class="theme-to-light"
            >{labels.switchToLight}</span
          ></button
        >
        <a
          class="site-nav-tool"
          href="https://github.com/gladoffice/gladoffice"
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby={staticPage ? 'site-external-link-hint' : undefined}
          data-github>{@html trustedHtml(githubMark())}<span>{labels.github}</span></a
        >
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
      onclick={onTheme}>{@html trustedHtml(icon('sun'))}{@html trustedHtml(icon('moon'))}</button
    >
    {@render agent?.()}
    {#if !staticPage}
      <a
        class="icon-button"
        id="ai-button"
        role="button"
        onkeydown={(event) => {
          if (event.key === ' ') {
            event.preventDefault()
            event.currentTarget.click()
          }
        }}
        href={aiHref}
        aria-label={labels.aiSettings}
        title={labels.aiSettingsTip}
        onclick={(event) => plainClick(event) && onAiSettings?.(event)}
        >{@html trustedHtml(icon('ai'))}</a
      >
    {/if}
    <a
      class="icon-button"
      id="about-button"
      role="button"
      onkeydown={(event) => {
        if (event.key === ' ') {
          event.preventDefault()
          event.currentTarget.click()
        }
      }}
      href={aboutHref}
      data-file-href={aboutFileHref}
      aria-label={labels.aboutGladOffice}
      title={labels.aboutGladOffice}
      aria-haspopup="dialog"
      onclick={(event) => plainClick(event) && onAbout?.(event)}
      >{@html trustedHtml(icon('info'))}</a
    >
    <a
      class="icon-button"
      id="github-link"
      href="https://github.com/gladoffice/gladoffice"
      target="_blank"
      rel="noopener noreferrer"
      aria-describedby={staticPage ? 'site-external-link-hint' : undefined}
      aria-label={labels.github}
      title={labels.github}>{@html trustedHtml(githubMark())}</a
    >
  </div>
  {@render windowControls?.()}
</header>
