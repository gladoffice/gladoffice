<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { gladofficeLogo } from '../logo'
  import { githubMark, icon } from '../icons'
  import type { TopBarProps } from '../topbar'
  import LanguageMenu from './LanguageMenu.svelte'

  let {
    labels,
    version,
    lang,
    languages,
    effectiveTheme = 'light',
    staticPage = false,
    homeHref,
    homeFileHref,
    aiHref,
    aiFileHref,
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
    strip = $bindable(),
  }: TopBarProps = $props()
</script>

<header class="shell-bar">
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
    onclick={onHome}>{@html gladofficeLogo}</a
  >
  <div class="tab-strip" role="tablist" aria-label={labels.openTabs} bind:this={strip}>
    {@render tabs?.()}
  </div>
  <div class="shell-tools">
    {@render status?.()}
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
      onclick={onTheme}>{@html icon('sun')}{@html icon('moon')}</button
    >
    {@render agent?.()}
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
      data-file-href={aiFileHref}
      aria-label={labels.aiSettings}
      title={labels.aiSettingsTip}
      onclick={onAiSettings}>{@html icon('ai')}</a
    >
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
      onclick={onAbout}>{@html icon('info')}</a
    >
    <a
      class="icon-button"
      id="github-link"
      href="https://github.com/gladoffice/gladoffice"
      target="_blank"
      rel="noopener noreferrer"
      aria-label={labels.github}
      title={labels.github}>{@html githubMark()}</a
    >
  </div>
</header>
