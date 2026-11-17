<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  /** Hex field (#rgb, #rgba, #rrggbb, #rrggbbaa): valid input applies as you type. */
  let { color, onChange }: { color: string; onChange: (hex: string) => void } = $props()

  const clean = (v: string) => v.replace(/[^0-9a-f]+/gi, '').slice(0, 8)
  const valid = (v: string) => [3, 4, 6, 8].includes(v.length)

  let text = $derived(clean(color))
</script>

<input
  value="#{text}"
  spellcheck="false"
  data-command="picker.hex-alpha.Color"
  oninput={(e) => {
    text = clean(e.currentTarget.value)
    // drop typed characters that are not hex digits
    if (e.currentTarget.value !== `#${text}`) e.currentTarget.value = `#${text}`
    if (valid(text)) onChange(`#${text}`)
  }}
  onblur={() => {
    if (!valid(text)) text = clean(color)
  }}
  class="hex-input"
/>

<style>
  .hex-input {
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    text-transform: uppercase;
    outline-style: none;
  }

  .hex-input:focus {
    border-color: var(--color-brand-400);
  }
</style>
