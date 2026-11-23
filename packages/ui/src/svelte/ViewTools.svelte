<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The view tools of a bottom bar's zoom group: Hand and Zoom, before Zoom out
     (docs/spec/editors.md, View tools). A press held on Zoom opens its menu, Zoom in and Zoom
     out, the Zoom tool's mode (the shared press logic, ../press-menu.ts). The editor gives
     the current tool, the mode, the labels, the tooltips and the actions. -->
<script lang="ts">
  import { Hand, ZoomIn, ZoomOut } from 'lucide'
  import { tick } from 'svelte'
  import { menuBarStyles } from '../menu-bar-styles'
  import { menuAt } from '../menu-position'
  import { startPress } from '../press-menu'
  import Icon from './Icon.svelte'

  let {
    tool,
    zoomOut,
    labels,
    titles,
    onHand,
    onZoom,
    onZoomMode,
    commands,
    buttonClass = '',
  }: {
    /** the view tool in use, if one is */
    tool: 'hand' | 'zoom' | null
    /** the Zoom tool's mode: a click zooms out */
    zoomOut: boolean
    labels: { hand: string; zoom: string; zoomIn: string; zoomOut: string }
    /** the buttons' tooltips, with their keys: "Hand (H)" */
    titles: { hand: string; zoom: string }
    onHand: () => void
    onZoom: () => void
    onZoomMode: (out: boolean) => void
    /**
     * the `data-command` ids, for command search: Hand's ("image.tool.hand") and the rows of
     * Zoom's menu; Zoom is a menu button, its rows are the commands
     */
    commands?: { hand: string; zoomIn: string; zoomOut: string }
    /** both buttons' classes */
    buttonClass?: string
  } = $props()

  let zoomButton = $state<HTMLButtonElement>()
  let menu = $state<HTMLElement>()
  let at = $state<{ x: number; y: number } | null>(null)

  async function open() {
    const r = zoomButton!.getBoundingClientRect()
    at = { x: r.left, y: r.top }
    await tick()
    menu?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  }
  function close(focus = false) {
    at = null
    if (focus) zoomButton?.focus()
  }
  function choose(out: boolean) {
    close()
    onZoomMode(out)
    onZoom()
  }

  // a press outside closes the menu
  $effect(() => {
    if (!at) return
    const outside = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!menu?.contains(target) && !zoomButton?.contains(target)) close()
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  })

  function menuKey(e: KeyboardEvent) {
    const rows = [...menu!.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
    const i = rows.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') close(true)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
      rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus()
    else if (e.key === 'Tab') close()
    else return
    if (e.key !== 'Tab') e.preventDefault()
    // the menu's keys never reach the editor's shortcuts
    e.stopPropagation()
  }
</script>

<button
  type="button"
  class={buttonClass}
  aria-label={labels.hand}
  aria-pressed={tool === 'hand'}
  title={titles.hand}
  data-view-tool="hand"
  data-command={commands?.hand}
  onclick={onHand}><Icon icon={Hand} /></button
>
<button
  bind:this={zoomButton}
  type="button"
  class="gladoffice-view-zoom {buttonClass}"
  aria-label={labels.zoom}
  aria-pressed={tool === 'zoom'}
  aria-haspopup="menu"
  aria-expanded={at !== null}
  title={titles.zoom}
  data-view-tool="zoom"
  onpointerdown={(e) => {
    if (e.button !== 0) return
    startPress(e, {
      open: () => void open(),
      chooseTrigger: onZoom,
      chooseItem: (item) => choose((item as HTMLElement).dataset.viewZoomMode === 'out'),
      itemOf: (element) => (menu ? element.closest('[data-view-zoom-mode]') : null),
    })
  }}
  onclick={onZoom}
  oncontextmenu={(e) => {
    e.preventDefault()
    void open()
  }}
  onkeydown={(e) => {
    if (e.key !== 'ArrowDown') return
    e.preventDefault()
    e.stopPropagation()
    void open()
  }}><Icon icon={zoomOut ? ZoomOut : ZoomIn} /></button
>
{#if at}
  <div
    bind:this={menu}
    class="gladoffice-menu gladoffice-view-menu"
    role="menu"
    tabindex="-1"
    aria-label={labels.zoom}
    {@attach menuBarStyles}
    {@attach menuAt(at)}
    onkeydown={menuKey}
    data-view-zoom-menu
  >
    {#each [false, true] as out (out)}
      <button
        type="button"
        role="menuitemradio"
        aria-checked={zoomOut === out}
        data-view-zoom-mode={out ? 'out' : 'in'}
        data-command={out ? commands?.zoomOut : commands?.zoomIn}
        onclick={() => choose(out)}
        ><span class="gladoffice-menu-label"
          ><span class="gladoffice-menu-check" aria-hidden="true">{zoomOut === out ? '✓' : ''}</span
          ><Icon icon={out ? ZoomOut : ZoomIn} size={16} />{out
            ? labels.zoomOut
            : labels.zoomIn}</span
        ></button
      >
    {/each}
  </div>
{/if}

<style>
  /* a finger holds Zoom for its menu: no browser panning or callout on it */
  .gladoffice-view-zoom {
    touch-action: none;
    -webkit-touch-callout: none;
    user-select: none;
  }
  .gladoffice-view-menu {
    z-index: 1050;
  }
  button {
    cursor: pointer;
  }
</style>
