<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { htmlDir, htmlLang, type Lang } from '@gladoffice/i18n'
  import { movingIcon } from '../icons'
  import { HoverMenu } from '../lib/hover-menu.svelte'
  import { nativeLanguageNames } from '../language-names'
  import type { LanguageLink } from '../topbar'
  let {
    lang,
    languages,
    label,
    onChoose,
  }: {
    lang: Lang
    languages: LanguageLink[]
    label: string
    onChoose?: (lang: Lang) => Promise<unknown>
  } = $props()

  // Opens on mouse hover, on tap or click, and on keyboard focus (docs/spec/shell.md).
  const menu = new HoverMenu('[role="menuitemradio"]', '.language-button', [
    '[aria-checked="true"]',
    '[role="menuitemradio"]',
  ])
  // The menu's three columns: the two long names (Bahasa Indonesia, Bahasa Melayu) trade
  // places with Tiếng Việt and Hebrew so both land in the last column (owner, 2026-10-26).
  const swaps: [Lang, Lang][] = [
    ['id', 'vi'],
    ['ms', 'he'],
  ]
  const ordered = $derived.by(() => {
    const out = [...languages]
    for (const [a, b] of swaps) {
      const i = out.findIndex((entry) => entry.code === a)
      const j = out.findIndex((entry) => entry.code === b)
      if (i >= 0 && j >= 0) [out[i], out[j]] = [out[j], out[i]]
    }
    return out
  })
  async function choose(lang: Lang): Promise<void> {
    menu.hide()
    menu.returnFocus()
    await onChoose?.(lang)
  }
</script>

<svelte:window onpointerdown={menu.outside} onkeydowncapture={menu.keyboard} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<!-- its open list is no part of a title bar's drag region (shell.md, Header) -->
<details
  class="language-menu"
  data-tauri-drag-region="false"
  open={menu.open}
  bind:this={menu.root}
  onpointerenter={menu.enter}
  onpointerleave={menu.leave}
  onkeydown={menu.keydown}
  onfocusout={menu.focusout}
>
  <!-- Keep the same button role as the app language control. -->
  <!-- svelte-ignore a11y_no_redundant_roles -->
  <summary
    class="icon-button language-button"
    id="language-button"
    role="button"
    aria-haspopup="menu"
    aria-expanded={onChoose ? menu.open : undefined}
    aria-controls="language-list"
    aria-label={label}
    title={label}
    onfocus={menu.focused}
    onclick={(event) => {
      event.preventDefault()
      menu.press(event)
    }}>{@html trustedHtml(movingIcon('language'))}</summary
  >
  <div
    class="language-list menu-pop"
    id="language-list"
    hidden={onChoose ? !menu.open : undefined}
    inert={onChoose ? !menu.open : undefined}
    role={onChoose && menu.open ? 'menu' : undefined}
    aria-label={label}
    bind:this={menu.list}
  >
    {#each ordered as entry (entry.code)}
      <a
        href={entry.href}
        data-file-href={entry.fileHref}
        hreflang={entry.code === 'zh' ? 'zh-CN' : entry.code}
        role={onChoose ? 'menuitemradio' : undefined}
        aria-checked={onChoose ? entry.code === lang : undefined}
        aria-current={entry.code === lang ? 'true' : undefined}
        lang={htmlLang(entry.code)}
        dir={htmlDir(entry.code)}
        tabindex={onChoose ? -1 : undefined}
        onclick={onChoose
          ? (event) => {
              event.preventDefault()
              void choose(entry.code)
            }
          : undefined}>{nativeLanguageNames[entry.code]}</a
      >
    {/each}
  </div>
</details>
