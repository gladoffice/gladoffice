<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { platformShortcuts } from '@gladoffice/i18n'
  import { menuBarStyles } from '@gladoffice/ui/menu-bar-styles'
  import type ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import { ArrowLeftRight, RotateCcw } from '../vendor/lucide/icons'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { hasFlyout, VIEW_GROUPS, type RailGroup } from '../tools/registry'
  import { choose, resetColors, swapColors } from './commands'
  import { openFlyout, pressGroup } from './popups'
  import type { EditorState } from './state.svelte'

  /** the grouped tool rail and the colours (docs/spec/image-editor.md, Tool rail) */
  let { ed }: { ed: EditorState } = $props()

  // the colour fields load after the first open (image-editor.md, Budgets); until then each
  // swatch shows its colour
  let ColorField: typeof ColorDropdown | null = $state.raw(null)
  $effect(() => {
    void import('@gladoffice/ui/svelte/ColorDropdown.svelte').then(
      (module) => (ColorField = module.default),
    )
  })

  /** Hand and Zoom are in the status bar's zoom group (Tool rail) */
  const groups = $derived(ed.rail.filter((g) => !VIEW_GROUPS.includes(g.group.id)))
  /** "Lasso (L, ⇧L)": the letter, and ⇧ with the letter where the group has more tools */
  const tip = (group: RailGroup, name: string) => {
    const { letter } = group.group
    return group.tools.length > 1
      ? `${name} (${letter}, ${platformShortcuts(`⇧${letter}`, ed.code)})`
      : `${name} (${letter})`
  }
</script>

<div
  class="pe-rail"
  role="toolbar"
  aria-orientation="vertical"
  aria-label={ed.t('tools')}
  {@attach menuBarStyles}
