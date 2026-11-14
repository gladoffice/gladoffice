<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The brush size of the options bar (docs/spec/image-editor.md, Look › Brush size): the
   * slider and a number field beside it (1–300 px); an empty or half-typed field changes
   * nothing.
   */
  let { brush, label }: { brush: { size: number }; label: string } = $props()

  function typed(e: Event & { currentTarget: HTMLInputElement }) {
    const n = e.currentTarget.valueAsNumber
    if (Number.isFinite(n) && n >= 1) brush.size = Math.min(300, Math.round(n))
  }
</script>

<label
  >{label} <input type="range" min="1" max="300" bind:value={brush.size} data-pe-size /><input
    type="number"
    class="pe-number"
    min="1"
    max="300"
    value={brush.size}
    aria-label={label}
    oninput={typed}
    onchange={(e) => (e.currentTarget.value = String(brush.size))}
    data-pe-size-field
  /></label
>
