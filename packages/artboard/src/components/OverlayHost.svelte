<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import { platformShortcuts } from '@gladoffice/i18n'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { t, locale } from '../i18n'
  import { closeContextMenu, finishDialog, overlays, pickInDialog } from './overlays.svelte'

  let menuNode = $state<HTMLElement>()
  const pickerId = $props.id()

  const stacked = $derived(
    !!overlays.dialog &&
      (overlays.dialog.choices.length > 2 || overlays.dialog.choices.some((c) => c.hint)),
  )

  $effect(() => {
    if (!overlays.dialog) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        finishDialog(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  /** a press on the choice dialog's backdrop: the dialog itself, outside its box */
  function outside(event: PointerEvent): boolean {
    const node = event.currentTarget as HTMLElement
    if (event.target !== node) return false
    const box = node.getBoundingClientRect()
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
  }

  $effect(() => {
    const menu = overlays.menu
    if (!menu || !menuNode) return
    const onDown = (e: PointerEvent) => {
      if (!menuNode?.contains(e.target as Node)) closeContextMenu()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeContextMenu()
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', closeContextMenu)
    window.addEventListener('wheel', closeContextMenu, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', closeContextMenu)
      window.removeEventListener('wheel', closeContextMenu)
    }
  })
</script>

{#if overlays.toast}
  {@const { action } = overlays.toast}
  {#key overlays.toast.id}
    <!-- a manual popover: in the top layer, so it shows over an open modal -->
    <div
      role="status"
      popover="manual"
      {@attach (node) => node.showPopover()}
      class="artboard-toast artboard-pop"
      style:padding-right={action ? '6px' : '16px'}
      style:pointer-events={action ? 'auto' : 'none'}
    >
      <span>{overlays.toast.message}</span>
      {#if action}
        <button
          type="button"
          onclick={() => {
            // `action` derives from the toast: read it before the toast goes
            const run = action.onClick
            overlays.toast = null
            run()
          }}
          class="toast-action"
        >
          {action.label}
        </button>
      {/if}
    </div>
  {/key}
{/if}

{#if overlays.dialog}
  {@const dialog = overlays.dialog}
  <!-- a modal <dialog>: asked from inside an artboard modal (Export, Print), it opens
       above that one and takes the input -->
  <dialog
    role="alertdialog"
    aria-modal="true"
    aria-label={dialog.title}
    class="artboard-choice artboard-pop"
    {@attach (node) => {
      node.showModal()
      // showModal focuses the first control; the default choice takes it back
      node.querySelector<HTMLElement>('[data-primary]')?.focus()
      return () => node.close()
    }}
    oncancel={(e) => {
      e.preventDefault()
      finishDialog(null)
    }}
    onkeydown={(e) => wrapTab(e.currentTarget, e)}
    onpointerdown={(e) => {
      if (outside(e)) finishDialog(null)
    }}
  >
    <h2 class="choice-title">{dialog.title}</h2>
    {#if dialog.message}
      <p class="choice-message">
        {dialog.message}
      </p>
    {/if}
    <div class="choices" class:stacked>
      {#each dialog.choices as c, i (c.id)}
        {#if dialog.picker && dialog.picker.before === c.id}
          {@const picker = dialog.picker}
          {#if i > 0}
            <div class="separator" role="separator"></div>
          {/if}
          <div class="dialog-picker" data-dialog-picker>
            {#if picker.options.length > 1}
              <label for={pickerId} class="picker-label">{picker.label}</label>
              <!-- its keys are the list's own: Escape still closes the dialog -->
              <select
                id={pickerId}
                value={picker.value}
                onchange={(e) => pickInDialog(e.currentTarget.value)}
                class="picker-select"
              >
                {#each picker.options as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            {:else}
              <span class="picker-label">{picker.label}</span>
              <span class="picker-value">{picker.options[0]?.label}</span>
            {/if}
          </div>
        {/if}
        <button
          type="button"
          data-primary={c.primary || undefined}
          {@attach c.primary && ((node) => node.focus())}
          onclick={() => finishDialog(c.id)}
          class="choice"
          class:stacked
          class:primary={c.primary}
          class:danger={c.danger}
        >
          {c.label}
          {#if c.hint}
            <span class="hint">{c.hint}</span>
          {/if}
        </button>
      {/each}
      {#if stacked}
        <button type="button" onclick={() => finishDialog(null)} class="cancel">
          {t('Cancel')}
        </button>
      {/if}
    </div>
  </dialog>
{/if}

{#if overlays.menu}
  <div
    bind:this={menuNode}
    role="menu"
    tabindex="-1"
    class="artboard-pop menu"
    {@attach menuAt({ x: overlays.menu.x, y: overlays.menu.y })}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#each overlays.menu.items as item, i (item === 'divider' ? `d${i}` : 'heading' in item ? `h${i}` : item.label)}
      {#if item === 'divider'}
        <div class="separator"></div>
      {:else if 'heading' in item}
        <div class="menu-heading" data-menu-heading>
          {item.heading}
        </div>
      {:else}
        <button
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onmousedown={(e) => e.preventDefault()}
          onclick={() => {
            closeContextMenu()
            item.onClick()
          }}
          class="menuitem"
          class:danger={item.danger}
        >
          {#if item.hint}
            <span class="item-with-hint" title={item.hint}>
              <span>{item.label}</span>
              <span class="item-hint">{item.hint}</span>
            </span>
          {:else}
            <span>{item.label}</span>
          {/if}
          {#if item.shortcut}
            <span class="shortcut">{platformShortcuts(item.shortcut, locale.current)}</span>
          {/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  /* the browser's popover and dialog boxes, reset to what the editor draws */
  .artboard-toast {
    position: fixed;
    top: auto;
    right: auto;
    bottom: 5rem;
    left: 50%;
    z-index: 100;
    display: flex;
    translate: -50% 0;
    align-items: center;
    gap: 0.75rem;
    margin: 0;
    border: 0;
    overflow: visible;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-scrim) 90%, transparent);
    padding-block: 0.5rem;
    padding-left: 1rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 500;
    color: var(--color-on-scrim);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .toast-action {
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-on-scrim) 15%, transparent);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-on-scrim);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .toast-action:hover {
      background-color: color-mix(in oklab, var(--color-on-scrim) 25%, transparent);
    }
  }

  .artboard-choice {
    width: calc(100vw - 32px);
    max-width: 420px;
    margin: auto;
    border: 0;
    border-radius: 1rem;
    background-color: var(--color-surface);
    padding: 1.25rem;
    color: inherit;
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
  }

  .artboard-choice::backdrop {
    background-color: color-mix(in oklab, var(--color-scrim) 40%, transparent);
  }

  .choice-title {
    font-size: 1rem;
    line-height: 1.5;
    font-weight: 700;
    color: var(--color-ink-900);
  }

  .choice-message {
    margin-top: 0.5rem;
    font-size: 0.875rem;
    line-height: 1.625;
    white-space: pre-line;
    color: var(--color-ink-500);
  }

  .choices {
    margin-top: 1.25rem;
    display: flex;
    gap: 0.5rem;
  }

  .choices.stacked {
    flex-direction: column;
  }

  .choices:not(.stacked) {
    justify-content: flex-end;
  }

  .separator {
    margin-block: 0.25rem;
    height: 1px;
    background-color: var(--color-ink-100);
  }

  .dialog-picker {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }

  .picker-label {
    color: var(--color-ink-500);
  }

  .picker-select {
    max-width: 60%;
    min-width: 0;
    cursor: pointer;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    font-weight: 500;
    color: var(--color-ink-800);
    outline-style: none;
  }

  .picker-select:focus {
    border-color: var(--color-brand-400);
  }

  .picker-select:focus-visible {
    box-shadow: 0 0 0 2px var(--color-brand-500);
  }

  .picker-value {
    font-weight: 500;
    color: var(--color-ink-800);
  }

  /* a choice: primary (filled) or secondary (outlined), either of them danger */
  .choice {
    border-radius: 0.75rem;
    padding-inline: 1rem;
    padding-block: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .choice.stacked {
    text-align: left;
  }

  .choice.primary {
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  .choice.primary.danger {
    background-color: var(--color-danger-strong);
    color: var(--color-on-danger);
  }

  .choice:not(.primary) {
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
  }

  .choice.danger:not(.primary) {
    border-color: color-mix(in oklab, var(--color-danger) 40%, transparent);
    color: var(--color-danger);
  }

  @media (hover: hover) {
    .choice.primary:hover {
      background-color: var(--color-brand-700);
    }

    .choice.primary.danger:hover {
      background-color: color-mix(in oklab, var(--color-danger-strong) 90%, transparent);
    }

    .choice:not(.primary):hover {
      background-color: var(--color-ink-50);
    }

    .choice.danger:not(.primary):hover {
      background-color: color-mix(in oklab, var(--color-danger) 5%, transparent);
    }
  }

  .hint {
    margin-top: 0.125rem;
    display: block;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 400;
    color: var(--color-ink-400);
  }

  .primary .hint {
    color: color-mix(in oklab, var(--color-on-brand) 80%, transparent);
  }

  .primary.danger .hint {
    color: color-mix(in oklab, var(--color-on-danger) 80%, transparent);
  }

  .cancel {
    margin-top: 0.25rem;
    align-self: center;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .cancel:hover {
      color: var(--color-ink-700);
    }
  }

  .menu {
    position: fixed;
    z-index: 96;
    min-width: 220px;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-block: 0.25rem;
    /* raw shadow colour until theme.css has a token for it */
    --menu-shadow: rgba(31, 35, 45, 0.35);
    box-shadow: 0 12px 40px -8px var(--menu-shadow);
  }

  .menu-heading {
    padding-inline: 0.75rem;
    padding-top: 0.375rem;
    padding-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .menuitem {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 1.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    text-align: left;
    font-size: 13px;
    color: var(--color-ink-800);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .menuitem.danger {
    color: var(--color-danger);
  }

  .menuitem:disabled {
    pointer-events: none;
  }

  @media (hover: hover) {
    .menuitem:hover {
      background-color: var(--color-ink-50);
    }
  }

  .item-with-hint {
    display: flex;
    flex-direction: column;
  }

  .item-hint {
    max-width: 240px;
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .shortcut {
    font-size: 11px;
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }
</style>