>
  {#each groups as group (group.group.id)}
    {@const shown = ed.shownTool(group)}
    {@const menu = hasFlyout(group)}
    <!-- one button a group: a group with more tools is a menu button (its flyout) and draws
         the corner arrow; command search finds its flyout's tools, not the button, so only a
         group of one tool has a data-command (Tool rail) -->
    <button
      type="button"
      class="gladoffice-tool-button"
      aria-label={ed.t(shown.name)}
      title={tip(group, ed.t(shown.name))}
      aria-pressed={ed.activeGroup === group.group.id}
      aria-haspopup={menu ? 'menu' : undefined}
      aria-expanded={menu ? ed.flyout?.group === group : undefined}
      data-pe-tool={shown.id}
      data-command={menu ? undefined : `image.tool.${shown.id}`}
      data-pe-group={group.group.id}
      onclick={() => void choose(ed, shown.id)}
      onpointerdown={(e) => pressGroup(ed, e, group)}
      onkeydown={(e) => {
        // ArrowDown (Alt+ArrowDown too) opens the flyout from the keyboard
        if (e.key !== 'ArrowDown' || !menu) return
        e.preventDefault()
        e.stopPropagation()
        openFlyout(ed, group)
      }}
      oncontextmenu={(e) => {
        e.preventDefault()
        if (menu) openFlyout(ed, group)
      }}><Icon icon={shown.icon} size={16} /></button
    >
  {/each}
  <div class="pe-colors">
    <span
      class="pe-swatch pe-swatch-bg"
      title={ed.t('backgroundColor')}
      style:background={ColorField ? undefined : ed.colors.background}
    >
      {#if ColorField}
        <ColorField
          label={ed.t('backgroundColor')}
          value={ed.colors.background}
          onPick={(hex) => {
            if (hex) ed.colors.background = hex
          }}
          command="image.colors.background"
          data-pe-background=""
        />
      {/if}
    </span>
    <span
      class="pe-swatch pe-swatch-fg"
      title={ed.t('foreground')}
      style:background={ColorField ? undefined : ed.colors.foreground}
    >
      {#if ColorField}
        <ColorField
          label={ed.t('foreground')}
          value={ed.colors.foreground}
          onPick={(hex) => {
            if (hex) ed.colors.foreground = hex
          }}
          command="image.colors.foreground"
          data-pe-foreground=""
        />
      {/if}
    </span>
    <button
      type="button"
      class="pe-swap"
      aria-label={ed.t('swapColors')}
      title={`${ed.t('swapColors')} (${ed.keyHint('swapColors')})`}
      onclick={() => swapColors(ed)}
      data-pe-swap
      data-command="image.colors.swap"><Icon icon={ArrowLeftRight} size={11} /></button
    >
    <button
      type="button"
      class="pe-reset"
      aria-label={ed.t('resetColors')}
      title={`${ed.t('resetColors')} (${ed.keyHint('resetColors')})`}
      onclick={() => resetColors(ed)}
      data-pe-reset
      data-command="image.colors.reset"><Icon icon={RotateCcw} size={11} /></button
    >
  </div>
</div>

<style>
  /* the tools run down and wrap into a second column when the window is short: in a vertical
     writing mode the wrapped lines widen the rail, which a column-wrap flexbox does not */
  .pe-rail {
    flex: none;
    /* the body's height, given outright: Firefox does not stretch an orthogonal flex item (and
       loses a percentage height on a later layout), so the rail laid its tools out across the
       window under the canvas */
    height: 100cqh;
    display: flex;
    flex-wrap: wrap;
    align-content: flex-start;
    align-items: center;
    writing-mode: vertical-lr;
    /* top to bottom in a right-to-left interface too */
    direction: ltr;
    gap: var(--space-1);
    padding: var(--space-2) 6px;
    overflow: hidden;
    border-inline-end: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .pe-rail > * {
    writing-mode: horizontal-tb;
  }
  /* a finger holds a group for its flyout and slides onto a tool: no panning and no
     long-press callout on the button (Tool rail) */
  .pe-rail [data-pe-group] {
    touch-action: none;
    -webkit-touch-callout: none;
    user-select: none;
  }
  /* the tools are the shared toolbar buttons (menu-bar.css, .gladoffice-tool-button); a group
     with more tools draws a small arrow in its bottom-right corner */
  .pe-rail [data-pe-group][aria-haspopup]::after {
    content: '';
    position: absolute;
    inset-inline-end: 2px;
    bottom: 2px;
    width: 5px;
    height: 5px;
    background: var(--color-text-tertiary);
    clip-path: polygon(100% 0, 100% 100%, 0 100%);
    pointer-events: none;
  }
  /* foreground over background, and under them reset and swap */
  .pe-colors {
    position: relative;
    flex: none;
    width: 36px;
    height: 58px;
    margin-top: 8px;
  }
  .pe-swatch {
    position: absolute;
    width: 24px;
    height: 24px;
  }
  .pe-swatch :global(.menu-select),
  .pe-swatch :global(.color-well) {
    width: 100%;
    height: 100%;
  }
  .pe-swatch :global(.color-well) {
    border-radius: 3px;
  }
  .pe-swatch-fg {
    top: 0;
    inset-inline-start: 0;
  }
  .pe-swatch-bg {
    top: 12px;
    inset-inline-start: 12px;
  }
  .pe-rail .pe-swap,
  .pe-rail .pe-reset {
    position: absolute;
    bottom: -4px;
    min-width: 0;
    width: 24px;
    height: 24px;
    padding: 0 0 4px;
  }
  /* they reach the rail's edges and below, their icons stay under the swatches */
  .pe-rail .pe-swap {
    inset-inline-end: -6px;
    padding-inline-end: 8px;
  }
  .pe-rail .pe-reset {
    inset-inline-start: -6px;
    padding-inline-start: 8px;
  }
  /* a phone: one column that scrolls, as SVG Vector's phone rail */
  @media (max-width: 640px) {
    .pe-rail {
      flex-wrap: nowrap;
      overflow-y: auto;
      scrollbar-width: none;
    }
    /* the phone's rail scrolls up and down: a vertical swipe on a button still scrolls it */
    .pe-rail [data-pe-group] {
      touch-action: pan-y;
    }
  }
  /* a touch screen: 44 px (usability review, 2026-11-13) */
  @media (pointer: coarse) {
    .pe-rail [data-pe-group] {
      width: 44px;
      height: 44px;
    }
    .pe-colors {
      width: 44px;
    }
  }
</style>
