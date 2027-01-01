<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<!-- the question of `choiceDialog` (overlays.svelte.ts), loaded with the first one asked -->
<script lang="ts">
  import { X } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { t } from '../../i18n'
  import { finishDialog, overlays } from '../overlays.svelte'
  import IconBtn from '../ui/IconBtn.svelte'

  const messageId = $props.id()
  const stacked = $derived(
    !!overlays.dialog &&
      (!!overlays.dialog.stacked ||
        overlays.dialog.choices.length > 2 ||
        overlays.dialog.choices.some((c) => c.hint)),
  )

  /** in a row the primary choice comes last (docs/spec/shell.md, One dialog frame) */
  const choices = $derived(
    overlays.dialog && !stacked
      ? [...overlays.dialog.choices].sort((a, b) => +!!a.primary - +!!b.primary)
      : (overlays.dialog?.choices ?? []),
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
</script>

{#if overlays.dialog}
  {@const dialog = overlays.dialog}
  <!-- a modal <dialog>: asked from inside an artboard modal (Export, Print), it opens
       above that one and takes the input -->
  <dialog
    role="alertdialog"
    aria-modal="true"
    aria-label={dialog.title}
    aria-describedby={dialog.message ? messageId : undefined}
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
    <div class="choice-head">
      <h2 class="choice-title">{dialog.title}</h2>
      <IconBtn
        small
        class="gladoffice-dialog-close"
        label={t('Close')}
        onclick={() => finishDialog(null)}><Icon icon={X} size={16} /></IconBtn
      >
    </div>
    {#if dialog.message}
      <p class="choice-message" id={messageId}>
        {dialog.message}
      </p>
    {/if}
    <div class="choices" class:stacked>
      {#each choices as c (c.id)}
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

<style>
  /* the one dialog frame (docs/spec/shell.md, UI consistency), stated here: the island
     does not load packages/ui/src/dialog-frame.css (ui/Modal-frame.test.ts) */
  .artboard-choice {
    width: calc(100vw - 32px);
    max-width: 420px;
    margin: auto;
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
  }

  .artboard-choice::backdrop {
    background: var(--color-bg-overlay);
  }

  .choice-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 16px;
  }

  .choice-title {
    flex: 1;
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: 1.3;
  }

  .choice-message {
    font-size: 0.875rem;
    line-height: 1.625;
    white-space: pre-line;
    color: var(--color-ink-500);
  }

  .choices {
    margin-top: 20px;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }

  .choices.stacked {
    flex-direction: column;
  }

  /* a choice: the frame's buttons; the primary filled with the kind colour; danger red */
  .choice {
    min-height: 32px;
    padding: 0 16px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    font-weight: 500;
  }

  .choice.stacked {
    padding-block: 6px;
    text-align: start;
  }

  .choice.primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }

  .danger {
    border-color: var(--color-danger-strong);
    color: var(--color-danger);
  }

  .choice:hover {
    background: var(--hover);
  }

  .choice.primary:hover {
    background: var(--accent-dark);
  }

  .choice.primary.danger {
    background: var(--color-danger-strong);
    color: var(--color-on-danger);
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
</style>
