<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  let {
    kind,
    size = 20,
  }: {
    kind:
      | 'RemoveBg'
      | 'Crop'
      | 'ReplacePicture'
      | 'RotateRight'
      | 'RotateLeft'
      | 'FlipH'
      | 'FlipV'
      | 'AlignLeft'
      | 'AlignCenter'
      | 'AlignRight'
      | 'Cube'
      | 'Turn'
    size?: number
  } = $props()
  const stroke = $derived(((size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1) * 16) / size)
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 16 16"
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if kind === 'Cube'}
    <path d="M 8 2.4 L 13 5.2 V 10.8 L 8 13.6 L 3 10.8 V 5.2 Z" />
    <path d="M 3 5.2 L 8 8 L 13 5.2 M 8 8 V 13.6" />
  {:else if kind === 'Turn'}
    <ellipse cx="8" cy="8" rx="5.6" ry="2.4" />
    <path d="M 12.2 4.6 l 1.4 1.7 -2.1 0.5" />
    <path d="M 8 3 V 13" stroke-dasharray="1.4 1.3" />
  {:else if kind === 'RemoveBg'}
    <rect x="3.02" y="3.85" width="9.96" height="8.3" rx="0.66" stroke-dasharray="2.2 1.6" />
    <circle cx="8" cy="6.92" r="1.41" />
    <path d="M 5.43 12.15 c 0.33 -1.91 1.41 -2.9 2.57 -2.9 s 2.24 1 2.57 2.91" />
  {:else if kind === 'Crop'}
    <path d="M 5.33 3.17 v 7.5 h 7.5" /><path d="M 3.17 5.33 h 7.5 v 7.5" />
  {:else if kind === 'ReplacePicture'}
    <rect x="2.87" y="6.03" width="7.11" height="6.32" rx="0.63" />
    <circle cx="4.92" cy="8" r="0.71" />
    <path d="M 3.26 11.79 l 2.13 -2.13 1.5 1.5 1.11 -1.11 1.42 1.42" />
    <path d="M 9.19 3.73 h 3.63 m 0 0 -1.34 -1.26 m 1.34 1.26 -1.34 1.26" />
  {:else if kind === 'RotateRight'}
    <path d="M 12.4 6.2 a 4.6 4.6 0 1 0 0.6 3.3" /><path d="M 12.7 3.2 v 3 h -3" />
  {:else if kind === 'RotateLeft'}
    <path d="M 3.6 6.2 a 4.6 4.6 0 1 1 -0.6 3.3" /><path d="M 3.3 3.2 v 3 h 3" />
  {:else if kind === 'FlipH'}
    <path d="M 8 2.6 v 10.8" stroke-dasharray="1.7 1.5" />
    <path d="M 6 5.2 L 2.6 8 L 6 10.8 Z" /><path
      d="M 10 5.2 L 13.4 8 L 10 10.8 Z"
      fill="currentColor"
    />
  {:else if kind === 'FlipV'}
    <path d="M 2.6 8 h 10.8" stroke-dasharray="1.7 1.5" />
    <path d="M 5.2 6 L 8 2.6 L 10.8 6 Z" /><path
      d="M 5.2 10 L 8 13.4 L 10.8 10 Z"
      fill="currentColor"
    />
  {:else if kind === 'AlignLeft'}
    <path d="M 3.02 3.44 h 9.96 M 3.02 6.62 h 6.64 M 3.02 9.8 h 9.96 M 3.02 12.98 h 6.64" />
  {:else if kind === 'AlignCenter'}
    <path d="M 3.02 3.44 h 9.96 M 4.68 6.62 h 6.64 M 3.02 9.8 h 9.96 M 4.68 12.98 h 6.64" />
  {:else}
    <path d="M 3.02 3.44 h 9.96 M 6.34 6.62 h 6.64 M 3.02 9.8 h 9.96 M 6.34 12.98 h 6.64" />
  {/if}
</svg>
