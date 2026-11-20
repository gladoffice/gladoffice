<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { menuBarStyles } from '@gladoffice/ui/menu-bar-styles'
  import { ArrowLeftRight, RotateCcw } from '../vendor/lucide/icons'
  import Icon from '../Icon.svelte'
  import { resetColors, swapColors } from './commands'
  import { closePopups, groupClick, openFlyout, pressEnd, pressStart } from './popups'
  import type { EditorState } from './state.svelte'

  /** the grouped tool rail and the colours (docs/spec/image-editor.md, Tool rail) */
  let { ed }: { ed: EditorState } = $props()
</script>

<div
  class="pe-rail"
  role="toolbar"
  aria-orientation="vertical"
  aria-label={ed.t('tools')}
  {@attach menuBarStyles}
>
  {#each ed.rail as group (group.group.id)}
    {@const shown = ed.shownTool(group)}
    <div class="pe-group">
      <button
        type="button"
        class="gladoffice-tool-button"
        aria-label={ed.t(shown.name)}
        title={`${ed.t(shown.name)} (${group.group.letter})`}
        aria-pressed={ed.activeGroup === group.group.id}
        data-pe-tool={shown.id}
        data-command="image.tool.{shown.id}"
        data-pe-group={group.group.id}
        onclick={() => groupClick(ed, group)}
        onpointerdown={(e) => pressStart(ed, e, group)}
        onpointerup={() => pressEnd(ed)}
        onpointerleave={() => pressEnd(ed)}
        oncontextmenu={(e) => {
          e.preventDefault()
          if (group.tools.length > 1) openFlyout(ed, group, e.currentTarget)
        }}><Icon icon={shown.icon} size={16} /></button
      >
      {#if group.tools.length > 1}
        <button
          type="button"
          class="pe-more"
          aria-label={ed.t('moreTools')}
          title={ed.t('moreTools')}
          aria-haspopup="menu"
          aria-expanded={ed.flyout?.group === group}
          onclick={(e) =>
            ed.flyout?.group === group ? closePopups(ed) : openFlyout(ed, group, e.currentTarget)}
          data-pe-more={group.group.id}
        ></button>
      {/if}
    </div>
  {/each}
  <div class="pe-colors">
    <span
      class="pe-swatch pe-swatch-bg"
      style:background={ed.colors.background}
      title={ed.t('backgroundColor')}
      ><input
        type="color"
        bind:value={ed.colors.background}
        aria-label={ed.t('backgroundColor')}
        data-pe-background
        data-command="image.colors.background"
      /></span
    >
    <span
      class="pe-swatch pe-swatch-fg"
      style:background={ed.colors.foreground}
      title={ed.t('foreground')}
      ><input
        type="color"
        bind:value={ed.colors.foreground}
        aria-label={ed.t('foreground')}
        data-pe-foreground
        data-command="image.colors.foreground"
      /></span
    >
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
  .pe-group {
    position: relative;
    flex: none;
  }
  /* the tools are the shared toolbar buttons (menu-bar.css, .gladoffice-tool-button) */
  /* the small arrow in the corner of a group with more tools */
  /* its 16 px target hangs 4 px past the 28 px button's corner, so the button's middle stays the
     button's own (the gap to the next group is 4 px) */
  .pe-rail .pe-more {
    position: absolute;
    inset-inline-end: -4px;
    bottom: -4px;
    min-width: 0;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 0;
    border-radius: 0;
    color: var(--color-text-tertiary);
  }
  .pe-rail .pe-more::after {
    content: '';
    position: absolute;
    inset-inline-end: 6px;
    bottom: 6px;
    width: 5px;
    height: 5px;
    background: currentColor;
    clip-path: polygon(100% 0, 100% 100%, 0 100%);
  }
  .pe-rail .pe-group .pe-more:hover:not(:disabled) {
    background: none;
    color: var(--color-text-primary);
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
    border: 1px solid var(--border-strong);
    border-radius: 3px;
    cursor: pointer;
  }
  .pe-swatch input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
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
    bottom: 0;
    min-width: 0;
    width: 20px;
    height: 20px;
    padding: 0;
  }
  .pe-rail .pe-swap {
    inset-inline-end: 0;
  }
  .pe-rail .pe-reset {
    inset-inline-start: 0;
  }
  /* a phone: one column that scrolls, as SVG Vector's phone rail */
  @media (max-width: 640px) {
    .pe-rail {
      flex-wrap: nowrap;
      overflow-y: auto;
      scrollbar-width: none;
    }
  }
  /* a touch screen: 44 px (usability review, 2026-11-13) */
  @media (pointer: coarse) {
    .pe-rail .pe-group > button:first-child {
      width: 44px;
      height: 44px;
    }
    .pe-colors {
      width: 44px;
    }
  }
</style>
