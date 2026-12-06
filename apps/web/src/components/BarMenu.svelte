<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The narrow top bar's Menu (docs/spec/shell.md, Header › Narrow bar): every icon of the bar
     as a row with its icon and label; Information and Language open submenus. Rendered on
     every bar and shown by CSS only where the icons no longer fit. src/lib/bar-menu.ts wires
     it, in the app here and on the static pages from their own script. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { htmlDir, htmlLang, type Lang } from '@gladoffice/i18n'
  import { githubMark, icon } from '../icons'
  import { nativeLanguageNames } from '../language-names'
  import type { InfoLink, LanguageLink, SiteLink, TopBarLabels } from '../topbar'
  import { brandText } from '../wordmark'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { wireBarMenu } from '../lib/bar-menu'

  let {
    labels,
    lang,
    languages,
    staticPage,
    siteLinks,
    info,
    aiHref,
    aiOpen = false,
    aiReady = false,
    installHref,
    installFileHref,
    settingsHref,
    onLanguage,
    onTheme,
    onAiSettings,
    onInstall,
    onSettings,
  }: {
    labels: TopBarLabels
    lang: Lang
    languages: LanguageLink[]
    staticPage: boolean
    siteLinks?: SiteLink[]
    info?: InfoLink[]
    aiHref?: string
    /** whether the agent dock the AI row toggles is open */
    aiOpen?: boolean
    /** a usable AI configuration: the AI button's check on the row's star too (ai.md) */
    aiReady?: boolean
    installHref?: string
    installFileHref?: string
    settingsHref?: string
    onLanguage?: (lang: Lang) => Promise<unknown>
    onTheme?: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void
    onAiSettings?: (event: MouseEvent) => void
    onInstall?: (event: MouseEvent) => void
    onSettings?: (event: MouseEvent) => void
  } = $props()

  const wire = (root: HTMLDetailsElement) => ({ destroy: wireBarMenu(root) })
  const chevron =
    '<svg class="icon bar-menu-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>'
</script>

<!-- its open list is no part of a title bar's drag region (shell.md, Header); without a
     script the native disclosure still opens the list, which the script otherwise drives -->
<details class="bar-menu" data-tauri-drag-region="false" use:wire>
  <!-- svelte-ignore a11y_no_redundant_roles -->
  <summary
    class="icon-button bar-menu-button"
    id="bar-menu-button"
    role="button"
    aria-haspopup="menu"
    aria-expanded="false"
    aria-controls="bar-menu-list"
    aria-label={labels.menu}
    title={labels.menu}
    ><svg
      class="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg
    ></summary
  >
  <div class="bar-menu-list menu-pop" id="bar-menu-list" role="menu" aria-label={labels.menu}>
    {#each siteLinks ?? [] as link (link.href)}
      <a
        class="bar-menu-item bar-menu-page"
        data-bar-item
        role="menuitem"
        tabindex="-1"
        href={link.href}
        data-file-href={link.fileHref}
        aria-current={link.current ? 'page' : undefined}>{brandText(link.label)}</a
      >
    {/each}
    {#if info}
      <div class="bar-sub" data-bar-sub>
        <button
          class="bar-menu-item"
          type="button"
          data-bar-item
          role="menuitem"
          tabindex="-1"
          aria-haspopup="menu"
          aria-expanded="false"
          aria-controls="bar-menu-info"
          >{@html trustedHtml(icon('info'))}<span>{labels.info}</span>{@html trustedHtml(
            chevron,
          )}</button
        >
        <div
          class="bar-submenu menu-pop"
          id="bar-menu-info"
          role="menu"
          aria-label={labels.info}
          hidden
        >
          {#each info as link (link.id)}
            <a
              class="bar-menu-item"
              data-sub-item
              role="menuitem"
              tabindex="-1"
              href={link.href}
              target="_blank"
              rel="noopener noreferrer">{link.label}</a
            >
          {/each}
        </div>
      </div>
    {/if}
    <div class="bar-sub" data-bar-sub>
      <button
        class="bar-menu-item"
        type="button"
        data-bar-item
        role="menuitem"
        tabindex="-1"
        aria-haspopup="menu"
        aria-expanded="false"
        aria-controls="bar-menu-language"
        data-command="language-button"
        >{@html trustedHtml(icon('language'))}<span>{labels.language}</span>{@html trustedHtml(
          chevron,
        )}</button
      >
      <!-- a static page's script copies its language menu's links in, so its HTML stays small -->
      <div
        class="bar-submenu menu-pop"
        id="bar-menu-language"
        role="menu"
        aria-label={labels.language}
        data-bar-languages={staticPage ? '' : undefined}
        hidden
      >
        {#if !staticPage}
          {#each languages as entry (entry.code)}
            <a
              class="bar-menu-item"
              data-sub-item
              role="menuitemradio"
              tabindex="-1"
              aria-checked={entry.code === lang}
              href={entry.href}
              hreflang={entry.code === 'zh' ? 'zh-CN' : entry.code}
              lang={htmlLang(entry.code)}
              dir={htmlDir(entry.code)}
              onclick={(event) => {
                event.preventDefault()
                void onLanguage?.(entry.code)
              }}>{nativeLanguageNames[entry.code]}</a
            >
          {/each}
        {/if}
      </div>
    </div>
    <!-- the static pages' theme script shows and wires it (site/theme.js) -->
    <button
      class="bar-menu-item"
      type="button"
      data-bar-item
      data-theme-item
      data-command="theme-button"
      role="menuitem"
      tabindex="-1"
      hidden={staticPage}
      onclick={onTheme}
      >{@html trustedHtml(icon('moon', 'theme-to-dark'))}{@html trustedHtml(
        icon('sun', 'theme-to-light'),
      )}<span class="theme-to-dark">{labels.switchToDark}</span><span class="theme-to-light"
        >{labels.switchToLight}</span
      ></button
    >
    {#if aiHref}
      <a
        class="bar-menu-item"
        data-bar-item
        role="menuitemcheckbox"
        data-command="ai-button"
        aria-checked={aiOpen}
        tabindex="-1"
        href={aiHref}
        onclick={(event) => plainClick(event) && onAiSettings?.(event)}
        ><i class="bar-menu-glyph" class:ai-ready={aiReady}
          >{@html trustedHtml(icon('ai'))}{#if aiReady}{@html trustedHtml(
              icon('check', 'ai-ready-check'),
            )}{/if}</i
        ><span>{labels.agentDock}</span></a
      >
    {/if}
    {#if installHref}
      <a
        class="bar-menu-item"
        data-bar-item
        role="menuitem"
        tabindex="-1"
        href={installHref}
        data-command="download-button"
        data-file-href={installFileHref}
        onclick={(event) => plainClick(event) && onInstall?.(event)}
        >{@html trustedHtml(icon('install'))}<span>{labels.downloadStorage}</span></a
      >
    {/if}
    {#if settingsHref}
      <a
        class="bar-menu-item"
        data-bar-item
        role="menuitem"
        tabindex="-1"
        href={settingsHref}
        data-command="settings-button"
        onclick={(event) => plainClick(event) && onSettings?.(event)}
        >{@html trustedHtml(icon('settings'))}<span>{labels.settings}</span></a
      >
    {/if}
    <a
      class="bar-menu-item"
      data-bar-item
      data-github
      role="menuitem"
      tabindex="-1"
      href="https://github.com/gladoffice/gladoffice"
      target="_blank"
      rel="noopener noreferrer"
      aria-describedby={staticPage ? 'site-external-link-hint' : undefined}
      >{@html trustedHtml(githubMark())}<span>{labels.github}</span></a
    >
  </div>
</details>
