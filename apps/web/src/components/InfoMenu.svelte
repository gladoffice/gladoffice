<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Information menu (docs/spec/shell.md, Header): the app's links to the site's pages in
     the interface language, each in a new tab so open documents stay. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { movingIcon } from '../icons'
  import { HoverMenu } from '../lib/hover-menu.svelte'
  import type { InfoLink } from '../topbar'

  let { label, links }: { label: string; links: InfoLink[] } = $props()

  const menu = new HoverMenu('[role="menuitem"]', '.info-button')
</script>

<svelte:window onpointerdown={menu.outside} onkeydowncapture={menu.keyboard} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<!-- its open list is no part of a title bar's drag region (shell.md, Header) -->
<details
  class="info-menu"
  data-tauri-drag-region="false"
  open={menu.open}
  bind:this={menu.root}
  onpointerenter={menu.enter}
  onpointerleave={menu.leave}
  onkeydown={menu.keydown}
  onfocusout={menu.focusout}
>
  <!-- svelte-ignore a11y_no_redundant_roles -->
  <summary
    class="icon-button info-button"
    id="info-button"
    role="button"
    aria-haspopup="menu"
    aria-expanded={menu.open}
    aria-controls="info-list"
    aria-label={label}
    title={label}
    onfocus={menu.focused}
    onclick={(event) => {
      event.preventDefault()
      menu.press(event)
    }}>{@html trustedHtml(movingIcon('info'))}</summary
  >
  <div
    class="info-list menu-pop"
    id="info-list"
    hidden={!menu.open}
    inert={!menu.open}
    role={menu.open ? 'menu' : undefined}
    aria-label={label}
    bind:this={menu.list}
  >
    {#each links as link (link.id)}
      <a
        id="info-{link.id}-link"
        href={link.href}
        role="menuitem"
        tabindex="-1"
        target="_blank"
        rel="noopener noreferrer"
        onclick={() => {
          menu.hide()
        }}>{link.label}</a
      >
    {/each}
  </div>
</details>
