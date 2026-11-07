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
  oninput={(e) => {
    text = clean(e.currentTarget.value)
    // drop typed characters that are not hex digits
    if (e.currentTarget.value !== `#${text}`) e.currentTarget.value = `#${text}`
    if (valid(text)) onChange(`#${text}`)
  }}
  onblur={() => {
    if (!valid(text)) text = clean(color)
  }}
  class="w-full rounded-lg border border-ink-200 px-2 py-1 text-xs font-medium uppercase outline-none focus:border-brand-400"
/>
