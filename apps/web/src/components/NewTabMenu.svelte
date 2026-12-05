<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The bar's "+" (docs/spec/shell.md, Header › New tab): right after the last tab, like a
     browser's new-tab button; it opens a menu of Home's create cards, icon only, and Open
     file. Each card is a link to its new link, as on Home. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { dropdownOf } from '@gladoffice/ui/menu-position'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { installPopoverDismiss } from '@gladoffice/ui/popover-dismiss'
  import { fileTile } from '../icons'
  import { homeCategories } from '../file-kind'
  import { newCardRoute } from '../new-links'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { createNew } from '../lib/new-link.svelte'
  import { openFiles } from '../lib/workspace.svelte'

  /** the cards' columns; the arrow keys move in this grid */
  const COLUMNS = 4

  let open = $state(false)
  let button: HTMLButtonElement
  let panel = $state<HTMLDivElement>()
  const shortcut = $derived(platformShortcuts('⌘O', currentLang()))
  const items = () => [...(panel?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]

  function close(refocus: boolean): void {
    open = false
    if (refocus) button.focus()
  }

  $effect(() => {
    const node = panel
    if (!open || !node) return
    node.showPopover()
    const unfit = dropdownOf(button)(node)
    void tick().then(() => items()[0]?.focus())
    const dismiss = installPopoverDismiss(() => close(false), { inside: () => [node, button] })
    return () => {
      unfit()
      dismiss()
      // a menu taken out of the page has closed with it
      if (node.isConnected) node.hidePopover()
    }
  })

  /** a press on the "+" is its own: its click toggles the menu, even where (Safari) the press
   *  first takes the focus from the menu to nowhere */
  let pressed = false

  /** the focus went somewhere else, such as the command palette: the menu closes */
  function focusout(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null
    if (pressed) return
    if (!to || (!panel?.contains(to) && to !== button)) close(false)
  }

  /** inside the menu, the arrow keys move in the grid, then to Open file, the last item;
   *  Escape closes */
  function keydown(event: KeyboardEvent): void {
    const all = items()
    const index = all.indexOf(document.activeElement as HTMLElement)
    const last = all.length - 1
    const back = panel && getComputedStyle(panel).direction === 'rtl' ? 1 : -1
    let next: number | undefined
    if (event.key === 'Escape') close(true)
    else if (event.key === 'Tab') return close(false)
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const step = event.key === 'ArrowLeft' ? back : -back
      next = (Math.max(index, 0) + step + all.length) % all.length
    } else if (event.key === 'ArrowDown')
      next = index === last ? 0 : index + COLUMNS < last ? index + COLUMNS : last
    else if (event.key === 'ArrowUp')
      next = index === last ? last - 1 : index - COLUMNS >= 0 ? index - COLUMNS : last
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    else if (event.key === ' ' && index >= 0) all[index]!.click()
    else return
    if (next !== undefined) all[next]?.focus()
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<button
  bind:this={button}
  class="icon-button"
  id="bar-open-button"
  type="button"
  aria-haspopup="menu"
  aria-expanded={open}
  aria-controls={open ? 'new-tab-menu' : undefined}
  aria-label={t('newTabMenu')}
  title={t('newTabMenu')}
  onpointerdown={() => {
    pressed = true
    // a press that ends elsewhere makes no click
    window.addEventListener('pointerup', () => setTimeout(() => (pressed = false)), {
      once: true,
      capture: true,
    })
  }}
  onclick={() => {
    pressed = false
    open = !open
  }}
  ><svg
    class="icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg
  ></button
>
{#if open}
  <div
    bind:this={panel}
    class="new-tab-menu"
    id="new-tab-menu"
    popover="manual"
    role="menu"
    aria-label={t('newTabMenu')}
    tabindex="-1"
    onkeydown={keydown}
    onfocusout={focusout}
  >
    <div class="new-tab-grid" style:--new-tab-columns={COLUMNS}>
      {#each homeCategories as category (category.id)}
        <a
          class="new-tab-kind"
          role="menuitem"
          href={newCardRoute(category.id)}
          data-kind={category.id}
          data-opens-document
          aria-label={t(`action_${category.id}`)}
          title={t(`action_${category.id}`)}
          onclick={(event) => {
            close(false)
            if (!plainClick(event)) return
            event.preventDefault()
            createNew(category)
          }}>{@html trustedHtml(fileTile(category.id))}</a
        >
      {/each}
    </div>
    <button
      class="new-tab-open"
      type="button"
      role="menuitem"
      data-opens-document
      onclick={() => {
        close(false)
        openFiles()
      }}><span>{t('openFile')}</span><span class="new-tab-shortcut">{shortcut}</span></button
    >
  </div>
{/if}

<style>
  .new-tab-menu {
    inset: auto;
    margin: 0;
    box-sizing: border-box;
    padding: var(--menu-panel-padding);
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-menu);
    font: inherit;
    font-size: var(--menu-row-font-size);
  }
  .new-tab-grid {
    display: grid;
    grid-template-columns: repeat(var(--new-tab-columns), 40px);
    gap: 4px;
    padding: 4px;
  }
  .new-tab-kind {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 8px;
    cursor: pointer;
  }
  .new-tab-kind :global(svg) {
    width: 24px;
    height: 24px;
  }
  .new-tab-open {
    display: flex;
    align-items: center;
    gap: 16px;
    width: 100%;
    margin-top: 4px;
    border: 0;
    border-top: 1px solid var(--border);
    border-radius: 0 0 6px 6px;
    padding: var(--menu-row-padding);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .new-tab-open > span:first-child {
    flex: 1;
  }
  .new-tab-shortcut {
    color: var(--text-secondary);
  }
  :is(.new-tab-kind, .new-tab-open):is(:hover, :focus-visible) {
    background: var(--hover);
    outline: none;
  }
  /* forced colours draw both backgrounds alike: the keyboard focus keeps a ring */
  @media (forced-colors: active) {
    :is(.new-tab-kind, .new-tab-open):focus-visible {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }
  }
  /* touch: each a 44 px target */
  @media (pointer: coarse) {
    .new-tab-grid {
      grid-template-columns: repeat(var(--new-tab-columns), 44px);
    }
    .new-tab-kind {
      width: 44px;
      height: 44px;
    }
    .new-tab-open {
      min-height: 44px;
    }
  }
</style>
