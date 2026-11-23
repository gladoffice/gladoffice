<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Keyboard shortcuts button (docs/spec/editors.md, Keyboard shortcuts button): the last
     control before the zoom group's Zoom out in every editor's bottom bar, one look in all of
     them. It opens the editor's list (ShortcutsDialog.svelte, loaded on use). It draws
     lucide's Keyboard icon (ISC) inline, so it imports nothing and costs a first open only its
     own few hundred bytes in the editors' shared helper chunk (apps/web/config/shared-helpers.ts). -->
<script lang="ts">
  let {
    label,
    keys = '?',
    onclick,
    class: className = '',
  }: {
    /** "Keyboard shortcuts", in the editor's strings */
    label: string
    /** the key that opens the list, in the tooltip: "Keyboard shortcuts (?)"; empty where no
     *  key opens it (Sheets, PDF), the tooltip then the name alone */
    keys?: string
    onclick: (event: MouseEvent) => void
    class?: string
  } = $props()
</script>

<button
  type="button"
  class="gladoffice-shortcuts-button {className}"
  aria-label={label}
  aria-haspopup="dialog"
  title={keys ? `${label} (${keys})` : label}
  data-shortcuts-button
  data-command="shortcuts.list"
  {onclick}
  ><svg
    xmlns="http://www.w3.org/2000/svg"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    ><path d="M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10M8 12h.01" /><rect
      width="20"
      height="16"
      x="2"
      y="4"
      rx="2"
    /></svg
  ></button
>

<style>
  /* the design editor's status bar icon button (IconBtn) */
  .gladoffice-shortcuts-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    padding: 0;
    border: 0;
    border-radius: 0.5rem;
    background: transparent;
    color: var(--color-ink-700, var(--text));
    cursor: pointer;
  }
  @media (hover: hover) {
    .gladoffice-shortcuts-button:hover {
      background-color: var(--color-ink-100, var(--border));
    }
  }
</style>
